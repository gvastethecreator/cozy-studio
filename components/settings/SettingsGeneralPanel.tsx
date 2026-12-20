import { Button } from '@/components/ui/button';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  SelectGroup,
  SelectLabel,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/Slider';
import { Switch } from '@/components/ui/switch';
import type { Dispatch, SetStateAction } from 'react';
import { extensionWorkflowTitle } from '../../lib/codeExtensionState';
import { groupRecipeDiscoveryEntries } from '../../lib/recipeDiscoveryProjection';
import { useWorkflowCards, workflowCardTitle } from '../../lib/workflowCardMeta';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import type { StudioLanguage } from '../../packages/shared/src/studioSettings';
import { formatPercent, useT } from '../../lib/i18n';
import { SettingsGroup, SettingsRow } from './SettingsLayout';

// Each language is named in itself so a user can find theirs whatever the current language is.
const LANGUAGE_OPTIONS: { value: StudioLanguage; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
];

export function SettingsGeneralPanel({
  value,
  onChange,
  onOpenSetup,
}: {
  value: StudioSettingsFormState;
  onChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
  /** Missing while there are unsaved changes, which opening the setup would drop. */
  onOpenSetup?: () => void;
}) {
  const { t } = useT();
  const groups = groupRecipeDiscoveryEntries(useWorkflowCards(), true).map(({ id, entries }) => ({
    type: 'group' as const,
    label: t(`create.workflow.group.${id}`),
    items: [
      ...(id === 'create'
        ? [{ value: 'default', label: t('settings.general.defaultWorkflow') }]
        : []),
      ...entries.map((entry) => ({ value: entry.id, label: workflowCardTitle(entry) })),
    ],
  }));
  const preferred = value.preferredWorkflow;
  const available = groups.some((group) => group.items.some((item) => item.value === preferred));
  return (
    <div className="settings-form-stack">
      <SettingsGroup id="general.language">
        <SettingsRow id="language">
          <Select<string>
            modal={false}
            value={String(value.language)}
            onValueChange={(nextValue: string | null) =>
              onChange((current) => ({
                ...current,
                language: (nextValue ?? '') as StudioLanguage,
              }))
            }
            items={[
              ...[
                LANGUAGE_OPTIONS.map((option) => ({
                  value: String(option.value),
                  label: String(option.label),
                })),
              ]
                .flat()
                .filter((item) => item != null && typeof item === 'object'),
            ]}
          >
            <SelectTrigger aria-label={t('settings.language.label')} lang={value.language}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={String(option.value)} lang={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup id="general.startup">
        <SettingsRow id="startupWorkflow">
          <Select<string>
            modal={false}
            value={preferred}
            onValueChange={(next: string | null) => {
              if (next) onChange((current) => ({ ...current, preferredWorkflow: next }));
            }}
            items={groups}
          >
            <SelectTrigger aria-label={t('settings.general.startupWorkflow')}>
              <SelectValue>
                {available
                  ? undefined
                  : t('settings.general.workflowUnavailable', {
                      name: extensionWorkflowTitle(preferred) ?? preferred,
                    })}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {groups.map((group) => (
                <SelectGroup key={group.label}>
                  <SelectLabel>{group.label}</SelectLabel>
                  {group.items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup id="general.styles">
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
      <SettingsGroup id="general.setup">
        <SettingsRow id="setupGuide">
          <Button type="button" variant="outline" disabled={!onOpenSetup} onClick={onOpenSetup}>
            {t('onboarding.settingsRow.open')}
          </Button>
        </SettingsRow>
      </SettingsGroup>
    </div>
  );
}
