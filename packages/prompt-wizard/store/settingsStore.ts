import { create } from 'zustand';
import { callLibrary, readLibrarySettings, saveLibrarySettings } from '../services/storage';
import {
  DEFAULT_ANALYSIS_PROVIDER_ID,
  isRetiredAnalysisProviderId,
} from '../domain/analysis/providers';
import { GlobalSettings } from '../types';

const DEFAULT_SETTINGS: GlobalSettings = {
  enableHighFidelity: true,
  reduceMotion: false,
  enableAntiSlop: true,
};

interface SettingsState {
  globalSettings: GlobalSettings;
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

let pendingSettings: Promise<void> = Promise.resolve();
let settingsEdit = 0;
const persistSettings = async (updates: Partial<GlobalSettings>, edit: number): Promise<void> => {
  try {
    const saved = await callLibrary<GlobalSettings>('settings.patch', updates);
    if (edit === settingsEdit)
      useSettingsStore.setState({ globalSettings: saved, settingsError: null });
  } catch (error) {
    if (edit === settingsEdit)
      useSettingsStore.setState({
        settingsError:
          error instanceof Error ? error.message : 'No se pudieron guardar las preferencias.',
      });
  }
};

/** Loads the library preferences; the library drops retired keys. A new library keeps these. */
export async function adoptLibrarySettings(): Promise<void> {
  await pendingSettings;
  const remote = await readLibrarySettings();
  if (remote === null) {
    const saved = await saveLibrarySettings(
      withDefaultProvider(useSettingsStore.getState().globalSettings),
    );
    useSettingsStore.setState({
      globalSettings: withDefaultProvider({
        ...DEFAULT_SETTINGS,
        ...(saved as Partial<GlobalSettings>),
      }),
      settingsError: null,
    });
    return;
  }
  const next = withDefaultProvider({ ...DEFAULT_SETTINGS, ...(remote as Partial<GlobalSettings>) });
  useSettingsStore.setState({ globalSettings: next, settingsError: null });
}

const loadSettings = (): GlobalSettings => {
  try {
    const saved = localStorage.getItem('vpa-settings-v2');
    if (saved) {
      const parsed = JSON.parse(saved).globalSettings || {};
      return withDefaultProvider({ ...DEFAULT_SETTINGS, ...parsed });
    }
  } catch {}
  return DEFAULT_SETTINGS;
};

export const useSettingsStore = create<SettingsState>((set) => ({
  globalSettings: loadSettings(),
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
