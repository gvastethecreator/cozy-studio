import type { Dispatch, SetStateAction } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/Slider';
import { Switch } from '@/components/ui/switch';
import { formatPercent, useT } from '../../lib/i18n';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import { SettingsGroup, SettingsRow } from './SettingsLayout';

/** What a style starts with when it joins a prompt. */
export function StyleDefaults({
  value,
  onChange,
}: {
  value: StudioSettingsFormState;
  onChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
}) {
  const { t } = useT();
  return (
    <SettingsGroup id="styles.defaults">
      <SettingsRow id="styleIntensity">
        <Slider
          aria-label={t('settings.general.styleIntensity')}
          aria-valuetext={formatPercent(value.defaultStyleIntensity * 100)}
          min={0.1}
          max={1}
          step={0.05}
          value={value.defaultStyleIntensity}
          onValueChange={(nextValue) =>
            onChange((current) => ({
              ...current,
              defaultStyleIntensity: nextValue,
            }))
          }
        />
        <span className="settings-slider-value">
          {formatPercent(value.defaultStyleIntensity * 100)}
        </span>
      </SettingsRow>
      <SettingsRow id="referenceMode">
        <Select<string>
          modal={false}
          value={String(value.defaultStyleReferenceMode)}
          onValueChange={(nextValue: string | null) =>
            onChange((current) => ({
              ...current,
              defaultStyleReferenceMode: (nextValue ??
                '') as StudioSettingsFormState['defaultStyleReferenceMode'],
            }))
          }
          items={[
            { value: String('preserve'), label: String(t('settings.general.referencePreserve')) },
            {
              value: String('reinterpret'),
              label: String(t('settings.general.referenceReinterpret')),
            },
          ]}
        >
          <SelectTrigger aria-label={t('settings.general.referenceMode')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('preserve')}>
              {t('settings.general.referencePreserve')}
            </SelectItem>
            <SelectItem value={String('reinterpret')}>
              {t('settings.general.referenceReinterpret')}
            </SelectItem>
          </SelectContent>
        </Select>
      </SettingsRow>
      <SettingsRow id="detailedInstructions">
        <Switch
          aria-label={t('settings.general.detailedInstructions')}
          checked={value.intentionalStylesV1}
          onCheckedChange={(nextChecked) =>
            onChange((current) => ({ ...current, intentionalStylesV1: nextChecked }))
          }
        />
      </SettingsRow>
    </SettingsGroup>
  );
}
