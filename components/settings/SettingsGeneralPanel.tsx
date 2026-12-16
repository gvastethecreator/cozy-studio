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
import {
  WORKFLOW_CATEGORIES,
  type PreferredWorkflow,
} from '../../packages/shared/src/workflowCatalog';
import { isWorkflowEnabled } from '../../lib/workflowModuleState';
import { RECIPE_DISCOVERY_CATALOG } from '../../lib/recipeCatalog';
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
            value={String(value.preferredWorkflow)}
            onValueChange={(nextValue: string | null) =>
              onChange((current) => ({
                ...current,
                preferredWorkflow: (nextValue ?? '') as PreferredWorkflow,
              }))
            }
            items={[
              ...[
                WORKFLOW_CATEGORIES.map((category) => {
                  // Workflows of turned-off modules are hidden, except the current choice.
                  const workflows = category.workflows.filter(
                    (id) => isWorkflowEnabled(id) || id === value.preferredWorkflow,
                  );
                  if (workflows.length === 0) return null;
                  return {
                    type: 'group' as const,
                    label: category.label,
                    items: [
                      ...[
                        workflows.map((id) => ({
                          value: String(id),
                          label: String(formatWorkflowOption(id, t)),
                        })),
                      ]
                        .flat()
                        .filter((item) => item != null && typeof item === 'object'),
                    ],
                  };
                }),
              ]
                .flat()
                .filter((item) => item != null && typeof item === 'object'),
            ]}
          >
            <SelectTrigger aria-label={t('settings.general.startupWorkflow')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WORKFLOW_CATEGORIES.map((category) => {
                // Workflows of turned-off modules are hidden, except the current choice.
                const workflows = category.workflows.filter(
                  (id) => isWorkflowEnabled(id) || id === value.preferredWorkflow,
                );
                if (workflows.length === 0) return null;
                return (
                  <SelectGroup key={category.id}>
                    <SelectLabel>{category.label}</SelectLabel>
                    {workflows.map((id) => (
                      <SelectItem key={id} value={String(id)}>
                        {formatWorkflowOption(id, t)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                );
              })}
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

function formatWorkflowOption(id: PreferredWorkflow, t: ReturnType<typeof useT>['t']) {
  const name =
    id === 'default'
      ? t('settings.general.defaultWorkflow')
      : (RECIPE_DISCOVERY_CATALOG.find((entry) => entry.id === id)?.title ?? id);
  return isWorkflowEnabled(id) ? name : t('settings.general.workflowTurnedOff', { name });
}
