import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/Slider';
import { Switch } from '@/components/ui/switch';
import type { Dispatch, SetStateAction } from 'react';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import {
  ACCENT_PALETTES,
  DEFAULT_APPEARANCE_TUNING,
  useTheme,
  type SurfaceSpacingPreset,
} from '../../hooks/useTheme';
import { playUiSound, unlockUiSounds } from '../../services/uiSounds';
import {
  IMAGE_WHEEL_ZOOM_MAX_SENSITIVITY,
  IMAGE_WHEEL_ZOOM_MIN_SENSITIVITY,
} from '../../lib/imagePanZoom';
import { useT } from '../../lib/i18n';
import type { MessageKey } from '../../lib/i18n/en';
import type { AppearanceMode } from '../../lib/workbenchAmbient';
import { SettingsGroup, SettingsRow } from './SettingsLayout';
import { ThemePicker } from './ThemePicker';

const ACCENT_LABELS: Readonly<Partial<Record<string, MessageKey>>> = {
  Violet: 'workspaces.accent.violet',
  Apricot: 'settings.appearance.apricot',
  Stone: 'settings.appearance.stone',
  Rose: 'workspaces.accent.rose',
  Orange: 'workspaces.accent.orange',
  Amber: 'workspaces.accent.amber',
  Green: 'workspaces.accent.green',
  Cyan: 'workspaces.accent.cyan',
  Blue: 'workspaces.accent.blue',
};

const APPEARANCE_MODES: { value: AppearanceMode; labelKey: MessageKey }[] = [
  { value: 'light', labelKey: 'settings.appearance.mode.light' },
  { value: 'dark', labelKey: 'settings.appearance.mode.dark' },
  { value: 'system', labelKey: 'settings.appearance.mode.system' },
];

function SliderValue({ children }: { children: string }) {
  return <span className="settings-slider-value">{children}</span>;
}

export function SettingsAppearancePanel({
  value,
  onChange,
}: {
  value: StudioSettingsFormState;
  onChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
}) {
  const { preferences, previewPreferences, appearance } = useTheme();
  const { t } = useT();
  const preview = (patch: Partial<typeof preferences>) =>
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
        onPreview={preview}
      />
      <AppearanceDisplaySection preferences={preferences} onPreview={preview} />
      <AppearanceFineTuneSection
        preferences={preferences}
        hasFineTuning={hasFineTuning}
        onPreview={preview}
      />
      <AppearanceSoundsSection preferences={preferences} onPreview={preview} />
      <AppearanceLayoutAndHistorySections value={value} onChange={onChange} />
    </div>
  );
}

type ThemePreferences = ReturnType<typeof useTheme>['preferences'];
type ThemeAppearance = ReturnType<typeof useTheme>['appearance'];

