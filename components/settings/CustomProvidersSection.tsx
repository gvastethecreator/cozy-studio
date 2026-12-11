import { IconDownload, IconPlus, IconUpload, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  isSecretInputName,
  readComfyWorkflowFile,
  type ComfyAppData,
} from '../../packages/shared/src/comfyWorkflowFile';
import {
  COMFY_MAX_CONTROLS,
  COMFY_NODE_MAP_FIELDS,
  CUSTOM_PROVIDER_ASPECT_RATIOS,
  CUSTOM_PROVIDER_IMAGE_SIZES,
  checkComfyWorkflow,
  comfyControlFromRef,
  customProviderHost,
  listComfyOutputNodes,
  listComfyWorkflowInputs,
  parseComfyInputRef,
  suggestComfyControls,
  suggestComfyNodeMap,
  suggestComfyOutputNode,
  type ComfyNodeMapField,
  type ComfyWorkflowControl,
  type CustomProviderDescriptor,
  type CustomProviderIssue,
  type CustomProviderKind,
} from '../../packages/shared/src/customProviders';
import type {
  GenerationProviderCapabilitiesResponse,
  StudioImageSize,
} from '../../packages/shared/src/providerCapabilities';
import type {
  ProviderSecretStatus,
  ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import { providerReadyLabel } from '../../lib/subscriptionAuthUi';
import { providerReadyPillClass } from '../../lib/providerBrand';
import { StudioApiError } from '../../services/studio-api/http';
import {
  createCustomProvider,
  exportCustomProvider,
  listCustomProviders,
  removeCustomProvider,
  testCustomProvider,
  updateCustomProvider,
  validateCustomProvider,
  type CustomProviderView,
} from '../../services/studio-api/providers';
import { ProviderBrandMark, ProviderUntestedBadge } from '../ProviderBrandMark';
import { formatDate as formatLocalDate, t, useT, type TranslationKey } from '../../lib/i18n';
import { ProviderApiKeyControls } from './ProviderApiKeyControls';
import { SettingsInfo } from './SettingsLayout';

type Capability = GenerationProviderCapabilitiesResponse['providers'][number];

interface FormState {
  kind: CustomProviderKind;
  /** The API-format workflow of a ComfyUI provider; undefined until it is chosen or loaded. */
  workflow: unknown;
  workflowName: string;
  nodeMap: Partial<Record<ComfyNodeMapField, string>>;
  /** '' keeps the first image of any node. */
  outputNode: string;
  controls: ComfyWorkflowControl[];
  /** App Mode's choices in the chosen file, for the note; not saved. */
  app: ComfyAppData | null;
  /** Values that looked like keys and were blanked in the chosen file. */
  stripped: number;
  label: string;
  baseUrl: string;
  model: string;
  otherModels: string;
  authType: 'bearer' | 'header' | 'none';
  headerName: string;
  generate: boolean;
  edit: boolean;
  maxInputImages: string;
  maxOutputCount: string;
  imageSizes: StudioImageSize[];
  aspectRatios: string[];
  sizeMode: 'pixels' | 'none';
  responseFormat: 'b64_json' | 'url';
  extraInput: string;
  costPerImage: string;
  currency: string;
  concurrency: string;
  timeoutSeconds: string;
}

const EMPTY_FORM: FormState = {
  kind: 'openai-images',
  workflow: undefined,
  workflowName: '',
  nodeMap: {},
  outputNode: '',
  controls: [],
  app: null,
  stripped: 0,
  label: '',
  baseUrl: '',
  model: '',
  otherModels: '',
  authType: 'bearer',
  headerName: '',
  generate: true,
  edit: false,
  maxInputImages: '1',
  maxOutputCount: '1',
  imageSizes: ['1K'],
  aspectRatios: ['1:1', '16:9', '9:16'],
  sizeMode: 'pixels',
  responseFormat: 'b64_json',
  extraInput: '',
  costPerImage: '',
  currency: 'USD',
  concurrency: '1',
  timeoutSeconds: '180',
};

const AUTH_CHOICES = [
  { value: 'bearer', labelKey: 'settings.customProviders.auth.bearer' },
  { value: 'header', labelKey: 'settings.customProviders.auth.header' },
  { value: 'none', labelKey: 'settings.customProviders.auth.none' },
] as const satisfies readonly { value: string; labelKey: TranslationKey }[];

const KIND_CHOICES = [
  { value: 'openai-images', labelKey: 'settings.customProviders.kind.openaiImages' },
  { value: 'comfy-workflow', labelKey: 'settings.customProviders.kind.comfyWorkflow' },
] as const satisfies readonly { value: string; labelKey: TranslationKey }[];

const KIND_LABELS: Record<CustomProviderKind, TranslationKey> = {
  'openai-images': 'settings.customProviders.kind.openaiCompatible',
  'comfy-workflow': 'settings.customProviders.kind.comfyWorkflow',
};

const NODE_MAP_LABELS: Record<ComfyNodeMapField, TranslationKey> = {
  prompt: 'settings.customProviders.input.prompt',
  negativePrompt: 'settings.customProviders.input.negativePrompt',
  seed: 'settings.customProviders.input.seed',
  width: 'settings.customProviders.input.width',
  height: 'settings.customProviders.input.height',
  batchSize: 'settings.customProviders.input.batchSize',
  inputImage: 'settings.customProviders.input.inputImage',
};

const translatedChoices = (choices: readonly { value: string; labelKey: TranslationKey }[]) =>
  choices.map((choice) => ({ value: choice.value, label: t(choice.labelKey) }));

const NUMBER_INPUTS = new Set<ComfyNodeMapField>(['seed', 'width', 'height', 'batchSize']);
const NOT_USED = '__not_used__';
const ANY_OUTPUT = '__any_output__';

function formFromDescriptor(descriptor: CustomProviderDescriptor): FormState {
  const request = descriptor.kind === 'openai-images' ? descriptor.request : null;
  return {
    kind: descriptor.kind,
    workflow: undefined,
    workflowName: '',
    nodeMap: descriptor.kind === 'comfy-workflow' ? { ...descriptor.nodeMap } : {},
    outputNode: descriptor.kind === 'comfy-workflow' ? (descriptor.outputNode ?? '') : '',
    controls: descriptor.kind === 'comfy-workflow' ? [...(descriptor.controls ?? [])] : [],
    app: null,
    stripped: 0,
    label: descriptor.label,
    baseUrl: descriptor.baseUrl,
    model: descriptor.model,
    otherModels: descriptor.models.filter((model) => model !== descriptor.model).join(', '),
    authType: descriptor.auth.type,
    headerName: descriptor.auth.type === 'header' ? descriptor.auth.headerName : '',
    generate: descriptor.tasks.includes('image_generation'),
    edit: descriptor.tasks.includes('image_edit'),
    maxInputImages: String(descriptor.capabilities.maxInputImages || 1),
    maxOutputCount: String(descriptor.capabilities.maxOutputCount),
    imageSizes: [...descriptor.capabilities.imageSizes],
    aspectRatios: [...descriptor.capabilities.aspectRatios],
    sizeMode: request?.sizeMode ?? 'pixels',
    responseFormat: request?.responseFormat ?? 'b64_json',
    extraInput:
      request && Object.keys(request.extraInput).length
        ? JSON.stringify(request.extraInput, null, 2)
        : '',
    costPerImage: descriptor.cost ? String(descriptor.cost.perImage) : '',
    currency: descriptor.cost?.currency ?? 'USD',
    concurrency: String(descriptor.limits.concurrency),
    timeoutSeconds: String(descriptor.limits.timeoutSeconds),
  };
}

/** The descriptor the server validates; it reports every field it rejects. */
function descriptorFromForm(form: FormState): Record<string, unknown> | CustomProviderIssue {
  const cost = form.costPerImage.trim()
    ? { cost: { perImage: Number(form.costPerImage), currency: form.currency.trim() } }
    : {};
  if (form.kind === 'comfy-workflow') {
    return {
      schemaVersion: 1,
      kind: 'comfy-workflow',
      label: form.label,
      baseUrl: form.baseUrl,
      auth: { type: form.authType === 'none' ? 'none' : 'bearer' },
      nodeMap: form.nodeMap,
      ...(form.outputNode ? { outputNode: form.outputNode } : {}),
      controls: form.controls,
      capabilities: {
        maxOutputCount: Number(form.maxOutputCount),
        imageSizes: form.imageSizes,
        aspectRatios: form.aspectRatios,
      },
      ...cost,
      limits: { concurrency: Number(form.concurrency) },
      ...(form.workflow !== undefined ? { workflow: form.workflow } : {}),
    };
  }
  let extraInput: unknown = {};
  if (form.extraInput.trim()) {
    try {
      extraInput = JSON.parse(form.extraInput);
    } catch {
      return {
        field: 'request.extraInput',
        message: t('settings.customProviders.form.extraInputInvalid'),
      };
    }
  }
  return {
    schemaVersion: 1,
    kind: 'openai-images',
    label: form.label,
    baseUrl: form.baseUrl,
    model: form.model,
    models: form.otherModels
      .split(',')
      .map((model) => model.trim())
      .filter(Boolean),
    auth:
      form.authType === 'header'
        ? { type: 'header', headerName: form.headerName }
        : { type: form.authType },
    tasks: [...(form.generate ? ['image_generation'] : []), ...(form.edit ? ['image_edit'] : [])],
    capabilities: {
      maxInputImages: form.edit ? Number(form.maxInputImages) : 0,
      maxOutputCount: Number(form.maxOutputCount),
      imageSizes: form.imageSizes,
      aspectRatios: form.aspectRatios,
      negativePrompt: false,
      transparentBackground: false,
    },
    request: { sizeMode: form.sizeMode, responseFormat: form.responseFormat, extraInput },
    ...cost,
    limits: { concurrency: Number(form.concurrency), timeoutSeconds: Number(form.timeoutSeconds) },
  };
}

function issuesFromError(error: unknown): CustomProviderIssue[] {
  if (error instanceof StudioApiError) {
    const issues = (error.payload as { issues?: CustomProviderIssue[] } | null)?.issues;
    if (issues?.length) return issues;
  }
  return [
    {
      field: '',
      message: error instanceof Error ? error.message : t('settings.customProviders.saveFailed'),
    },
  ];
}

/** Fields the form shows next to their input; other issues list under the form. */
const INLINE_FIELDS = new Set([
  'label',
  'baseUrl',
  'model',
  'models',
  'auth.headerName',
  'tasks',
  'capabilities.maxInputImages',
  'capabilities.maxOutputCount',
  'limits.concurrency',
  'limits.timeoutSeconds',
  'cost.perImage',
  'cost.currency',
  'request.extraInput',
  'workflow',
  ...COMFY_NODE_MAP_FIELDS.map((field) => `nodeMap.${field}`),
  'outputNode',
  'controls',
  ...Array.from({ length: COMFY_MAX_CONTROLS }, (_, index) => `controls.${index}`),
]);

/** The largest workflow file the form reads; a ComfyUI PNG carries the image too. */
const WORKFLOW_FILE_MAX_BYTES = 50 * 1024 * 1024;

const withWarnings = (message: string, warnings: CustomProviderIssue[]) =>
  [message, ...warnings.map((warning) => warning.message)].join(' ');

function downloadProviderFile(file: CustomProviderDescriptor & { workflow?: unknown }) {
  const blob = new Blob([`${JSON.stringify(file, null, 2)}\n`], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${file.id.slice('custom.'.length)}.cozy-provider.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function ChoiceSelect({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: string;
  choices: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select<string>
      modal={false}
      value={value}
      onValueChange={(next: string | null) => onChange(next ?? value)}
      items={choices.map((choice) => ({ value: choice.value, label: choice.label }))}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {choices.map((choice) => (
          <SelectItem key={choice.value} value={choice.value}>
            {choice.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function formatDate(value: string) {
  return Number.isNaN(new Date(value).getTime()) ? value : formatLocalDate(value);
}

/**
 * Settings → Providers → Custom providers (ADR 0017, level 2): add, edit, test, export, import
 * and remove the providers the user describes. Keys use the same field as built-in providers.
 */
export function CustomProvidersSection({
  capabilities,
  secretStatus,
  onApiKeyChanged,
  onRefreshProviders,
}: {
  capabilities: Capability[];
  secretStatus: ProviderSecretStatus[];
  onApiKeyChanged: (next: ProviderSecretStatusResponse) => void;
  onRefreshProviders?: () => Promise<void> | void;
}) {
  const { t } = useT();
  const [records, setRecords] = useState<CustomProviderView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // 'new' or a provider id
  const [imported, setImported] = useState<{
    descriptor: CustomProviderDescriptor;
    warnings: CustomProviderIssue[];
    exists: boolean;
    workflow?: unknown;
  } | null>(null);
  const [importIssues, setImportIssues] = useState<CustomProviderIssue[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    try {
      const response = await listCustomProviders();
      setRecords(response.providers);
      setLoadError(null);
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : t('settings.customProviders.loadFailed'),
      );
    }
  }, [t]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const afterChange = async (message: string) => {
    setStatus(message);
    await reload();
    await onRefreshProviders?.();
  };

  const readImport = async (file: File) => {
    setImported(null);
    setImportIssues([]);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setImportIssues([{ field: '', message: t('settings.customProviders.notProviderFile') }]);
      return;
    }
    try {
      const result = await validateCustomProvider(parsed);
      const workflow =
        parsed && typeof parsed === 'object'
          ? (parsed as { workflow?: unknown }).workflow
          : undefined;
      if (result.ok) setImported({ ...result, workflow });
      else setImportIssues(result.issues);
    } catch (error) {
      setImportIssues(issuesFromError(error));
    }
  };

  const capabilityById = new Map(capabilities.map((entry) => [entry.providerId, entry]));

  return (
    <div className="settings-provider-subsection settings-custom-providers">
      <div className="settings-custom-providers-header">
        <h4>{t('settings.customProviders.title')}</h4>
        <SettingsInfo
          label={t('settings.customProviders.title')}
          text={t('settings.customProviders.info')}
        />
        <div className="settings-custom-providers-actions">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => {
              setEditing('new');
              setImported(null);
            }}
          >
            <IconPlus className="size-3" aria-hidden="true" />
            {t('settings.customProviders.add')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => fileInput.current?.click()}
          >
            <IconUpload className="size-3" aria-hidden="true" />
            {t('settings.customProviders.import')}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label={t('settings.customProviders.importFile')}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void readImport(file);
            }}
          />
        </div>
      </div>

      {importIssues.length > 0 ? <IssueList issues={importIssues} /> : null}
      {imported ? (
        <ImportPreview
          preview={imported}
          onCancel={() => setImported(null)}
          onAdd={async () => {
            try {
              const result = await createCustomProvider(
                imported.workflow === undefined
                  ? imported.descriptor
                  : { ...imported.descriptor, workflow: imported.workflow },
              );
              setImported(null);
              await afterChange(
                t('settings.customProviders.addedAddKey', {
                  label: result.provider.descriptor.label,
                }),
              );
            } catch (error) {
              setImportIssues(issuesFromError(error));
            }
          }}
        />
      ) : null}

      {editing === 'new' ? (
        <CustomProviderForm
          initial={EMPTY_FORM}
          submitLabel={t('settings.customProviders.add')}
          onCancel={() => setEditing(null)}
          onSubmit={async (payload) => {
            const result = await createCustomProvider(payload);
            setEditing(null);
            await afterChange(
              withWarnings(
                t('settings.customProviders.added', { label: result.provider.descriptor.label }),
                result.warnings,
              ),
            );
          }}
        />
      ) : null}

      {loadError ? (
        <p role="alert" className="settings-field-error">
          {loadError}
        </p>
      ) : records && records.length === 0 && editing !== 'new' ? (
        <p className="settings-note">{t('settings.customProviders.empty')}</p>
      ) : null}

      {records && records.length > 0 ? (
        <ul>
          {records.map((record) => (
            <CustomProviderRow
              key={record.descriptor.id}
              record={record}
              capability={capabilityById.get(record.descriptor.id)}
              apiKey={secretStatus.find((secret) => secret.providerId === record.descriptor.id)}
              onApiKeyChanged={onApiKeyChanged}
              editing={editing === record.descriptor.id}
              onEdit={(open) => setEditing(open ? record.descriptor.id : null)}
              onSaved={(label, warnings) =>
                afterChange(withWarnings(t('settings.customProviders.saved', { label }), warnings))
              }
              onRemoved={(label) => afterChange(t('settings.customProviders.removed', { label }))}
            />
          ))}
        </ul>
      ) : null}

      <p role="status" aria-live="polite" className={status ? 'settings-google-status' : 'sr-only'}>
        {status ?? ''}
      </p>
    </div>
  );
}

function IssueList({ issues }: { issues: CustomProviderIssue[] }) {
  return (
    <ul role="alert" className="settings-custom-provider-issues">
      {issues.map((issue, index) => (
        <li key={`${issue.field}-${index}`} className="settings-field-error">
          {issue.message}
        </li>
      ))}
    </ul>
  );
}

function ImportPreview({
  preview,
  onAdd,
  onCancel,
}: {
  preview: {
    descriptor: CustomProviderDescriptor;
    warnings: CustomProviderIssue[];
    exists: boolean;
  };
  onAdd: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useT();
  const { descriptor } = preview;
  const [busy, setBusy] = useState(false);
  return (
    <section
      className="settings-custom-provider-card"
      aria-label={t('settings.customProviders.import.title')}
    >
      <p>
        <strong>{descriptor.label}</strong> · {t(KIND_LABELS[descriptor.kind])}
      </p>
      <dl className="settings-custom-provider-facts">
        <dt>{t('settings.customProviders.import.server')}</dt>
        <dd>{customProviderHost(descriptor) ?? descriptor.baseUrl}</dd>
        {descriptor.kind === 'comfy-workflow' ? (
          <>
            <dt>{t('settings.customProviders.import.sets')}</dt>
            <dd>
              {Object.keys(descriptor.nodeMap)
                .map((field) => t(NODE_MAP_LABELS[field as ComfyNodeMapField]))
                .join(', ')}
            </dd>
          </>
        ) : (
          <>
            <dt>{t('settings.customProviders.import.models')}</dt>
            <dd>{descriptor.models.join(', ')}</dd>
          </>
        )}
        <dt>{t('settings.customProviders.import.key')}</dt>
        <dd>
          {descriptor.auth.type === 'none'
            ? t('settings.customProviders.import.keyNone')
            : descriptor.auth.type === 'bearer'
              ? t('settings.customProviders.import.keyBearer')
              : t('settings.customProviders.import.keyHeader', {
                  header: descriptor.auth.headerName,
                })}
        </dd>
        {descriptor.kind === 'openai-images' &&
        Object.keys(descriptor.request.extraInput).length > 0 ? (
          <>
            <dt>{t('settings.customProviders.import.extraInput')}</dt>
            <dd>{Object.keys(descriptor.request.extraInput).join(', ')}</dd>
          </>
        ) : null}
        {descriptor.cost ? (
          <>
            <dt>{t('settings.customProviders.import.price')}</dt>
            <dd>
              {t('settings.customProviders.import.priceValue', {
                price: descriptor.cost.perImage,
                currency: descriptor.cost.currency,
              })}
            </dd>
          </>
        ) : null}
      </dl>
      {preview.warnings.map((warning) => (
        <p key={warning.field} className="settings-provider-attention">
          {warning.message}
        </p>
      ))}
      {preview.exists ? (
        <p className="settings-field-error">{t('settings.customProviders.import.exists')}</p>
      ) : null}
      <div className="settings-google-actions">
        <Button
          type="button"
          size="xs"
          disabled={busy || preview.exists}
          onClick={() => {
            setBusy(true);
            void onAdd().finally(() => setBusy(false));
          }}
        >
          {busy ? t('settings.customProviders.adding') : t('settings.customProviders.add')}
        </Button>
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          {t('settings.customProviders.cancel')}
        </Button>
      </div>
    </section>
  );
}

function CustomProviderRow({
  record,
  capability,
  apiKey,
  onApiKeyChanged,
  editing,
  onEdit,
  onSaved,
  onRemoved,
}: {
  record: CustomProviderView;
  capability: Capability | undefined;
  apiKey: ProviderSecretStatus | undefined;
  onApiKeyChanged: (next: ProviderSecretStatusResponse) => void;
  editing: boolean;
  onEdit: (open: boolean) => void;
  onSaved: (label: string, warnings: CustomProviderIssue[]) => Promise<void>;
  onRemoved: (label: string) => Promise<void>;
}) {
  const { t } = useT();
  const { descriptor } = record;
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const canExecute = capability?.canExecute ?? false;
  // Opens on a provider that still needs setup, and stays as the user leaves it.
  const [open, setOpen] = useState(!canExecute);
  return (
    <li
      className="settings-provider-row"
      data-provider={descriptor.id}
      data-unavailable={canExecute ? undefined : ''}
    >
      <div className="settings-provider-row-line">
        <ProviderBrandMark providerId={descriptor.id} size="sm" />
        <span className="settings-provider-option-name">
          {descriptor.label}
          <ProviderUntestedBadge providerId={descriptor.id} status={capability?.status} />
        </span>
        <span className="settings-provider-option-meta">
          {customProviderHost(descriptor)} ·{' '}
          {descriptor.kind === 'comfy-workflow'
            ? t('settings.customProviders.kind.comfyWorkflow')
            : descriptor.model}
        </span>
        {canExecute ? (
          <Badge
            className={providerReadyPillClass({
              canExecute,
              status: capability?.status ?? 'active',
            })}
          >
            {providerReadyLabel({ canExecute, status: capability?.status ?? 'active' })}
          </Badge>
        ) : null}
      </div>
      <details
        className="settings-provider-row-details"
        open={open || editing}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary>{t('settings.customProviders.row.settings')}</summary>
        {apiKey ? <ProviderApiKeyControls status={apiKey} onChanged={onApiKeyChanged} /> : null}
        <p className="settings-account-note">
          {record.lastSuccessAt
            ? t('settings.customProviders.row.lastRun', { date: formatDate(record.lastSuccessAt) })
            : t('settings.customProviders.row.notRun')}
          {descriptor.cost
            ? ` ${t('settings.customProviders.row.estimate', {
                price: descriptor.cost.perImage,
                currency: descriptor.cost.currency,
              })}`
            : ''}
        </p>
        <div className="settings-google-actions">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={testing}
            onClick={() => {
              setTesting(true);
              testCustomProvider(descriptor.id)
                .then((result) => setTest(result))
                .catch((error: unknown) =>
                  setTest({
                    ok: false,
                    message:
                      error instanceof Error
                        ? error.message
                        : t('settings.customProviders.row.testFailed'),
                  }),
                )
                .finally(() => setTesting(false));
            }}
          >
            {testing
              ? t('settings.customProviders.row.testing')
              : t('settings.customProviders.row.test')}
          </Button>
          <Button type="button" variant="secondary" size="xs" onClick={() => onEdit(!editing)}>
            {editing
              ? t('settings.customProviders.row.closeEditor')
              : t('settings.customProviders.row.edit')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => {
              exportCustomProvider(descriptor.id)
                .then(downloadProviderFile)
                .catch((error: unknown) =>
                  setTest({
                    ok: false,
                    message:
                      error instanceof Error
                        ? error.message
                        : t('settings.customProviders.row.exportFailed'),
                  }),
                );
            }}
          >
            <IconDownload className="size-3" aria-hidden="true" />
            {t('settings.customProviders.row.export')}
          </Button>
          {confirmRemove ? (
            <>
              <Button
                type="button"
                variant="destructive"
                size="xs"
                onClick={() => {
                  removeCustomProvider(descriptor.id)
                    .then(() => onRemoved(descriptor.label))
                    .catch((error: unknown) =>
                      setRemoveError(
                        error instanceof Error
                          ? error.message
                          : t('settings.customProviders.row.removeFailed'),
                      ),
                    );
                }}
              >
                {t('settings.customProviders.row.removeWithKey')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setConfirmRemove(false)}
              >
                {t('settings.customProviders.row.keep')}
              </Button>
            </>
          ) : (
            <Button type="button" variant="ghost" size="xs" onClick={() => setConfirmRemove(true)}>
              {t('settings.customProviders.row.remove')}
            </Button>
          )}
        </div>
        {test ? (
          <p
            role="status"
            className={test.ok ? 'settings-google-status' : 'settings-provider-attention'}
          >
            {test.message}{' '}
            {descriptor.kind === 'comfy-workflow'
              ? t('settings.customProviders.row.testNoteComfy')
              : t('settings.customProviders.row.testNote')}
          </p>
        ) : null}
        {removeError ? (
          <p role="alert" className="settings-field-error">
            {removeError}
          </p>
        ) : null}
        {editing ? (
          <CustomProviderForm
            initial={formFromDescriptor(descriptor)}
            providerId={descriptor.id}
            submitLabel={t('settings.customProviders.save')}
            onCancel={() => onEdit(false)}
            onSubmit={async (payload) => {
              const result = await updateCustomProvider(descriptor.id, payload);
              onEdit(false);
              await onSaved(result.provider.descriptor.label, result.warnings);
            }}
          />
        ) : null}
      </details>
    </li>
  );
}

function CustomProviderForm({
  initial,
  providerId,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: FormState;
  /** Set when editing: the saved workflow of a ComfyUI provider loads from Studio. */
  providerId?: string;
  submitLabel: string;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useT();
  const id = useId();
  const [form, setForm] = useState<FormState>(initial);
  const [issues, setIssues] = useState<CustomProviderIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const workflowInput = useRef<HTMLInputElement>(null);
  const comfy = form.kind === 'comfy-workflow';
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const toggle = <K extends 'imageSizes' | 'aspectRatios'>(key: K, value: FormState[K][number]) =>
    setForm((current) => {
      const list = current[key] as string[];
      return {
        ...current,
        [key]: list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value],
      };
    });
  const issueFor = (field: string) => issues.find((issue) => issue.field === field)?.message;
  const workflowInputs = useMemo(() => listComfyWorkflowInputs(form.workflow), [form.workflow]);
  const inputLabel = (ref: string) =>
    workflowInputs.find((input) => input.ref === ref)?.label ?? ref;
  const outputChoices = useMemo(() => {
    const nodes = listComfyOutputNodes(form.workflow, form.app);
    const saved =
      form.outputNode && !nodes.some((node) => node.id === form.outputNode)
        ? [{ id: form.outputNode, label: form.outputNode }]
        : [];
    return [
      { value: ANY_OUTPUT, label: t('settings.customProviders.form.outputAny') },
      ...[...nodes, ...saved].map((node) => ({ value: node.id, label: node.label })),
    ];
  }, [form.workflow, form.app, form.outputNode, t]);
  // Inputs that can be shown in Create: not set by the node map, not shown yet, not a key.
  const controlChoices = workflowInputs
    .filter(
      (input) =>
        !Object.values(form.nodeMap).includes(input.ref) &&
        !form.controls.some((control) => control.ref === input.ref) &&
        !isSecretInputName(parseComfyInputRef(input.ref)?.input ?? ''),
    )
    .map((input) => ({ value: input.ref, label: input.label }));
  const sized = !comfy || Boolean(form.nodeMap.width && form.nodeMap.height);

  const needsSavedWorkflow = comfy && providerId !== undefined && form.workflow === undefined;
  useEffect(() => {
    if (!needsSavedWorkflow) return;
    let live = true;
    exportCustomProvider(providerId)
      .then((file) => {
        if (live && file.workflow)
          setForm((current) => ({
            ...current,
            workflow: file.workflow,
            workflowName: t('settings.customProviders.form.savedWorkflow'),
          }));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [needsSavedWorkflow, providerId, t]);

  // An API JSON or a ComfyUI PNG. The browser reads it, so the editor graph never leaves it.
  const loadWorkflow = async (file: File) => {
    const fail = (message: string) => setIssues([{ field: 'workflow', message }]);
    if (file.size > WORKFLOW_FILE_MAX_BYTES)
      return fail(t('settings.customProviders.form.fileTooLarge'));
    const result = await readComfyWorkflowFile(new Uint8Array(await file.arrayBuffer()));
    if (!result.ok)
      return fail(
        t(
          result.reason === 'editor_only'
            ? 'settings.customProviders.form.editorOnly'
            : result.reason === 'png_without_workflow'
              ? 'settings.customProviders.form.pngWithoutWorkflow'
              : 'settings.customProviders.form.notWorkflow',
        ),
      );
    const problem = checkComfyWorkflow(result.workflow);
    if (problem) return fail(problem);
    setIssues([]);
    // A new file gets a new first guess; the user can change each choice below.
    const nodeMap = suggestComfyNodeMap(result.workflow, result.app);
    setForm((current) => ({
      ...current,
      workflow: result.workflow,
      workflowName: file.name,
      nodeMap: { ...nodeMap },
      outputNode: suggestComfyOutputNode(result.workflow, result.app) ?? '',
      controls: suggestComfyControls(result.workflow, result.app, nodeMap),
      app: result.app,
      stripped: result.stripped,
    }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const payload = descriptorFromForm(form);
    if ('field' in payload && 'message' in payload) {
      setIssues([payload as CustomProviderIssue]);
      return;
    }
    setBusy(true);
    try {
      setIssues([]);
      await onSubmit(payload);
    } catch (error) {
      setIssues(issuesFromError(error));
    } finally {
      setBusy(false);
    }
  };

  // The info button sits next to the label, not inside it, so it stays out of the field's name.
  const fieldLabel = (label: string, info?: string, htmlFor?: string) => (
    <span className="settings-custom-provider-label">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
      {info ? <SettingsInfo label={label} text={info} /> : null}
    </span>
  );

  const fieldError = (issueField: string) =>
    issueFor(issueField) ? (
      <span className="settings-field-error">{issueFor(issueField)}</span>
    ) : null;

  const text = (
    field: keyof FormState,
    label: string,
    issueField: string,
    options: { placeholder?: string; inputMode?: 'decimal' | 'numeric'; info?: string } = {},
  ) => (
    <div className="settings-custom-provider-field">
      {fieldLabel(label, options.info, `${id}-${field}`)}
      <Input
        id={`${id}-${field}`}
        value={form[field] as string}
        placeholder={options.placeholder}
        inputMode={options.inputMode}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={Boolean(issueFor(issueField)) || undefined}
        onChange={(event) => set(field, event.target.value as never)}
      />
      {fieldError(issueField)}
    </div>
  );

  return (
    <form
      className="settings-custom-provider-form"
      noValidate
      onSubmit={(event) => void handleSubmit(event)}
    >
      {providerId === undefined ? (
        <div className="settings-custom-provider-field">
          {fieldLabel(
            t('settings.customProviders.form.kind'),
            t('settings.customProviders.form.kindInfo'),
          )}
          <ChoiceSelect
            label={t('settings.customProviders.form.kind')}
            value={form.kind}
            choices={translatedChoices(KIND_CHOICES)}
            onChange={(value) => {
              const kind = value as CustomProviderKind;
              setIssues([]);
              setForm((current) => ({
                ...current,
                kind,
                authType: kind === 'comfy-workflow' ? 'none' : 'bearer',
              }));
            }}
          />
        </div>
      ) : null}
      {text('label', t('settings.customProviders.form.name'), 'label', {
        placeholder: comfy
          ? t('settings.customProviders.form.namePlaceholderComfy')
          : t('settings.customProviders.form.namePlaceholder'),
      })}
      {text('baseUrl', t('settings.customProviders.form.server'), 'baseUrl', {
        placeholder: comfy ? 'http://127.0.0.1:8188' : 'http://127.0.0.1:8080/v1',
        info: comfy ? t('settings.customProviders.form.serverInfoComfy') : undefined,
      })}
      {comfy ? (
        <>
          <div className="settings-custom-provider-field">
            {fieldLabel(
              t('settings.customProviders.form.workflow'),
              t('settings.customProviders.form.workflowInfo'),
            )}
            <div className="settings-custom-provider-file">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => workflowInput.current?.click()}
              >
                <IconUpload className="size-3" aria-hidden="true" />
                {form.workflow === undefined
                  ? t('settings.customProviders.form.chooseWorkflow')
                  : t('settings.customProviders.form.replaceWorkflow')}
              </Button>
              <span className="settings-custom-provider-file-name">
                {form.workflow !== undefined
                  ? t('settings.customProviders.form.workflowFile', {
                      name: form.workflowName,
                      count: workflowInputs.length,
                    })
                  : needsSavedWorkflow
                    ? t('settings.customProviders.form.workflowLoading')
                    : t('settings.customProviders.form.workflowFormat')}
              </span>
              <input
                ref={workflowInput}
                type="file"
                accept=".json,.png,application/json,image/png"
                hidden
                aria-label={t('settings.customProviders.form.chooseWorkflowFile')}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void loadWorkflow(file);
                }}
              />
            </div>
            {fieldError('workflow')}
            {form.stripped > 0 || form.app ? (
              <span className="settings-custom-provider-file-name">
                {[
                  form.app ? t('settings.customProviders.form.appFound') : '',
                  form.stripped > 0
                    ? t('settings.customProviders.form.stripped', { count: form.stripped })
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              </span>
            ) : null}
          </div>
          {form.workflow !== undefined ? (
            <fieldset className="settings-custom-provider-map">
              <legend>
                {fieldLabel(
                  t('settings.customProviders.form.inputs'),
                  t('settings.customProviders.form.inputsInfo'),
                )}
              </legend>
              {COMFY_NODE_MAP_FIELDS.map((field) => {
                const type = NUMBER_INPUTS.has(field) ? 'number' : 'text';
                const choices = [
                  ...(field === 'prompt'
                    ? []
                    : [{ value: NOT_USED, label: t('settings.customProviders.form.notUsed') }]),
                  ...workflowInputs
                    .filter((input) => input.type === type)
                    .map((input) => ({ value: input.ref, label: input.label })),
                ];
                return (
                  <div key={field} className="settings-custom-provider-map-row">
                    <span>{t(NODE_MAP_LABELS[field])}</span>
                    <ChoiceSelect
                      label={t(NODE_MAP_LABELS[field])}
                      value={form.nodeMap[field] ?? NOT_USED}
                      choices={choices}
                      onChange={(value) =>
                        setForm((current) => {
                          const nodeMap = { ...current.nodeMap };
                          if (value === NOT_USED) delete nodeMap[field];
                          else nodeMap[field] = value;
                          return { ...current, nodeMap };
                        })
                      }
                    />
                    {fieldError(`nodeMap.${field}`)}
                  </div>
                );
              })}
              <div className="settings-custom-provider-map-row">
                <span>{t('settings.customProviders.form.output')}</span>
                <ChoiceSelect
                  label={t('settings.customProviders.form.output')}
                  value={form.outputNode || ANY_OUTPUT}
                  choices={outputChoices}
                  onChange={(value) => set('outputNode', value === ANY_OUTPUT ? '' : value)}
                />
                {fieldError('outputNode')}
              </div>
            </fieldset>
          ) : null}
          {form.workflow !== undefined ? (
            <fieldset className="settings-custom-provider-map">
              <legend>
                {fieldLabel(
                  t('settings.customProviders.form.controls'),
                  t('settings.customProviders.form.controlsInfo'),
                )}
              </legend>
              {form.controls.map((control, index) => (
                <div key={control.key} className="settings-custom-provider-map-row">
                  <span>{inputLabel(control.ref)}</span>
                  <span className="settings-custom-provider-control">
                    <Input
                      value={control.label}
                      maxLength={40}
                      aria-label={t('settings.customProviders.form.controlLabel', {
                        input: inputLabel(control.ref),
                      })}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          controls: current.controls.map((entry) =>
                            entry.key === control.key
                              ? { ...entry, label: event.target.value }
                              : entry,
                          ),
                        }))
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t('settings.customProviders.form.removeControl', {
                        label: control.label,
                      })}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          controls: current.controls.filter((entry) => entry.key !== control.key),
                        }))
                      }
                    >
                      <IconX className="size-3" aria-hidden="true" />
                    </Button>
                  </span>
                  {fieldError(`controls.${index}`)}
                </div>
              ))}
              {form.controls.length < COMFY_MAX_CONTROLS && controlChoices.length > 0 ? (
                <div className="settings-custom-provider-map-row">
                  <span />
                  <ChoiceSelect
                    label={t('settings.customProviders.form.addControl')}
                    value={NOT_USED}
                    choices={[
                      { value: NOT_USED, label: t('settings.customProviders.form.addControl') },
                      ...controlChoices,
                    ]}
                    onChange={(ref) =>
                      setForm((current) => {
                        const control = comfyControlFromRef(
                          current.workflow,
                          ref,
                          new Set(current.controls.map((entry) => entry.key)),
                        );
                        return control
                          ? { ...current, controls: [...current.controls, control] }
                          : current;
                      })
                    }
                  />
                </div>
              ) : null}
              {fieldError('controls')}
            </fieldset>
          ) : null}
        </>
      ) : (
        <>
          {text('model', t('settings.customProviders.form.model'), 'model', {
            placeholder: 'model-name',
          })}
          {text('otherModels', t('settings.customProviders.form.otherModels'), 'models')}
        </>
      )}
      <div className="settings-custom-provider-field">
        {fieldLabel(
          t('settings.customProviders.form.key'),
          comfy ? t('settings.customProviders.form.keyInfoComfy') : undefined,
        )}
        <ChoiceSelect
          label={t('settings.customProviders.form.keySent')}
          value={form.authType}
          choices={translatedChoices(
            comfy ? AUTH_CHOICES.filter((choice) => choice.value !== 'header') : AUTH_CHOICES,
          )}
          onChange={(value) => set('authType', value as FormState['authType'])}
        />
      </div>
      {!comfy && form.authType === 'header'
        ? text('headerName', t('settings.customProviders.form.headerName'), 'auth.headerName', {
            placeholder: 'X-API-Key',
          })
        : null}
      {comfy ? null : (
        <fieldset className="settings-custom-provider-checks">
          <legend>{t('settings.customProviders.form.tasks')}</legend>
          <label>
            <Checkbox checked={form.generate} onCheckedChange={(on) => set('generate', on)} />
            {t('settings.customProviders.form.generate')}
          </label>
          <label>
            <Checkbox checked={form.edit} onCheckedChange={(on) => set('edit', on)} />
            {t('settings.customProviders.form.edit')}
          </label>
          {fieldError('tasks')}
        </fieldset>
      )}
      <details className="settings-custom-provider-advanced">
        <summary>
          {sized
            ? t('settings.customProviders.form.advancedSized')
            : t('settings.customProviders.form.advanced')}
        </summary>
        {sized ? (
          <>
            <fieldset className="settings-custom-provider-checks">
              <legend>{t('settings.customProviders.form.sizes')}</legend>
              {CUSTOM_PROVIDER_IMAGE_SIZES.map((size) => (
                <label key={size}>
                  <Checkbox
                    checked={form.imageSizes.includes(size)}
                    onCheckedChange={() => toggle('imageSizes', size)}
                  />
                  {size}
                </label>
              ))}
            </fieldset>
            <fieldset className="settings-custom-provider-checks">
              <legend>{t('settings.customProviders.form.aspectRatios')}</legend>
              {CUSTOM_PROVIDER_ASPECT_RATIOS.map((ratio) => (
                <label key={ratio}>
                  <Checkbox
                    checked={form.aspectRatios.includes(ratio)}
                    onCheckedChange={() => toggle('aspectRatios', ratio)}
                  />
                  {ratio}
                </label>
              ))}
            </fieldset>
          </>
        ) : null}
        {comfy ? null : (
          <>
            <label className="settings-custom-provider-checks">
              <Checkbox
                checked={form.sizeMode === 'pixels'}
                onCheckedChange={(on) => set('sizeMode', on ? 'pixels' : 'none')}
              />
              {t('settings.customProviders.form.pixelSize')}
            </label>
            <label className="settings-custom-provider-checks">
              <Checkbox
                checked={form.responseFormat === 'url'}
                onCheckedChange={(on) => set('responseFormat', on ? 'url' : 'b64_json')}
              />
              {t('settings.customProviders.form.urlResponse')}
            </label>
          </>
        )}
        {!comfy && form.edit
          ? text(
              'maxInputImages',
              t('settings.customProviders.form.maxInputImages'),
              'capabilities.maxInputImages',
              {
                inputMode: 'numeric',
              },
            )
          : null}
        {text(
          'maxOutputCount',
          t('settings.customProviders.form.maxOutputCount'),
          'capabilities.maxOutputCount',
          {
            inputMode: 'numeric',
          },
        )}
        {text('concurrency', t('settings.customProviders.form.concurrency'), 'limits.concurrency', {
          inputMode: 'numeric',
        })}
        {comfy
          ? null
          : text(
              'timeoutSeconds',
              t('settings.customProviders.form.timeout'),
              'limits.timeoutSeconds',
              {
                inputMode: 'numeric',
              },
            )}
        {text('costPerImage', t('settings.customProviders.form.price'), 'cost.perImage', {
          inputMode: 'decimal',
        })}
        {form.costPerImage.trim()
          ? text('currency', t('settings.customProviders.form.currency'), 'cost.currency')
          : null}
        {comfy ? null : (
          <label className="settings-custom-provider-field" htmlFor={`${id}-extra`}>
            <span>{t('settings.customProviders.form.extraInput')}</span>
            <Textarea
              id={`${id}-extra`}
              value={form.extraInput}
              rows={3}
              spellCheck={false}
              placeholder='{ "steps": 4 }'
              onChange={(event) => set('extraInput', event.target.value)}
            />
            {fieldError('request.extraInput')}
          </label>
        )}
      </details>
      {issues.some((issue) => !INLINE_FIELDS.has(issue.field)) ? (
        <IssueList issues={issues.filter((issue) => !INLINE_FIELDS.has(issue.field))} />
      ) : null}
      <div className="settings-google-actions">
        <Button type="submit" size="xs" disabled={busy}>
          {busy ? t('settings.customProviders.saving') : submitLabel}
        </Button>
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          {t('settings.customProviders.cancel')}
        </Button>
      </div>
    </form>
  );
}
