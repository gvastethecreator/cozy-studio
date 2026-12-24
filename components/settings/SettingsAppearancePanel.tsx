import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { Dispatch, SetStateAction } from 'react';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import {
  ACCENT_PALETTES,
  DEFAULT_APPEARANCE_TUNING,
  useTheme,
  type AppearancePreferences,
  type SurfaceSpacingPreset,
} from '../../hooks/useTheme';
import { playUiSound, unlockUiSounds } from '../../services/uiSounds';
import {
  IMAGE_WHEEL_ZOOM_MAX_SENSITIVITY,
  IMAGE_WHEEL_ZOOM_MIN_SENSITIVITY,
} from '../../lib/imagePanZoom';
import { formatPercent, useT } from '../../lib/i18n';
import { ACCENT_LABELS } from '../../lib/accentLabels';
import type { MessageKey } from '../../lib/i18n/en';
import type { AppearanceMode } from '../../lib/workbenchAmbient';
import { SettingsSlider } from './SettingsFields';
import { SettingsGroup, SettingsRow } from './SettingsLayout';
import { ThemePicker } from './ThemePicker';

const APPEARANCE_MODES: { value: AppearanceMode; labelKey: MessageKey }[] = [
  { value: 'light', labelKey: 'settings.appearance.mode.light' },
  { value: 'dark', labelKey: 'settings.appearance.mode.dark' },
  { value: 'system', labelKey: 'settings.appearance.mode.system' },
];

export function SettingsAppearancePanel({
  value,
  onChange,
  onAppearanceChange: save,
}: {
  value: StudioSettingsFormState;
  onChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
  onAppearanceChange: (patch: Partial<AppearancePreferences>) => void;
}) {
  const { preferences, previewPreferences, appearance } = useTheme();
  const { t } = useT();
  /** What a slider shows while it moves. */
  const preview = (patch: Partial<AppearancePreferences>) =>
    previewPreferences({ ...preferences, ...patch });
  const palette =
    ACCENT_PALETTES.find((entry) => entry.name === preferences.accent) ?? ACCENT_PALETTES[0];
  const hasFineTuning =
    preferences.surfaceBrightness !== DEFAULT_APPEARANCE_TUNING.surfaceBrightness ||
    preferences.surfaceContrast !== DEFAULT_APPEARANCE_TUNING.surfaceContrast ||
    preferences.surfaceSaturation !== DEFAULT_APPEARANCE_TUNING.surfaceSaturation ||
    preferences.surfaceTint !== DEFAULT_APPEARANCE_TUNING.surfaceTint ||
    preferences.spacing !== DEFAULT_APPEARANCE_TUNING.spacing;

  return (
    <div className="settings-form-stack">
      <AppearanceThemeSection
        preferences={preferences}
        appearance={appearance}
        palette={palette}
        onSave={save}
      />
      <AppearanceDisplaySection preferences={preferences} onPreview={preview} onSave={save} />
      <AppearanceFineTuneSection
        preferences={preferences}
        hasFineTuning={hasFineTuning}
        onPreview={preview}
        onSave={save}
      />
      <AppearanceSoundsSection preferences={preferences} onSave={save} />
      <AppearanceLayoutSection value={value} onChange={onChange} />
    </div>
  );
}

type ChangeAppearance = (patch: Partial<AppearancePreferences>) => void;
type ThemeAppearance = ReturnType<typeof useTheme>['appearance'];

function AppearanceThemeSection({
  preferences,
  appearance,
  palette,
  onSave,
}: {
  preferences: AppearancePreferences;
  appearance: ThemeAppearance;
  palette: (typeof ACCENT_PALETTES)[number];
  onSave: ChangeAppearance;
}) {
  const { t } = useT();
  return (
    <SettingsGroup id="appearance.theme">
      <SettingsRow id="theme" layout="stack">
        <ThemePicker
          value={preferences.theme}
          mode={preferences.appearance}
          resolvedAppearance={appearance}
          tuning={preferences}
          accent={{ hue: palette.hue, rgb500: palette.colors[500] }}
          onChange={(theme) => onSave({ theme })}
        />
      </SettingsRow>
      <SettingsRow id="appearanceMode">
        <div
          className="settings-segmented"
          role="radiogroup"
          aria-label={t('settings.row.appearanceMode')}
        >
          {APPEARANCE_MODES.map((mode) => (
            <Button
              key={mode.value}
              variant="ghost"
              type="button"
              role="radio"
              aria-checked={preferences.appearance === mode.value}
              className="studio-segment"
              onClick={() => onSave({ appearance: mode.value })}
            >
              {t(mode.labelKey)}
            </Button>
          ))}
        </div>
      </SettingsRow>
      <SettingsRow id="accent">
        <div
          className="settings-accent-swatches"
          role="group"
          aria-label={t('settings.row.accent')}
        >
          {ACCENT_PALETTES.map((entry) => {
            const key = ACCENT_LABELS[entry.name];
            const name = key ? t(key) : entry.name;
            return (
              <button
                type="button"
                key={entry.name}
                aria-label={t('settings.appearance.accent', { name })}
                aria-pressed={preferences.accent === entry.name}
                data-tooltip={name}
                className="settings-accent-swatch"
                onClick={() => onSave({ accent: entry.name })}
              >
                <span style={{ backgroundColor: `rgb(${entry.colors[500]})` }} />
              </button>
            );
          })}
        </div>
      </SettingsRow>
    </SettingsGroup>
  );
}

