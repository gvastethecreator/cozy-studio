import { create } from 'zustand';
import { t } from '../../../lib/i18n';
import { callLibrary, readLibrarySettings, saveLibrarySettings } from '../services/storage';
import {
  DEFAULT_ANALYSIS_PROVIDER_ID,
  isRetiredAnalysisProviderId,
} from '../domain/analysis/providers';
import { GlobalSettings } from '../types';

const DEFAULT_SETTINGS: GlobalSettings = {
  enableHighFidelity: true,
};

/** `idle` until the first read; the controls show library values only once `ready`. */
export type SettingsStatus = 'idle' | 'loading' | 'ready' | 'error';

interface SettingsState {
  globalSettings: GlobalSettings;
  settingsStatus: SettingsStatus;
  settingsError: string | null;
  updateGlobalSettings: (settings: Partial<GlobalSettings>) => void;
}

const withDefaultProvider = (settings: GlobalSettings): GlobalSettings => {
  const storedProviderId = (settings as { analysisProviderId?: unknown }).analysisProviderId;
  return {
    ...settings,
    analysisProviderId:
      isRetiredAnalysisProviderId(storedProviderId) ||
      storedProviderId === undefined ||
      storedProviderId === null ||
      storedProviderId === ''
        ? DEFAULT_ANALYSIS_PROVIDER_ID
        : settings.analysisProviderId,
  };
};

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

let pendingSettings: Promise<void> = Promise.resolve();
let settingsEdit = 0;
const persistSettings = async (updates: Partial<GlobalSettings>, edit: number): Promise<void> => {
  try {
    const saved = await callLibrary<GlobalSettings>('settings.patch', updates);
    if (edit === settingsEdit)
      useSettingsStore.setState({
        globalSettings: withDefaultProvider({ ...DEFAULT_SETTINGS, ...saved }),
        settingsError: null,
      });
  } catch (error) {
    if (edit === settingsEdit)
      useSettingsStore.setState({
        settingsError: errorText(error, t('promptWizard.settings.saveFailed')),
      });
  }
};

let adopting: Promise<void> | null = null;

/**
 * Reads the preferences from the library, from the tab or from Settings, whichever comes first.
 * Concurrent callers share one read. A new or erased library gets the defaults.
 */
export function adoptLibrarySettings(): Promise<void> {
  adopting ??= (async () => {
    const editAtStart = settingsEdit;
    if (useSettingsStore.getState().settingsStatus !== 'ready')
      useSettingsStore.setState({ settingsStatus: 'loading' });
    try {
      await pendingSettings;
      const remote = await readLibrarySettings();
      const stored = remote ?? (await saveLibrarySettings(withDefaultProvider(DEFAULT_SETTINGS)));
      if (editAtStart === settingsEdit)
        useSettingsStore.setState({
          globalSettings: withDefaultProvider({
            ...DEFAULT_SETTINGS,
            ...(stored as Partial<GlobalSettings>),
          }),
          settingsStatus: 'ready',
          settingsError: null,
        });
      else useSettingsStore.setState({ settingsStatus: 'ready' });
    } catch (error) {
      useSettingsStore.setState({
        settingsStatus: useSettingsStore.getState().settingsStatus === 'ready' ? 'ready' : 'error',
        settingsError: errorText(error, t('promptWizard.client.invalid')),
      });
      throw error;
    } finally {
      adopting = null;
    }
  })();
  return adopting;
}

/** First use from anywhere: read once, then keep the store. */
export function ensureLibrarySettings(): Promise<void> {
  const { settingsStatus } = useSettingsStore.getState();
  if (settingsStatus === 'ready') return Promise.resolve();
  return adoptLibrarySettings();
}

export const useSettingsStore = create<SettingsState>((set) => ({
  globalSettings: withDefaultProvider(DEFAULT_SETTINGS),
  settingsStatus: 'idle',
  settingsError: null,
  updateGlobalSettings: (updates) => {
    const previous = useSettingsStore.getState().globalSettings;
    const next = withDefaultProvider({ ...previous, ...updates });
    set({ globalSettings: next, settingsError: null });
    const edit = ++settingsEdit;
    pendingSettings = pendingSettings.then(() => persistSettings(updates, edit));
    return pendingSettings;
  },
}));
