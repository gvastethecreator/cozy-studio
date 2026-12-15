import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import {
  OUTPUT_FOLDER_TOKENS,
  OUTPUT_NAME_TOKENS,
  formatOutputRelativePath,
  outputTemplateText,
  validateOutputTemplate,
} from '../../packages/shared/src/outputLayout';
import {
  OUTPUT_SUBFOLDER_PRESETS,
  buildStudioSettingsPatch,
  type StudioSettingsFormState,
} from '../../lib/studioSettingsForm';
import type { StudioOutputOrganizationSettings } from '../../packages/shared/src/studioSettings';
import { useT } from '../../lib/i18n';
import { applyWorkspaceFolders, undoFileMoves } from '../../services/studio-api/catalog';
import { FolderPicker } from '../FolderPicker';
import { SettingsGroup, SettingsRow } from './SettingsLayout';
import { localizedServerText } from '../../lib/serverText';

const NAME_PRESETS = [
  {
    label: 'Date (UTC) · generation · style · prompt',
    value: '{timestampUtc}_{generation}_{style}_{prompt}',
  },
  { label: 'Date · style · prompt', value: '{date}_{style}_{prompt}' },
  { label: 'Date · time · prompt', value: '{date}_{time}_{prompt}' },
  { label: 'Timestamp · provider · job', value: '{timestamp}-{provider}-{jobId}' },
  { label: 'Workspace · workflow · time', value: '{workspace}-{workflow}-{timestamp}' },
  { label: 'Workflow · date', value: '{workflow}-{date}' },
  { label: 'Job ID', value: '{jobId}' },
];

