import { create } from 'zustand';
import { callLibrary, readLibrarySettings, saveLibrarySettings } from '../services/storage';
import { DEFAULT_ANALYSIS_PROVIDER_ID } from '../domain/analysis/providers';
import { GlobalSettings } from '../types';

const DEFAULT_SETTINGS: GlobalSettings = {
  defaultThemeIndex: 0,
  enableHighFidelity: true,
  reduceMotion: false,
  credits: 50.0,
  cloudConfig: { isEnabled: false, apiBaseUrl: '', apiKey: '', autoSync: false, syncInterval: 0 },
  enableAntiSlop: true,
};

interface SettingsState {
  globalSettings: GlobalSettings;
  settingsError: string | null;
  updateGlobalSettings: (settings: Partial<GlobalSettings>) => void;
}

const blankSecrets = (settings: GlobalSettings): GlobalSettings => {
  const storedProviderId = (settings as { analysisProviderId?: unknown }).analysisProviderId;
  return {
    ...settings,
    analysisProviderId:
      storedProviderId === 'gemini' ||
      storedProviderId === undefined ||
      storedProviderId === null ||
      storedProviderId === ''
        ? DEFAULT_ANALYSIS_PROVIDER_ID
        : settings.analysisProviderId,
    cloudConfig: { ...settings.cloudConfig, apiKey: '' },
  };
};

const withoutRetiredModelDefaults = (
  value: Partial<GlobalSettings> & Record<string, unknown>,
): Partial<GlobalSettings> => {
  const { defaultAnalysisModel: _analysisModel, defaultImageModel: _imageModel, ...rest } = value;
  return rest;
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

/** The browser copy remains available for recovery after migration. */
export async function adoptLibrarySettings(): Promise<void> {
  await pendingSettings;
  const remote = await readLibrarySettings();
  if (remote === null) {
    const local = blankSecrets(useSettingsStore.getState().globalSettings);
    await saveLibrarySettings(local);
    useSettingsStore.setState({ globalSettings: local, settingsError: null });
    return;
  }
  const cloud =
    remote.cloudConfig &&
    typeof remote.cloudConfig === 'object' &&
    !Array.isArray(remote.cloudConfig)
      ? (remote.cloudConfig as Partial<GlobalSettings['cloudConfig']>)
      : {};
  const next = blankSecrets({
    ...DEFAULT_SETTINGS,
    ...withoutRetiredModelDefaults(remote as Partial<GlobalSettings> & Record<string, unknown>),
    cloudConfig: { ...DEFAULT_SETTINGS.cloudConfig, ...cloud, apiKey: '' },
  });
  useSettingsStore.setState({ globalSettings: next, settingsError: null });
}

const loadSettings = (): GlobalSettings => {
  try {
    const saved = localStorage.getItem('vpa-settings-v2');
    if (saved) {
      const parsed = JSON.parse(saved).globalSettings || {};
      const hadLegacyCloudKey =
        typeof parsed.cloudConfig?.apiKey === 'string' && parsed.cloudConfig.apiKey.length > 0;
      const nextSettings = blankSecrets({
        ...DEFAULT_SETTINGS,
        ...withoutRetiredModelDefaults(parsed),
        cloudConfig: { ...DEFAULT_SETTINGS.cloudConfig, ...parsed.cloudConfig, apiKey: '' },
      });
      if (hadLegacyCloudKey) {
        localStorage.setItem('vpa-settings-v2', JSON.stringify({ globalSettings: nextSettings }));
      }
      return nextSettings;
    }
  } catch {}
  return DEFAULT_SETTINGS;
};

export const useSettingsStore = create<SettingsState>((set) => ({
  globalSettings: loadSettings(),
  settingsError: null,
  updateGlobalSettings: (updates) => {
    const previous = useSettingsStore.getState().globalSettings;
    const next = blankSecrets({
      ...previous,
      ...updates,
      cloudConfig: { ...previous.cloudConfig, ...updates.cloudConfig, apiKey: '' },
    });
    set({ globalSettings: next, settingsError: null });
    const edit = ++settingsEdit;
    const patch = {
      ...updates,
      ...(updates.cloudConfig ? { cloudConfig: { ...updates.cloudConfig, apiKey: '' } } : {}),
    };
    pendingSettings = pendingSettings.then(() => persistSettings(patch, edit));
    return pendingSettings;
  },
}));
