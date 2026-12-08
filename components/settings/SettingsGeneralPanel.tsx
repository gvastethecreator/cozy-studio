import { Field, FieldLabel } from '@/components/ui/field';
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
import { useT } from '../../lib/i18n';

// Each language is named in itself so a user can find theirs whatever the current language is.
const LANGUAGE_OPTIONS: { value: StudioLanguage; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
];

export function SettingsGeneralPanel({
  value,
  onChange,
}: {
  value: StudioSettingsFormState;
  onChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
}) {
  const { t } = useT();
  return (
    <section className="settings-form-stack">
      <div className="settings-group">
        <h3>{t('settings.language.heading')}</h3>
        <Field className="settings-row">
          <FieldLabel aria-label={t('settings.language.label')} className="block min-w-0">
            <strong>{t('settings.language.label')}</strong>
            <small>{t('settings.language.hint')}</small>
          </FieldLabel>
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
            <SelectTrigger
              className=""
              aria-label={t('settings.language.label')}
              lang={value.language}
            >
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
        </Field>
      </div>
      <div className="settings-group">
        <h3>{t('settings.general.startup')}</h3>
        <Field className="settings-row">
          <FieldLabel aria-label={t('settings.general.startupWorkflow')} className="block min-w-0">
            <strong>{t('settings.general.startupWorkflow')}</strong>
            <small>{t('settings.general.startupWorkflowHint')}</small>
          </FieldLabel>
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
            <SelectTrigger className="" aria-label={t('settings.general.startupWorkflow')}>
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
        </Field>
      </div>
      <div className="settings-group">
        <h3>{t('settings.general.styleDefaults')}</h3>
        <label className="settings-row">
          <span>
            <strong>{t('settings.general.styleIntensity')}</strong>
            <small>{t('settings.general.styleIntensityHint')}</small>
          </span>
          <span className="flex items-center gap-2">
            <Slider
              className=""
              aria-label={t('settings.general.styleIntensity')}
              aria-valuetext={`${Math.round(value.defaultStyleIntensity * 100)}%`}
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
            <span>{Math.round(value.defaultStyleIntensity * 100)}%</span>
          </span>
        </label>
        <Field className="settings-row">
          <FieldLabel aria-label={t('settings.general.referenceMode')} className="block min-w-0">
            <strong>{t('settings.general.referenceMode')}</strong>
            <small>{t('settings.general.referenceModeHint')}</small>
          </FieldLabel>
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
            <SelectTrigger className="" aria-label={t('settings.general.referenceMode')}>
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
        </Field>
      </div>
      <details className="settings-disclosure">
        <summary>{t('settings.general.advancedStyle')}</summary>
        <label className="settings-row">
          <span>
            <strong>{t('settings.general.detailedInstructions')}</strong>
            <small>{t('settings.general.detailedInstructionsHint')}</small>
          </span>
          <Switch
            aria-label={t('settings.general.detailedInstructions')}
            checked={value.intentionalStylesV1}
            onCheckedChange={(nextChecked) =>
              onChange((current) => ({ ...current, intentionalStylesV1: nextChecked }))
            }
          />
        </label>
      </details>
    </section>
  );
}

function formatWorkflowOption(id: PreferredWorkflow, t: ReturnType<typeof useT>['t']) {
  const name =
    id === 'default'
      ? t('settings.general.defaultWorkflow')
      : (RECIPE_DISCOVERY_CATALOG.find((entry) => entry.id === id)?.title ?? id);
  return isWorkflowEnabled(id) ? name : t('settings.general.workflowTurnedOff', { name });
}