export function SettingsOutputPanel({
  value,
  onChange,
  libraryDir,
}: {
  value: StudioSettingsFormState;
  onChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
  libraryDir: string | null;
}) {
  const { t } = useT();
  const exampleDate = useMemo(() => new Date(), []);
  const [customFolders, setCustomFolders] = useState(false);
  const [customName, setCustomName] = useState(false);
  const [applyState, setApplyState] = useState<{
    busy: boolean;
    message: string | null;
    /** The last move, while it can still be undone. */
    operationId?: string | null;
  }>({
    busy: false,
    message: null,
  });
  const runApplyWorkspaceFolders = async () => {
    setApplyState({ busy: true, message: null });
    try {
      const result = await applyWorkspaceFolders();
      setApplyState({
        busy: false,
        operationId: result.operationId,
        message: t('settings.output.applyWorkspaceFoldersDone', {
          moved: result.movedCount,
          failed: result.failed.length,
        }),
      });
    } catch (error) {
      setApplyState({
        busy: false,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const runUndoWorkspaceFolders = async (operationId: string) => {
    setApplyState({ busy: true, message: null });
    try {
      const result = await undoFileMoves(operationId);
      setApplyState({
        busy: false,
        message: t('settings.output.undoWorkspaceFoldersDone', {
          moved: result.movedCount,
          skipped: result.skipped.length,
        }),
      });
    } catch (error) {
      setApplyState({
        busy: false,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const levels = value.outputSubfolderPreset.split('/').filter(Boolean);
  const selectedLevels = new Set(levels);
  const setLevels = (next: string[]) =>
    onChange((current) => ({ ...current, outputSubfolderPreset: next.join('/') }));
  const problem = validateOutputTemplate(value.outputFileNameTemplate);
  const error =
    problem && localizedServerText(outputTemplateText(value.outputFileNameTemplate), problem);
  const organization = buildStudioSettingsPatch(value)
    .outputOrganization as StudioOutputOrganizationSettings;
  const relative = error
    ? null
    : formatOutputRelativePath(organization, {
        jobId: 'job-42',
        generationNumber: 42,
        workspaceSlug: 'my-workspace',
        providerId: value.defaultProviderId,
        model: 'gpt-image',
        recipeId: value.preferredWorkflow === 'default' ? null : value.preferredWorkflow,
        promptText: 'A small wise owl perched on a brass lantern',
        styleName: 'Kodak Portra 400 - Alec Soth River Portraits',
        createdAt: exampleDate,
        extension: '.png',
      });
  const preset = OUTPUT_SUBFOLDER_PRESETS.some(
    (item) => item.value.join('/') === value.outputSubfolderPreset,
  )
    ? value.outputSubfolderPreset
    : 'custom';
  const root =
    value.outputDirectory.trim() || `${libraryDir ?? t('settings.output.dataFolder')}/outputs`;
  const hasNamePreset = NAME_PRESETS.some((item) => item.value === value.outputFileNameTemplate);
  const showCustomName = customName || !hasNamePreset;
  return (
    <div className="settings-form-stack">
      <SettingsGroup id="output.folder">
        <SettingsRow id="outputDirectory">
          <Input
            aria-label={t('settings.output.directoryAria')}
            data-tooltip={root}
            value={value.outputDirectory}
            placeholder={`${libraryDir ?? t('settings.output.dataFolder')}/outputs`}
            onChange={(event) =>
              onChange((current) => ({ ...current, outputDirectory: event.target.value }))
            }
          />
          <FolderPicker
            purpose="images"
            allowTyping={false}
            value={value.outputDirectory}
            onPick={(outputDirectory) => onChange((current) => ({ ...current, outputDirectory }))}
          />
        </SettingsRow>
        <SettingsRow id="workspaceFolders">
          <Switch
            aria-label={t('settings.output.workspaceFolders')}
            checked={levels[0] === 'workspace'}
            onCheckedChange={(nextChecked) => {
              const enabled = nextChecked;
              onChange((current) => {
                const otherLevels = current.outputSubfolderPreset
                  .split('/')
                  .filter((level) => level && level !== 'workspace');
                return {
                  ...current,
                  outputSubfolderPreset: (enabled
                    ? ['workspace', ...otherLevels]
                    : otherLevels
                  ).join('/'),
                };
              });
            }}
          />
        </SettingsRow>
        {levels[0] === 'workspace' && (
          <SettingsRow
            id="applyWorkspaceFolders"
            status={applyState.message ? <span role="status">{applyState.message}</span> : null}
          >
            <Button
              variant="secondary"
              type="button"
              disabled={applyState.busy}
              onClick={() => void runApplyWorkspaceFolders()}
            >
              {applyState.busy
                ? t('settings.output.applyWorkspaceFoldersBusy')
                : t('settings.output.applyWorkspaceFoldersAction')}
            </Button>
            {applyState.operationId && !applyState.busy ? (
              <Button
                variant="secondary"
                type="button"
                data-tooltip={t('settings.output.undoWorkspaceFoldersHint')}
                onClick={() => void runUndoWorkspaceFolders(applyState.operationId!)}
              >
                {t('settings.output.undoWorkspaceFoldersAction')}
              </Button>
            ) : null}
          </SettingsRow>
        )}
      </SettingsGroup>
      <SettingsGroup id="output.naming">
        <SettingsRow id="folderStructure">
          <Select<string>
            modal={false}
            value={String(customFolders ? 'custom' : preset)}
            onValueChange={(nextValue: string | null) => {
              setCustomFolders((nextValue ?? '') === 'custom');
              if ((nextValue ?? '') !== 'custom')
                setLevels((nextValue ?? '').split('/').filter(Boolean));
            }}
            items={[
              ...[
                OUTPUT_SUBFOLDER_PRESETS.map((item) => ({
                  value: String(item.value.join('/')),
                  label: t(item.labelKey),
                })),
              ]
                .flat()
                .filter((item) => item != null && typeof item === 'object'),
              { value: String('custom'), label: t('settings.output.customOrder') },
            ]}
          >
            <SelectTrigger aria-label={t('settings.output.folderPresetAria')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OUTPUT_SUBFOLDER_PRESETS.map((item) => (
                <SelectItem key={item.value.join('/')} value={String(item.value.join('/'))}>
                  {t(item.labelKey)}
                </SelectItem>
              ))}
              <SelectItem value={String('custom')}>{t('settings.output.customOrder')}</SelectItem>
            </SelectContent>
          </Select>
        </SettingsRow>
        <details className="settings-disclosure" open={customFolders || preset === 'custom'}>
          <summary>{t('settings.output.customizeFolders')}</summary>
          <div className="settings-folder-levels" aria-label={t('settings.output.folderLevels')}>
            {levels.map((level, index) => (
              <div key={level}>
                <Select<string>
                  modal={false}
                  value={String(level)}
                  onValueChange={(nextValue: string | null) =>
                    setLevels(
                      levels.map((item, position) =>
                        position === index ? (nextValue ?? '') : item,
                      ),
                    )
                  }
                  items={[
                    ...[
                      OUTPUT_FOLDER_TOKENS.filter(
                        (token) => token === level || !selectedLevels.has(token),
                      ).map((token) => ({ value: String(token), label: String(token) })),
                    ]
                      .flat()
                      .filter((item) => item != null && typeof item === 'object'),
                  ]}
                >
                  <SelectTrigger aria-label={t('settings.output.folderLevel', { n: index + 1 })}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {OUTPUT_FOLDER_TOKENS.filter(
                      (token) => token === level || !selectedLevels.has(token),
                    ).map((token) => (
                      <SelectItem key={token} value={String(token)}>
                        {token}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="secondary"
                  type="button"
                  aria-label={t('settings.output.removeLevel', { n: index + 1 })}
                  onClick={() => setLevels(levels.filter((_, position) => position !== index))}
                >
                  {t('settings.output.remove')}
                </Button>
              </div>
            ))}
            {levels.length < OUTPUT_FOLDER_TOKENS.length && (
              <Button
                variant="secondary"
                type="button"
                onClick={() =>
                  setLevels([
                    ...levels,
                    OUTPUT_FOLDER_TOKENS.find((token) => !selectedLevels.has(token))!,
                  ])
                }
              >
                {t('settings.output.addLevel')}
              </Button>
            )}
          </div>
        </details>
        <SettingsRow id="filenamePreset">
          <Select<string>
            modal={false}
            value={String(showCustomName ? 'custom' : value.outputFileNameTemplate)}
            onValueChange={(nextValue: string | null) => {
              setCustomName((nextValue ?? '') === 'custom');
              if ((nextValue ?? '') !== 'custom')
                onChange((current) => ({ ...current, outputFileNameTemplate: nextValue ?? '' }));
            }}
            items={[
              ...[
                NAME_PRESETS.map((item) => ({
                  value: String(item.value),
                  label: String(item.label),
                })),
              ]
                .flat()
                .filter((item) => item != null && typeof item === 'object'),
              { value: String('custom'), label: t('settings.output.customTemplate') },
            ]}
          >
            <SelectTrigger aria-label={t('settings.output.namePresetAria')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {NAME_PRESETS.map((item) => (
                <SelectItem key={item.value} value={String(item.value)}>
                  {item.label}
                </SelectItem>
              ))}
              <SelectItem value={String('custom')}>
                {t('settings.output.customTemplate')}
              </SelectItem>
            </SelectContent>
          </Select>
        </SettingsRow>
        <details className="settings-disclosure" open={showCustomName || Boolean(error)}>
          <summary>{t('settings.output.customizeNames')}</summary>
          <SettingsRow id="filenameTemplate">
            <Input
              aria-label={t('settings.output.templateAria')}
              aria-invalid={Boolean(error)}
              aria-describedby={`output-filename-help${error ? ' output-filename-error' : ''}`}
              value={value.outputFileNameTemplate}
              onChange={(event) =>
                onChange((current) => ({ ...current, outputFileNameTemplate: event.target.value }))
              }
            />
          </SettingsRow>
          <p id="output-filename-help" className="settings-note">
            {t('settings.output.tokens', {
              tokens: OUTPUT_NAME_TOKENS.map((token) => `{${token}}`).join(', '),
            })}
          </p>
        </details>
        {error ? (
          <p
            id="output-filename-error"
            role="alert"
            className="text-sm text-[color:var(--wb-danger)]"
          >
            {error}
          </p>
        ) : (
          <div
            className="settings-output-preview"
            data-tooltip={t('settings.output.runningJobsKeep')}
          >
            <strong>{t('settings.output.examplePath')}</strong>
            <output>
              {root.replaceAll('\\', '/')}/{relative}
            </output>
          </div>
        )}
      </SettingsGroup>
    </div>
  );
}