function AppearanceThemeSection({
  preferences,
  appearance,
  palette,
  onPreview,
}: {
  preferences: ThemePreferences;
  appearance: ThemeAppearance;
  palette: (typeof ACCENT_PALETTES)[number];
  onPreview: (patch: Partial<ThemePreferences>) => void;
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
          onChange={(theme) => onPreview({ theme })}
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
              onClick={() => onPreview({ appearance: mode.value })}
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
                onClick={() => onPreview({ accent: entry.name })}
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
}: {
  preferences: ThemePreferences;
  onPreview: (patch: Partial<ThemePreferences>) => void;
}) {
  const { t } = useT();
  const zoomPercent = `${Math.round(preferences.zoomSensitivity * 100)}%`;
  return (
    <SettingsGroup id="appearance.display">
      <SettingsRow id="textSize">
        <Slider
          aria-label={t('settings.row.textSize')}
          aria-valuetext={`${preferences.fontSize}px`}
          min={13}
          max={20}
          step={1}
          value={preferences.fontSize}
          onValueChange={(nextValue) => onPreview({ fontSize: nextValue })}
        />
        <SliderValue>{`${preferences.fontSize}px`}</SliderValue>
      </SettingsRow>
      <SettingsRow id="motion">
        <Select<string>
          modal={false}
          value={String(preferences.motion)}
          onValueChange={(nextValue: string | null) =>
            onPreview({ motion: (nextValue ?? '') === 'reduced' ? 'reduced' : 'system' })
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
        <Slider
          aria-label={t('settings.appearance.zoomSensitivity')}
          aria-valuetext={zoomPercent}
          min={IMAGE_WHEEL_ZOOM_MIN_SENSITIVITY}
          max={IMAGE_WHEEL_ZOOM_MAX_SENSITIVITY}
          step={0.05}
          value={preferences.zoomSensitivity}
          onValueChange={(nextValue) => onPreview({ zoomSensitivity: nextValue })}
        />
        <SliderValue>{zoomPercent}</SliderValue>
      </SettingsRow>
    </SettingsGroup>
  );
}

function AppearanceFineTuneSection({
  preferences,
  hasFineTuning,
  onPreview,
}: {
  preferences: ThemePreferences;
  hasFineTuning: boolean;
  onPreview: (patch: Partial<ThemePreferences>) => void;
}) {
  const { t } = useT();
  const brightnessLabel = `${preferences.surfaceBrightness > 0 ? '+' : ''}${preferences.surfaceBrightness}%`;
  const slider = (
    key: 'surfaceBrightness' | 'surfaceContrast' | 'surfaceSaturation' | 'surfaceTint',
    labelKey: MessageKey,
    range: { min: number; max: number; step: number },
    label: string,
  ) => (
    <>
      <Slider
        aria-label={t(labelKey)}
        aria-valuetext={label}
        min={range.min}
        max={range.max}
        step={range.step}
        value={preferences[key]}
        onValueChange={(nextValue) => onPreview({ [key]: nextValue })}
      />
      <SliderValue>{label}</SliderValue>
    </>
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
              onPreview({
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
          {slider(
            'surfaceBrightness',
            'settings.row.surfaceBrightness',
            { min: -20, max: 20, step: 1 },
            brightnessLabel,
          )}
        </SettingsRow>
        <SettingsRow id="surfaceContrast">
          {slider(
            'surfaceContrast',
            'settings.row.surfaceContrast',
            { min: 60, max: 150, step: 5 },
            `${preferences.surfaceContrast}%`,
          )}
        </SettingsRow>
        <SettingsRow id="surfaceSaturation">
          {slider(
            'surfaceSaturation',
            'settings.row.surfaceSaturation',
            { min: 0, max: 160, step: 5 },
            `${preferences.surfaceSaturation}%`,
          )}
        </SettingsRow>
        <SettingsRow id="surfaceTint">
          {slider(
            'surfaceTint',
            'settings.row.surfaceTint',
            { min: 0, max: 100, step: 5 },
            `${preferences.surfaceTint}%`,
          )}
        </SettingsRow>
        <SettingsRow id="spacing">
          <Select<string>
            modal={false}
            value={preferences.spacing}
            onValueChange={(nextValue: string | null) =>
              onPreview({ spacing: (nextValue ?? 'tight') as SurfaceSpacingPreset })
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
  onPreview,
}: {
  preferences: ThemePreferences;
  onPreview: (patch: Partial<ThemePreferences>) => void;
}) {
  const { t } = useT();
  const soundVolumeLabel = `${Math.round(preferences.uiSoundsVolume * 100)}%`;
  return (
    <SettingsGroup id="appearance.sounds">
      <SettingsRow id="uiSounds">
        <Switch
          aria-label={t('settings.row.uiSounds')}
          data-ui-sound="none"
          checked={preferences.uiSounds}
          onCheckedChange={(nextChecked) => {
            if (!nextChecked) playUiSound('toggle-off');
            onPreview({ uiSounds: nextChecked });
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
          <Slider
            aria-label={t('settings.row.soundVolume')}
            aria-valuetext={soundVolumeLabel}
            min={0.1}
            max={1}
            step={0.05}
            value={preferences.uiSoundsVolume}
            onValueChange={(nextValue) => onPreview({ uiSoundsVolume: nextValue })}
          />
          <SliderValue>{soundVolumeLabel}</SliderValue>
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}

function AppearanceLayoutAndHistorySections({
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

      <SettingsGroup id="appearance.history">
        <SettingsRow id="allResults">
          <Switch
            aria-label={t('settings.row.allResults')}
            checked={value.showWorkspaceHistoryInCarousel}
            onCheckedChange={(nextChecked) =>
              onChange((current) => ({ ...current, showWorkspaceHistoryInCarousel: nextChecked }))
            }
          />
        </SettingsRow>
        <SettingsRow id="clearReview">
          <Switch
            aria-label={t('settings.row.clearReview')}
            checked={value.clearReviewJobsOnStartup}
            onCheckedChange={(nextChecked) =>
              onChange((current) => ({ ...current, clearReviewJobsOnStartup: nextChecked }))
            }
          />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}
