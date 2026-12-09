import { Field, FieldLabel } from '@/components/ui/field';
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
  validateOutputTemplate,
} from '../../packages/shared/src/outputLayout';
import {
  OUTPUT_SUBFOLDER_PRESETS,
  buildStudioSettingsPatch,
  type StudioSettingsFormState,
} from '../../lib/studioSettingsForm';
import type { StudioOutputOrganizationSettings } from '../../packages/shared/src/studioSettings';
import { useT } from '../../lib/i18n';
import { applyWorkspaceFolders } from '../../services/studio-api/catalog';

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
  const [applyState, setApplyState] = useState<{ busy: boolean; message: string | null }>({
    busy: false,
    message: null,
  });
  const runApplyWorkspaceFolders = async () => {
    setApplyState({ busy: true, message: null });
    try {
      const result = await applyWorkspaceFolders();
      setApplyState({
        busy: false,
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
  const levels = value.outputSubfolderPreset.split('/').filter(Boolean);
  const selectedLevels = new Set(levels);
  const setLevels = (next: string[]) =>
    onChange((current) => ({ ...current, outputSubfolderPreset: next.join('/') }));
  const error = validateOutputTemplate(value.outputFileNameTemplate);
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
  const root = value.outputDirectory.trim() || `${libraryDir ?? 'Studio data folder'}/outputs`;
  const hasNamePreset = NAME_PRESETS.some((item) => item.value === value.outputFileNameTemplate);
  const showCustomName = customName || !hasNamePreset;
  return (
    <section className="settings-form-stack">
      <label className="settings-row">
        <span>
          <strong>Output directory</strong>
          <small>
            For new images and exports. Existing files move only when you apply workspace folders.
          </small>
        </span>
        <Input
          className=""
          aria-label="Output directory"
          data-tooltip={value.outputDirectory || undefined}
          value={value.outputDirectory}
          placeholder={`${libraryDir ?? 'Studio data folder'}/outputs`}
          onChange={(event) =>
            onChange((current) => ({ ...current, outputDirectory: event.target.value }))
          }
        />
      </label>
      <label className="settings-row">
        <span>
          <strong>{t('settings.output.workspaceFolders')}</strong>
          <small>{t('settings.output.workspaceFoldersHint')}</small>
        </span>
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
                outputSubfolderPreset: (enabled ? ['workspace', ...otherLevels] : otherLevels).join(
                  '/',
                ),
              };
            });
          }}
        />
      </label>
      {levels[0] === 'workspace' && (
        <div className="settings-row">
          <span>
            <strong>{t('settings.output.applyWorkspaceFolders')}</strong>
            <small>{t('settings.output.applyWorkspaceFoldersHint')}</small>
            {applyState.message && <small role="status">{applyState.message}</small>}
          </span>
          <Button
            variant="secondary"
            type="button"
            disabled={applyState.busy}
            onClick={() => void runApplyWorkspaceFolders()}
            className=""
          >
            {applyState.busy
              ? t('settings.output.applyWorkspaceFoldersBusy')
              : t('settings.output.applyWorkspaceFoldersAction')}
          </Button>
        </div>
      )}
      <Field className="settings-row">
        <FieldLabel aria-label="Output folder preset" className="block min-w-0">
          <strong>Folder structure</strong>
        </FieldLabel>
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
                label: String(item.label),
              })),
            ]
              .flat()
              .filter((item) => item != null && typeof item === 'object'),
            { value: String('custom'), label: 'Custom order' },
          ]}
        >
          <SelectTrigger className="" aria-label="Output folder preset">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {OUTPUT_SUBFOLDER_PRESETS.map((item) => (
              <SelectItem key={item.value.join('/')} value={String(item.value.join('/'))}>
                {item.label}
              </SelectItem>
            ))}
            <SelectItem value={String('custom')}>Custom order</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <details className="settings-disclosure" open={customFolders || preset === 'custom'}>
        <summary>Customize folders</summary>
        <div className="settings-folder-levels" aria-label="Folder levels">
          {levels.map((level, index) => (
            <div key={level}>
              <Select<string>
                modal={false}
                value={String(level)}
                onValueChange={(nextValue: string | null) =>
                  setLevels(
                    levels.map((item, position) => (position === index ? (nextValue ?? '') : item)),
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
                <SelectTrigger className="" aria-label={`Folder level ${index + 1}`}>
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
                aria-label={`Remove folder level ${index + 1}`}
                onClick={() => setLevels(levels.filter((_, position) => position !== index))}
                className=""
              >
                Remove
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
              className=""
            >
              Add folder level
            </Button>
          )}
        </div>
      </details>
      <Field className="settings-row">
        <FieldLabel aria-label="Filename preset" className="block min-w-0">
          <strong>Filename preset</strong>
        </FieldLabel>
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
            { value: String('custom'), label: 'Custom template' },
          ]}
        >
          <SelectTrigger className="" aria-label="Filename preset">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {NAME_PRESETS.map((item) => (
              <SelectItem key={item.value} value={String(item.value)}>
                {item.label}
              </SelectItem>
            ))}
            <SelectItem value={String('custom')}>Custom template</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <details className="settings-disclosure" open={showCustomName || Boolean(error)}>
        <summary>Customize filenames</summary>
        <label className="settings-row">
          <span>
            <strong>File name template</strong>
            <small>The actual image extension is added automatically.</small>
          </span>
          <Input
            className=""
            aria-label="File name template"
            aria-invalid={Boolean(error)}
            aria-describedby={`output-filename-help${error ? ' output-filename-error' : ''}`}
            value={value.outputFileNameTemplate}
            onChange={(event) =>
              onChange((current) => ({ ...current, outputFileNameTemplate: event.target.value }))
            }
          />
        </label>
        <p id="output-filename-help" className="studio-muted text-xs">
          Tokens: {OUTPUT_NAME_TOKENS.map((token) => `{${token}}`).join(', ')}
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
        <div className="settings-output-preview">
          <strong>Example path</strong>
          <output>
            {root.replaceAll('\\', '/')}/{relative}
          </output>
          <small>Running jobs keep their current naming settings.</small>
        </div>
      )}
    </section>
  );
}
