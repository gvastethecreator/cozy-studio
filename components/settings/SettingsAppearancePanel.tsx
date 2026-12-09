import { Field, FieldLabel } from '@/components/ui/field';
import { Toggle } from '@/components/ui/toggle';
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

export function SettingsAppearancePanel({
  value,
  onChange,
}: {
  value: StudioSettingsFormState;
  onChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
}) {
  const { preferences, previewPreferences } = useTheme();
  const { t } = useT();
  const zoomPercent = `${Math.round(preferences.zoomSensitivity * 100)}%`;
  const brightnessLabel = `${preferences.surfaceBrightness > 0 ? '+' : ''}${preferences.surfaceBrightness}%`;
  const contrastLabel = `${preferences.surfaceContrast}%`;
  const saturationLabel = `${preferences.surfaceSaturation}%`;
  const tintLabel = `${preferences.surfaceTint}%`;
  const fontSizeLabel = `${preferences.fontSize}px`;
  const soundVolumeLabel = `${Math.round(preferences.uiSoundsVolume * 100)}%`;
  const hasCustomSurfaceTuning =
    preferences.surfaceBrightness !== DEFAULT_APPEARANCE_TUNING.surfaceBrightness ||
    preferences.surfaceContrast !== DEFAULT_APPEARANCE_TUNING.surfaceContrast ||
    preferences.surfaceSaturation !== DEFAULT_APPEARANCE_TUNING.surfaceSaturation ||
    preferences.surfaceTint !== DEFAULT_APPEARANCE_TUNING.surfaceTint ||
    preferences.spacing !== DEFAULT_APPEARANCE_TUNING.spacing ||
    preferences.fontSize !== DEFAULT_APPEARANCE_TUNING.fontSize;
  return (
    <div className="settings-form-stack">
      <div className="settings-group">
        <h3>Appearance</h3>
        <Field className="settings-row">
          <FieldLabel aria-label="Theme" className="block min-w-0">
            <strong>Theme</strong>
          </FieldLabel>
          <Select<string>
            modal={false}
            value={String(preferences.appearance)}
            onValueChange={(nextValue: string | null) =>
              previewPreferences({
                ...preferences,
                appearance: (nextValue ?? '') === 'light' ? 'light' : 'dark',
              })
            }
            items={[
              { value: String('dark'), label: 'Carbon' },
              { value: String('light'), label: 'Paper' },
            ]}
          >
            <SelectTrigger className="" aria-label="Theme">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={String('dark')}>Carbon</SelectItem>
              <SelectItem value={String('light')}>Paper</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <div className="settings-row settings-accent-picker">
          <strong>Accent color</strong>
          <div role="group" aria-label="Accent color">
            {ACCENT_PALETTES.map((palette) => (
              <Toggle
                variant="ghost"
                key={palette.name}
                aria-label={`Accent: ${palette.name}`}
                pressed={preferences.accent === palette.name}
                onClick={() => previewPreferences({ ...preferences, accent: palette.name })}
                className="settings-accent-option"
              >
                <span
                  style={{ backgroundColor: `rgb(${palette.colors[500]})` }}
                  aria-hidden="true"
                />
                {palette.name}
              </Toggle>
            ))}
          </div>
        </div>
        <Field className="settings-row">
          <FieldLabel aria-label="Motion preference" className="block min-w-0">
            <strong>Motion</strong>
            <small>Follow your system or reduce movement.</small>
          </FieldLabel>
          <Select<string>
            modal={false}
            value={String(preferences.motion)}
            onValueChange={(nextValue: string | null) =>
              previewPreferences({
                ...preferences,
                motion: (nextValue ?? '') === 'reduced' ? 'reduced' : 'system',
              })
            }
            items={[
              { value: String('system'), label: 'System' },
              { value: String('reduced'), label: 'Reduced' },
            ]}
          >
            <SelectTrigger className="" aria-label="Motion preference">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={String('system')}>System</SelectItem>
              <SelectItem value={String('reduced')}>Reduced</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <label className="settings-row">
          <span>
            <strong>{t('settings.appearance.zoomSensitivity')}</strong>
            <small>{t('settings.appearance.zoomSensitivityHint')}</small>
          </span>
          <span className="flex items-center gap-2">
            <Slider
              className=""
              aria-label={t('settings.appearance.zoomSensitivity')}
              aria-valuetext={zoomPercent}
              min={IMAGE_WHEEL_ZOOM_MIN_SENSITIVITY}
              max={IMAGE_WHEEL_ZOOM_MAX_SENSITIVITY}
              step={0.05}
              value={preferences.zoomSensitivity}
              onValueChange={(nextValue) =>
                previewPreferences({
                  ...preferences,
                  zoomSensitivity: nextValue,
                })
              }
            />
            <span>{zoomPercent}</span>
          </span>
        </label>
      </div>
      <div className="settings-group">
        <div className="flex items-center justify-between gap-2">
          <h3>Surface &amp; typography</h3>
          {hasCustomSurfaceTuning && (
            <Button
              variant="ghost"
              size="xs"
              type="button"
              onClick={() =>
                previewPreferences({
                  ...preferences,
                  surfaceBrightness: DEFAULT_APPEARANCE_TUNING.surfaceBrightness,
                  surfaceContrast: DEFAULT_APPEARANCE_TUNING.surfaceContrast,
                  surfaceSaturation: DEFAULT_APPEARANCE_TUNING.surfaceSaturation,
                  surfaceTint: DEFAULT_APPEARANCE_TUNING.surfaceTint,
                  spacing: DEFAULT_APPEARANCE_TUNING.spacing,
                  fontSize: DEFAULT_APPEARANCE_TUNING.fontSize,
                })
              }
            >
              Reset
            </Button>
          )}
        </div>
        <label className="settings-row">
          <span>
            <strong>Brightness</strong>
            <small>Shift dark or light interface surface luminance.</small>
          </span>
          <span className="flex items-center gap-2">
            <Slider
              aria-label="Surface brightness"
              aria-valuetext={brightnessLabel}
              min={-20}
              max={20}
              step={1}
              value={preferences.surfaceBrightness}
              onValueChange={(nextValue) =>
                previewPreferences({ ...preferences, surfaceBrightness: nextValue })
              }
            />
            <span className="w-11 text-right text-xs tabular-nums text-[color:var(--wb-muted)]">
              {brightnessLabel}
            </span>
          </span>
        </label>
        <label className="settings-row">
          <span>
            <strong>Contrast</strong>
            <small>Adjust separation between panels, cards, and inputs.</small>
          </span>
          <span className="flex items-center gap-2">
            <Slider
              aria-label="Surface contrast"
              aria-valuetext={contrastLabel}
              min={60}
              max={150}
              step={5}
              value={preferences.surfaceContrast}
              onValueChange={(nextValue) =>
                previewPreferences({ ...preferences, surfaceContrast: nextValue })
              }
            />
            <span className="w-11 text-right text-xs tabular-nums text-[color:var(--wb-muted)]">
              {contrastLabel}
            </span>
          </span>
        </label>
        <label className="settings-row">
          <span>
            <strong>Saturation</strong>
            <small>Control color intensity of accent and tinted surfaces.</small>
          </span>
          <span className="flex items-center gap-2">
            <Slider
              aria-label="Surface saturation"
              aria-valuetext={saturationLabel}
              min={0}
              max={160}
              step={5}
              value={preferences.surfaceSaturation}
              onValueChange={(nextValue) =>
                previewPreferences({ ...preferences, surfaceSaturation: nextValue })
              }
            />
            <span className="w-11 text-right text-xs tabular-nums text-[color:var(--wb-muted)]">
              {saturationLabel}
            </span>
          </span>
        </label>
        <label className="settings-row">
          <span>
            <strong>Surface tint</strong>
            <small>Blend a subtle hint of the accent hue into interface surfaces.</small>
          </span>
          <span className="flex items-center gap-2">
            <Slider
              aria-label="Surface tint"
              aria-valuetext={tintLabel}
              min={0}
              max={100}
              step={5}
              value={preferences.surfaceTint}
              onValueChange={(nextValue) =>
                previewPreferences({ ...preferences, surfaceTint: nextValue })
              }
            />
            <span className="w-11 text-right text-xs tabular-nums text-[color:var(--wb-muted)]">
              {tintLabel}
            </span>
          </span>
        </label>
        <Field className="settings-row">
          <FieldLabel aria-label="Interface spacing" className="block min-w-0">
            <strong>Spacing</strong>
            <small>Adjust control height and padding density.</small>
          </FieldLabel>
          <Select<string>
            modal={false}
            value={preferences.spacing}
            onValueChange={(nextValue: string | null) => {
              const next = (nextValue ?? 'tight') as SurfaceSpacingPreset;
              previewPreferences({ ...preferences, spacing: next });
            }}
            items={[
              { value: 'tight', label: 'Tight' },
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'spacious', label: 'Spacious' },
            ]}
          >
            <SelectTrigger aria-label="Interface spacing">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tight">Tight</SelectItem>
              <SelectItem value="comfortable">Comfortable</SelectItem>
              <SelectItem value="spacious">Spacious</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <label className="settings-row">
          <span>
            <strong>Text size</strong>
            <small>Scale base interface typography.</small>
          </span>
          <span className="flex items-center gap-2">
            <Slider
              aria-label="Text size"
              aria-valuetext={fontSizeLabel}
              min={13}
              max={18}
              step={1}
              value={preferences.fontSize}
              onValueChange={(nextValue) =>
                previewPreferences({ ...preferences, fontSize: nextValue })
              }
            />
            <span className="w-11 text-right text-xs tabular-nums text-[color:var(--wb-muted)]">
              {fontSizeLabel}
            </span>
          </span>
        </label>
      </div>
      <div className="settings-group">
        <h3>Interface sounds</h3>
        <label className="settings-row">
          <span>
            <strong>UI sounds</strong>
            <small>Subtle synthesized audio cues for buttons, toggles, sliders, and notices.</small>
          </span>
          <Switch
            aria-label="UI sounds"
            data-ui-sound="none"
            checked={preferences.uiSounds}
            onCheckedChange={(nextChecked) => {
              if (!nextChecked) {
                playUiSound('toggle-off');
              }
              previewPreferences({ ...preferences, uiSounds: nextChecked });
              if (nextChecked) {
                void unlockUiSounds().then((ready) => {
                  if (ready) playUiSound('toggle-on');
                });
              }
            }}
          />
        </label>
        {preferences.uiSounds && (
          <label className="settings-row">
            <span>
              <strong>Sound volume</strong>
              <small>Master level for interface audio cues.</small>
            </span>
            <span className="flex items-center gap-2">
              <Slider
                aria-label="Sound volume"
                aria-valuetext={soundVolumeLabel}
                min={0.1}
                max={1}
                step={0.05}
                value={preferences.uiSoundsVolume}
                onValueChange={(nextValue) =>
                  previewPreferences({ ...preferences, uiSoundsVolume: nextValue })
                }
              />
              <span className="w-11 text-right text-xs tabular-nums text-[color:var(--wb-muted)]">
                {soundVolumeLabel}
              </span>
            </span>
          </label>
        )}
      </div>
      <div className="settings-group">
        <h3>Panel layout</h3>
        {(
          [
            { key: 'toolsPanelSide', label: 'Tools panel position' },
            { key: 'jobsPanelSide', label: 'Jobs panel position' },
          ] as const
        ).map(({ key, label }) => (
          <Field className="settings-row" key={key}>
            <FieldLabel aria-label={label} className="block">
              <strong>{label}</strong>
            </FieldLabel>
            <Select<string>
              modal={false}
              value={String(value[key])}
              onValueChange={(nextValue: string | null) =>
                onChange((current) => ({
                  ...current,
                  [key]: (nextValue ?? '') as 'left' | 'right',
                }))
              }
              items={[
                { value: String('left'), label: 'Left' },
                { value: String('right'), label: 'Right' },
              ]}
            >
              <SelectTrigger className="" aria-label={label}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={String('left')}>Left</SelectItem>
                <SelectItem value={String('right')}>Right</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        ))}
        <label className="settings-row">
          <strong>Compact workspace controls</strong>
          <Switch
            aria-label="Compact workspace controls"
            checked={value.commandCenterCompactMode}
            onCheckedChange={(nextChecked) =>
              onChange((current) => ({
                ...current,
                commandCenterCompactMode: nextChecked,
              }))
            }
          />
        </label>
      </div>
      <div className="settings-group">
        <h3>History &amp; jobs</h3>
        <label className="settings-row">
          <span>
            <strong>Show all workspace results</strong>
            <small>Include results from every workflow in the carousel.</small>
          </span>
          <Switch
            aria-label="Show all workspace results"
            checked={value.showWorkspaceHistoryInCarousel}
            onCheckedChange={(nextChecked) =>
              onChange((current) => ({
                ...current,
                showWorkspaceHistoryInCarousel: nextChecked,
              }))
            }
          />
        </label>
        <label className="settings-row">
          <span>
            <strong>Clear review list on startup</strong>
            <small>Hide past review and failed jobs. Keep their records and images.</small>
          </span>
          <Switch
            aria-label="Clear review list on startup"
            checked={value.clearReviewJobsOnStartup}
            onCheckedChange={(nextChecked) =>
              onChange((current) => ({
                ...current,
                clearReviewJobsOnStartup: nextChecked,
              }))
            }
          />
        </label>
      </div>
    </div>
  );
}
