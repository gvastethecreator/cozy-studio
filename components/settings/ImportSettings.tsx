import type { Dispatch, SetStateAction } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useT } from '../../lib/i18n';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import { SettingsInfo, SettingsRow } from './SettingsLayout';

/** The duplicate import policy: one row per case, the first choice is the default. */
const DUPLICATE_POLICY_ROWS = [
  {
    row: 'duplicateSameWorkspace',
    key: 'sameWorkspace',
    choices: [
      { value: 'link', label: 'settings.duplicates.policy.sameWorkspace.link' },
      { value: 'import', label: 'settings.duplicates.policy.sameWorkspace.import' },
    ],
  },
  {
    row: 'duplicateOtherWorkspace',
    key: 'otherWorkspace',
    choices: [
      { value: 'import', label: 'settings.duplicates.policy.otherWorkspace.import' },
      { value: 'skip', label: 'settings.duplicates.policy.otherWorkspace.skip' },
    ],
  },
  {
    row: 'duplicateTrash',
    key: 'trash',
    choices: [
      { value: 'restore', label: 'settings.duplicates.policy.trash.restore' },
      { value: 'import', label: 'settings.duplicates.policy.trash.import' },
    ],
  },
] as const;

/** How imports behave: looking for folders by itself, and what to do with a repeated file. */
export function ImportSettings({
  value,
  onChange,
}: {
  value: StudioSettingsFormState;
  onChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
}) {
  const { t } = useT();
  const label = t('settings.row.importDuplicates');
  return (
    <>
      <SettingsRow id="discoverImages">
        <Switch
          aria-label={t('settings.library.discoverExternal')}
          checked={value.autoDetectOutputSources}
          onCheckedChange={(nextChecked) =>
            onChange((current) => ({ ...current, autoDetectOutputSources: nextChecked }))
          }
        />
      </SettingsRow>
      <details className="settings-disclosure">
        <summary data-settings-row="importDuplicates">
          {label}
          <SettingsInfo text={t('settings.tip.importDuplicates')} label={label} />
          <span className="settings-disclosure-value">
            {t('settings.importSources.duplicatesAction')}
          </span>
        </summary>
        {DUPLICATE_POLICY_ROWS.map(({ row, key, choices }) => {
          const chosen = choices.find((choice) => choice.value === value.duplicateImports[key]);
          return (
            <SettingsRow key={row} id={row}>
              <Select<string>
                modal={false}
                value={value.duplicateImports[key]}
                onValueChange={(next: string | null) =>
                  onChange((current) => ({
                    ...current,
                    duplicateImports: { ...current.duplicateImports, [key]: next },
                  }))
                }
                items={choices.map((choice) => ({ ...choice, label: t(choice.label) }))}
              >
                <SelectTrigger
                  aria-label={t(`settings.row.${row}`)}
                  data-tooltip={chosen && t(`${chosen.label}.tip`)}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((choice) => (
                    <SelectItem key={choice.value} value={choice.value}>
                      {t(choice.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingsRow>
          );
        })}
      </details>
    </>
  );
}
