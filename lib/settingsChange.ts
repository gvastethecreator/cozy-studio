import type { AppearancePreferences } from '../hooks/useTheme';
import type { MessageKey } from './i18n/en';
import { ACCENT_LABELS } from './accentLabels';
import { formatPercent, t } from './i18n';
import { providerBrandChipLabel } from './providerBrand';
import { getRecipeShellTitle } from './recipeShellMetadata';
import { settingsRow, type SettingsRowId } from './settingsSchema';
import { OUTPUT_SUBFOLDER_PRESETS, type StudioSettingsFormState } from './studioSettingsForm';
import { getSurfaceTheme } from './surfaceThemes';

type Values = StudioSettingsFormState & AppearancePreferences;
type Description<K extends keyof Values> = [
  /** The row that holds it, or a name of its own when the row's name needs its section. */
  row: SettingsRowId | { name: MessageKey },
  text: (value: Values[K], all: Partial<Values>) => string,
];

const onOff = (value: boolean) => t(value ? 'settings.change.on' : 'settings.change.off');
const percent = (value: number) => formatPercent(value * 100);
const side = (value: 'left' | 'right') =>
  t(value === 'left' ? 'settings.appearance.side.left' : 'settings.appearance.side.right');

/** What the notice of a saved change says: each setting by its name, with its value in words. */
const DESCRIPTIONS: { [K in keyof Values]: Description<K> } = {
  language: ['language', (value) => (value === 'es' ? 'Español' : 'English')],
  preferredWorkflow: [
    'startupWorkflow',
    (value) =>
      value === 'default' ? t('settings.general.defaultWorkflow') : getRecipeShellTitle(value),
  ],
  outputDirectory: ['outputDirectory', (value) => value.trim() || t('settings.output.dataFolder')],
  outputSubfolderPreset: [
    'folderStructure',
    (value) => {
      const preset = OUTPUT_SUBFOLDER_PRESETS.find((item) => item.value.join('/') === value);
      return preset ? t(preset.labelKey) : value;
    },
  ],
  outputFileNameTemplate: ['filenameTemplate', (value) => value],
  defaultProviderId: ['defaultProvider', (value) => providerBrandChipLabel(value)],
  providerDefaults: [
    'modelSettings',
    (_value, { defaultProviderId }) =>
      defaultProviderId ? providerBrandChipLabel(defaultProviderId) : '',
  ],
  chatgptCreditSpend: [
    { name: 'settings.providers.creditPolicy.title' },
    (value) => t(`settings.providers.creditPolicy.${value}`),
  ],
  autoDetectOutputSources: ['discoverImages', onOff],
  duplicateImports: ['importDuplicates', () => t('settings.change.updated')],
  notifyOnUpdates: ['notifyUpdates', onOff],
  giftPacks: ['giftPacks', onOff],
  storeLinks: ['storeLinks', onOff],
  updateChannel: [
    'updateChannel',
    (value) => t(value === 'releases' ? 'updates.releases' : 'updates.commits'),
  ],
  clearReviewJobsOnStartup: ['clearReview', onOff],
  showWorkspaceHistoryInCarousel: ['allResults', onOff],
  libraryDetailsPanel: ['libraryDetailsPanel', onOff],
  autoTagGenerated: ['autoTagGenerated', onOff],
  defaultStyleIntensity: ['styleIntensity', percent],
  defaultStyleReferenceMode: [
    'referenceMode',
    (value) =>
      t(
        value === 'preserve'
          ? 'settings.general.referencePreserve'
          : 'settings.general.referenceReinterpret',
      ),
  ],
  intentionalStylesV1: ['detailedInstructions', onOff],
  mcpAccess: [{ name: 'onboarding.agents.title' }, (value) => t(`settings.agents.access.${value}`)],
  mcpAllowedImportRoots: [
    'importFolders',
    (value) => String(value.split('\n').filter(Boolean).length),
  ],
  toolsPanelSide: ['toolsPanel', side],
  jobsPanelSide: ['jobsPanel', side],
  createThumbnailPosition: [
    'createThumbnails',
    (value) =>
      t(value === 'right' ? 'settings.appearance.side.right' : 'settings.appearance.side.below'),
  ],
  commandCenterCompactMode: ['compactControls', onOff],
  appearance: ['appearanceMode', (value) => t(`settings.appearance.mode.${value}`)],
  theme: ['theme', (value) => t(getSurfaceTheme(value).nameKey)],
  accent: [
    'accent',
    (value) => {
      const key = ACCENT_LABELS[value];
      return key ? t(key) : value;
    },
  ],
  motion: ['motion', (value) => t(`settings.appearance.motion.${value}`)],
  fontSize: ['textSize', (value) => `${value}px`],
  zoomSensitivity: ['zoomSensitivity', percent],
  surfaceBrightness: [
    'surfaceBrightness',
    (value) => formatPercent(value, { signDisplay: 'exceptZero' }),
  ],
  surfaceContrast: ['surfaceContrast', (value) => formatPercent(value)],
  surfaceSaturation: ['surfaceSaturation', (value) => formatPercent(value)],
  surfaceTint: ['surfaceTint', (value) => formatPercent(value)],
  spacing: ['spacing', (value) => t(`settings.appearance.spacing.${value}`)],
  uiSounds: ['uiSounds', onOff],
  uiSoundsVolume: ['soundVolume', percent],
};

export type SettingsValues = Partial<Values>;

/** The name and the value of a change, in the language of the interface. */
export function describeSettingsChange(values: SettingsValues, all: SettingsValues = values) {
  const keys = Object.keys(values) as (keyof Values)[];
  // Several at once is the button that puts the theme's own look back.
  if (keys.length > 1)
    return { name: t('settings.group.fineTune'), value: t('settings.change.themeLook') };
  const [row, text] = DESCRIPTIONS[keys[0]] as Description<keyof Values>;
  return {
    name: t(typeof row === 'string' ? settingsRow(row).labelKey : row.name),
    value: text(values[keys[0]] as never, all),
  };
}
