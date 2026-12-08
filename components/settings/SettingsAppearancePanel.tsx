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
import { ACCENT_PALETTES, useTheme } from '../../hooks/useTheme';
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
        <fieldset className="settings-accent-picker">
          <legend>Accent color</legend>
          <div>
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
        </fieldset>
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
