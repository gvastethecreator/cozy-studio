import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  SelectGroup,
  SelectLabel,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { Dispatch, SetStateAction } from 'react';
import { extensionWorkflowTitle } from '../../lib/codeExtensionState';
import { groupRecipeDiscoveryEntries } from '../../lib/recipeDiscoveryProjection';
import { useWorkflowCards, workflowCardTitle } from '../../lib/workflowCardMeta';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import type { StudioLanguage } from '../../packages/shared/src/studioSettings';
import { useT } from '../../lib/i18n';
import { SettingsGroup, SettingsRow } from './SettingsLayout';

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
      <SettingsGroup id="general.main" hideHeading>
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
    </div>
  );
}