function AppearanceDisplaySection({
  preferences,
  onPreview,
  onSave,
}: {
  preferences: AppearancePreferences;
  onPreview: ChangeAppearance;
  onSave: ChangeAppearance;
}) {
  const { t } = useT();
  return (
    <SettingsGroup id="appearance.display">
      <SettingsRow id="textSize">
        <SettingsSlider
          aria-label={t('settings.row.textSize')}
          min={13}
          max={20}
          step={1}
          value={preferences.fontSize}
          format={(size) => `${size}px`}
          onPreview={(fontSize) => onPreview({ fontSize })}
          onSave={(fontSize) => onSave({ fontSize })}
        />
      </SettingsRow>
      <SettingsRow id="motion">
        <Select<string>
          modal={false}
          value={String(preferences.motion)}
          onValueChange={(nextValue: string | null) =>
            onSave({ motion: (nextValue ?? '') === 'reduced' ? 'reduced' : 'system' })
          }
          items={[
            { value: 'system', label: t('settings.appearance.motion.system') },
            { value: 'reduced', label: t('settings.appearance.motion.reduced') },
          ]}
        >
          <SelectTrigger aria-label={t('settings.appearance.motionPreference')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="system">{t('settings.appearance.motion.system')}</SelectItem>
            <SelectItem value="reduced">{t('settings.appearance.motion.reduced')}</SelectItem>
          </SelectContent>
        </Select>
      </SettingsRow>
      <SettingsRow id="zoomSensitivity">
        <SettingsSlider
          aria-label={t('settings.appearance.zoomSensitivity')}
          min={IMAGE_WHEEL_ZOOM_MIN_SENSITIVITY}
          max={IMAGE_WHEEL_ZOOM_MAX_SENSITIVITY}
          step={0.05}
          value={preferences.zoomSensitivity}
          format={(speed) => formatPercent(speed * 100)}
          onSave={(zoomSensitivity) => onSave({ zoomSensitivity })}
        />
      </SettingsRow>
    </SettingsGroup>
  );
}

function AppearanceFineTuneSection({
  preferences,
  hasFineTuning,
  onPreview,
  onSave,
}: {
  preferences: AppearancePreferences;
  hasFineTuning: boolean;
  onPreview: ChangeAppearance;
  onSave: ChangeAppearance;
}) {
  const { t } = useT();
  const slider = (
    key: 'surfaceBrightness' | 'surfaceContrast' | 'surfaceSaturation' | 'surfaceTint',
    range: { min: number; max: number; step: number },
    format = (value: number) => formatPercent(value),
  ) => (
    <SettingsSlider
      aria-label={t(`settings.row.${key}`)}
      {...range}
      value={preferences[key]}
      format={format}
      onPreview={(value) => onPreview({ [key]: value })}
      onSave={(value) => onSave({ [key]: value })}
    />
  );

  return (
    <SettingsGroup
      id="appearance.fineTune"
      action={
        hasFineTuning ? (
          <Button
            variant="ghost"
            type="button"
            onClick={() =>
              onSave({
                surfaceBrightness: DEFAULT_APPEARANCE_TUNING.surfaceBrightness,
                surfaceContrast: DEFAULT_APPEARANCE_TUNING.surfaceContrast,
                surfaceSaturation: DEFAULT_APPEARANCE_TUNING.surfaceSaturation,
                surfaceTint: DEFAULT_APPEARANCE_TUNING.surfaceTint,
                spacing: DEFAULT_APPEARANCE_TUNING.spacing,
              })
            }
          >
            {t('settings.appearance.resetToTheme')}
          </Button>
        ) : null
      }
    >
      <details className="settings-disclosure" open={hasFineTuning || undefined}>
        <summary>{t('settings.appearance.fineTuneSummary')}</summary>
        <SettingsRow id="surfaceBrightness">
          {slider('surfaceBrightness', { min: -20, max: 20, step: 1 }, (value) =>
            formatPercent(value, { signDisplay: 'exceptZero' }),
          )}
        </SettingsRow>
        <SettingsRow id="surfaceContrast">
          {slider('surfaceContrast', { min: 60, max: 150, step: 5 })}
        </SettingsRow>
        <SettingsRow id="surfaceSaturation">
          {slider('surfaceSaturation', { min: 0, max: 160, step: 5 })}
        </SettingsRow>
        <SettingsRow id="surfaceTint">
          {slider('surfaceTint', { min: 0, max: 100, step: 5 })}
        </SettingsRow>
        <SettingsRow id="spacing">
          <Select<string>
            modal={false}
            value={preferences.spacing}
            onValueChange={(nextValue: string | null) =>
              onSave({ spacing: (nextValue ?? 'tight') as SurfaceSpacingPreset })
            }
            items={[
              { value: 'tight', label: t('settings.appearance.spacing.tight') },
              { value: 'comfortable', label: t('settings.appearance.spacing.comfortable') },
              { value: 'spacious', label: t('settings.appearance.spacing.spacious') },
            ]}
          >
            <SelectTrigger aria-label={t('settings.appearance.interfaceSpacing')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tight">{t('settings.appearance.spacing.tight')}</SelectItem>
              <SelectItem value="comfortable">
                {t('settings.appearance.spacing.comfortable')}
              </SelectItem>
              <SelectItem value="spacious">{t('settings.appearance.spacing.spacious')}</SelectItem>
            </SelectContent>
          </Select>
        </SettingsRow>
      </details>
    </SettingsGroup>
  );
}

function AppearanceSoundsSection({
  preferences,
  onSave,
}: {
  preferences: AppearancePreferences;
  onSave: ChangeAppearance;
}) {
  const { t } = useT();
  return (
    <SettingsGroup id="appearance.sounds">
      <SettingsRow id="uiSounds">
        <Switch
          aria-label={t('settings.row.uiSounds')}
          data-ui-sound="none"
          checked={preferences.uiSounds}
          onCheckedChange={(nextChecked) => {
            if (!nextChecked) playUiSound('toggle-off');
            onSave({ uiSounds: nextChecked });
            if (nextChecked) {
              void unlockUiSounds().then((ready) => {
                if (ready) playUiSound('toggle-on');
              });
            }
          }}
        />
      </SettingsRow>
      {preferences.uiSounds && (
        <SettingsRow id="soundVolume">
          <SettingsSlider
            aria-label={t('settings.row.soundVolume')}
            min={0.1}
            max={1}
            step={0.05}
            value={preferences.uiSoundsVolume}
            format={(volume) => formatPercent(volume * 100)}
            onSave={(uiSoundsVolume) => onSave({ uiSoundsVolume })}
          />
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}

function AppearanceLayoutSection({
  value,
  onChange,
}: {
  value: StudioSettingsFormState;
  onChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
}) {
  const { t } = useT();
  return (
    <>
      <SettingsGroup id="appearance.layout">
        {(
          [
            { key: 'toolsPanelSide', row: 'toolsPanel' },
            { key: 'jobsPanelSide', row: 'jobsPanel' },
          ] as const
        ).map(({ key, row }) => (
          <SettingsRow id={row} key={key}>
            <div
              className="settings-segmented"
              role="radiogroup"
              aria-label={t(`settings.row.${row}`)}
            >
              {(['left', 'right'] as const).map((side) => (
                <Button
                  key={side}
                  variant="ghost"
                  type="button"
                  role="radio"
                  aria-checked={value[key] === side}
                  className="studio-segment"
                  onClick={() => onChange((current) => ({ ...current, [key]: side }))}
                >
                  {t(
                    side === 'left'
                      ? 'settings.appearance.side.left'
                      : 'settings.appearance.side.right',
                  )}
                </Button>
              ))}
            </div>
          </SettingsRow>
        ))}
        <SettingsRow id="createThumbnails">
          <div
            className="settings-segmented"
            role="radiogroup"
            aria-label={t('settings.row.createThumbnails')}
          >
            {(['right', 'below'] as const).map((position) => (
              <Button
                key={position}
                variant="ghost"
                type="button"
                role="radio"
                aria-checked={value.createThumbnailPosition === position}
                className="studio-segment"
                onClick={() =>
                  onChange((current) => ({ ...current, createThumbnailPosition: position }))
                }
              >
                {t(
                  position === 'right'
                    ? 'settings.appearance.side.right'
                    : 'settings.appearance.side.below',
                )}
              </Button>
            ))}
          </div>
        </SettingsRow>
        <SettingsRow id="compactControls">
          <Switch
            aria-label={t('settings.row.compactControls')}
            checked={value.commandCenterCompactMode}
            onCheckedChange={(nextChecked) =>
              onChange((current) => ({ ...current, commandCenterCompactMode: nextChecked }))
            }
          />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}
