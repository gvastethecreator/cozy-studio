import { IconDownload, IconPlus, IconUpload } from '@tabler/icons-react';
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
  COMFY_NODE_MAP_FIELDS,
  CUSTOM_PROVIDER_ASPECT_RATIOS,
  CUSTOM_PROVIDER_IMAGE_SIZES,
  checkComfyWorkflow,
  customProviderHost,
  listComfyWorkflowInputs,
  suggestComfyNodeMap,
  type ComfyNodeMapField,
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
import { ProviderApiKeyControls } from './ProviderApiKeyControls';
import { SettingsInfo } from './SettingsLayout';

type Capability = GenerationProviderCapabilitiesResponse['providers'][number];

interface FormState {
  kind: CustomProviderKind;
  /** The API-format workflow of a ComfyUI provider; undefined until it is chosen or loaded. */
  workflow: unknown;
  workflowName: string;
  nodeMap: Partial<Record<ComfyNodeMapField, string>>;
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
  { value: 'bearer', label: 'Bearer key' },
  { value: 'header', label: 'Key in a named header' },
  { value: 'none', label: 'No key' },
] as const;

const KIND_CHOICES = [
  { value: 'openai-images', label: 'OpenAI Images API' },
  { value: 'comfy-workflow', label: 'ComfyUI workflow' },
] as const;

const KIND_LABELS: Record<CustomProviderKind, string> = {
  'openai-images': 'OpenAI-compatible images',
  'comfy-workflow': 'ComfyUI workflow',
};

const NODE_MAP_LABELS: Record<ComfyNodeMapField, string> = {
  prompt: 'Prompt',
  negativePrompt: 'Negative prompt',
  seed: 'Seed',
  width: 'Width',
  height: 'Height',
  batchSize: 'Batch size',
  inputImage: 'Input image',
};

const NUMBER_INPUTS = new Set<ComfyNodeMapField>(['seed', 'width', 'height', 'batchSize']);
const NOT_USED = '__not_used__';

function formFromDescriptor(descriptor: CustomProviderDescriptor): FormState {
  const request = descriptor.kind === 'openai-images' ? descriptor.request : null;
  return {
    kind: descriptor.kind,
    workflow: undefined,
    workflowName: '',
    nodeMap: descriptor.kind === 'comfy-workflow' ? { ...descriptor.nodeMap } : {},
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
      return { field: 'request.extraInput', message: 'Extra input must be a JSON object.' };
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
    { field: '', message: error instanceof Error ? error.message : 'Studio could not save it.' },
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
]);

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
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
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
      setLoadError(error instanceof Error ? error.message : 'Studio could not list them.');
    }
  }, []);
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
      setImportIssues([{ field: '', message: 'This file is not a provider file.' }]);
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
        <h4>Custom providers</h4>
        <SettingsInfo
          label="Custom providers"
          text="A server that speaks the OpenAI Images API, or a ComfyUI workflow, on this computer or online. Studio stores the description; the key stays in the private key store."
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
            Add provider
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => fileInput.current?.click()}
          >
            <IconUpload className="size-3" aria-hidden="true" />
            Import
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="Import a provider file"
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
              await afterChange(`${result.provider.descriptor.label} added. Add its key below.`);
            } catch (error) {
              setImportIssues(issuesFromError(error));
            }
          }}
        />
      ) : null}

      {editing === 'new' ? (
        <CustomProviderForm
          initial={EMPTY_FORM}
          submitLabel="Add provider"
          onCancel={() => setEditing(null)}
          onSubmit={async (payload) => {
            const result = await createCustomProvider(payload);
            setEditing(null);
            await afterChange(
              withWarnings(`${result.provider.descriptor.label} added.`, result.warnings),
            );
          }}
        />
      ) : null}

      {loadError ? (
        <p role="alert" className="settings-field-error">
          {loadError}
        </p>
      ) : records && records.length === 0 && editing !== 'new' ? (
        <p className="settings-note">
          No custom providers yet. Add a ComfyUI workflow, a local image server or any
          OpenAI-compatible API.
        </p>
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
              onSaved={(label, warnings) => afterChange(withWarnings(`${label} saved.`, warnings))}
              onRemoved={(label) => afterChange(`${label} removed.`)}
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
  const { descriptor } = preview;
  const [busy, setBusy] = useState(false);
  return (
    <section className="settings-custom-provider-card" aria-label="Provider file to import">
      <p>
        <strong>{descriptor.label}</strong> · {KIND_LABELS[descriptor.kind]}
      </p>
      <dl className="settings-custom-provider-facts">
        <dt>Server</dt>
        <dd>{customProviderHost(descriptor) ?? descriptor.baseUrl}</dd>
        {descriptor.kind === 'comfy-workflow' ? (
          <>
            <dt>Sets</dt>
            <dd>
              {Object.keys(descriptor.nodeMap)
                .map((field) => NODE_MAP_LABELS[field as ComfyNodeMapField])
                .join(', ')}
            </dd>
          </>
        ) : (
          <>
            <dt>Models</dt>
            <dd>{descriptor.models.join(', ')}</dd>
          </>
        )}
        <dt>Key</dt>
        <dd>
          {descriptor.auth.type === 'none'
            ? 'None'
            : descriptor.auth.type === 'bearer'
              ? 'Bearer key, added after import'
              : `${descriptor.auth.headerName} header, added after import`}
        </dd>
        {descriptor.kind === 'openai-images' &&
        Object.keys(descriptor.request.extraInput).length > 0 ? (
          <>
            <dt>Extra input</dt>
            <dd>{Object.keys(descriptor.request.extraInput).join(', ')}</dd>
          </>
        ) : null}
        {descriptor.cost ? (
          <>
            <dt>Price</dt>
            <dd>
              {descriptor.cost.perImage} {descriptor.cost.currency} per image (their estimate)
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
        <p className="settings-field-error">
          A provider with this id already exists. Remove it first to import this file.
        </p>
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
          {busy ? 'Adding…' : 'Add provider'}
        </Button>
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          Cancel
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
          {descriptor.kind === 'comfy-workflow' ? 'ComfyUI workflow' : descriptor.model}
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
        <summary>Settings</summary>
        {apiKey ? <ProviderApiKeyControls status={apiKey} onChanged={onApiKeyChanged} /> : null}
        <p className="settings-account-note">
          {record.lastSuccessAt
            ? `Last good run: ${formatDate(record.lastSuccessAt)}.`
            : 'Not run yet. It shows Untested until one job finishes.'}
          {descriptor.cost
            ? ` Your estimate: ${descriptor.cost.perImage} ${descriptor.cost.currency} per image.`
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
                    message: error instanceof Error ? error.message : 'The test failed.',
                  }),
                )
                .finally(() => setTesting(false));
            }}
          >
            {testing ? 'Testing…' : 'Test connection'}
          </Button>
          <Button type="button" variant="secondary" size="xs" onClick={() => onEdit(!editing)}>
            {editing ? 'Close editor' : 'Edit'}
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
                    message: error instanceof Error ? error.message : 'Studio could not export it.',
                  }),
                );
            }}
          >
            <IconDownload className="size-3" aria-hidden="true" />
            Export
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
                        error instanceof Error ? error.message : 'Studio could not remove it.',
                      ),
                    );
                }}
              >
                Remove provider and key
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setConfirmRemove(false)}
              >
                Keep
              </Button>
            </>
          ) : (
            <Button type="button" variant="ghost" size="xs" onClick={() => setConfirmRemove(true)}>
              Remove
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
              ? 'Test connection asks ComfyUI about each node and never generates.'
              : 'Test connection reads the model list and never generates.'}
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
            submitLabel="Save"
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
            workflowName: 'Saved workflow',
          }));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [needsSavedWorkflow, providerId]);

  const loadWorkflow = async (file: File) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setIssues([{ field: 'workflow', message: 'This file is not a workflow.' }]);
      return;
    }
    const problem = checkComfyWorkflow(parsed);
    if (problem) {
      setIssues([{ field: 'workflow', message: problem }]);
      return;
    }
    setIssues([]);
    // A new file gets a new first guess; the user can change each input below.
    setForm((current) => ({
      ...current,
      workflow: parsed,
      workflowName: file.name,
      nodeMap: { ...suggestComfyNodeMap(parsed) },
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
            'Kind',
            'OpenAI Images API: a server with /images/generations. ComfyUI workflow: one workflow on a ComfyUI server; Studio fills in the prompt and other inputs you choose.',
          )}
          <ChoiceSelect
            label="Kind"
            value={form.kind}
            choices={KIND_CHOICES}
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
      {text('label', 'Name', 'label', {
        placeholder: comfy ? 'ComfyUI portraits' : 'Local image server',
      })}
      {text('baseUrl', 'Server address', 'baseUrl', {
        placeholder: comfy ? 'http://127.0.0.1:8188' : 'http://127.0.0.1:8080/v1',
        info: comfy
          ? 'The address ComfyUI prints when it starts. http works only on this computer or your local network.'
          : undefined,
      })}
      {comfy ? (
        <>
          <div className="settings-custom-provider-field">
            {fieldLabel(
              'Workflow',
              'In ComfyUI, open the workflow and use Export (API). Studio keeps a copy and never shows it to agents.',
            )}
            <div className="settings-custom-provider-file">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => workflowInput.current?.click()}
              >
                <IconUpload className="size-3" aria-hidden="true" />
                {form.workflow === undefined ? 'Choose workflow' : 'Replace'}
              </Button>
              <span className="settings-custom-provider-file-name">
                {form.workflow !== undefined
                  ? `${form.workflowName} · ${workflowInputs.length} inputs`
                  : needsSavedWorkflow
                    ? 'Loading the saved workflow…'
                    : 'API format (.json)'}
              </span>
              <input
                ref={workflowInput}
                type="file"
                accept=".json,application/json"
                hidden
                aria-label="Choose a ComfyUI workflow"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void loadWorkflow(file);
                }}
              />
            </div>
            {fieldError('workflow')}
          </div>
          {form.workflow !== undefined ? (
            <fieldset className="settings-custom-provider-map">
              <legend>
                {fieldLabel(
                  'Inputs Studio sets',
                  'Before each run Studio writes your prompt, a new seed, the size from the composer, a batch of 1 and the input image into these inputs. The rest of the workflow stays as you saved it.',
                )}
              </legend>
              {COMFY_NODE_MAP_FIELDS.map((field) => {
                const type = NUMBER_INPUTS.has(field) ? 'number' : 'text';
                const choices = [
                  ...(field === 'prompt' ? [] : [{ value: NOT_USED, label: 'Not used' }]),
                  ...workflowInputs
                    .filter((input) => input.type === type)
                    .map((input) => ({ value: input.ref, label: input.label })),
                ];
                return (
                  <div key={field} className="settings-custom-provider-map-row">
                    <span>{NODE_MAP_LABELS[field]}</span>
                    <ChoiceSelect
                      label={NODE_MAP_LABELS[field]}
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
            </fieldset>
          ) : null}
        </>
      ) : (
        <>
          {text('model', 'Model', 'model', { placeholder: 'model-name' })}
          {text('otherModels', 'Other models (comma-separated)', 'models')}
        </>
      )}
      <div className="settings-custom-provider-field">
        {fieldLabel(
          'Key',
          comfy
            ? 'A ComfyUI on this computer needs no key. Choose Bearer key for a server behind a login.'
            : undefined,
        )}
        <ChoiceSelect
          label="How the key is sent"
          value={form.authType}
          choices={
            comfy ? AUTH_CHOICES.filter((choice) => choice.value !== 'header') : AUTH_CHOICES
          }
          onChange={(value) => set('authType', value as FormState['authType'])}
        />
      </div>
      {!comfy && form.authType === 'header'
        ? text('headerName', 'Header name', 'auth.headerName', { placeholder: 'X-API-Key' })
        : null}
      {comfy ? null : (
        <fieldset className="settings-custom-provider-checks">
          <legend>Tasks</legend>
          <label>
            <Checkbox checked={form.generate} onCheckedChange={(on) => set('generate', on)} />
            Generate images
          </label>
          <label>
            <Checkbox checked={form.edit} onCheckedChange={(on) => set('edit', on)} />
            Edit input images
          </label>
          {fieldError('tasks')}
        </fieldset>
      )}
      <details className="settings-custom-provider-advanced">
        <summary>{sized ? 'Sizes, limits and price' : 'Limits and price'}</summary>
        {sized ? (
          <>
            <fieldset className="settings-custom-provider-checks">
              <legend>Sizes</legend>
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
              <legend>Aspect ratios</legend>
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
              Send the size in pixels (such as 1024x576)
            </label>
            <label className="settings-custom-provider-checks">
              <Checkbox
                checked={form.responseFormat === 'url'}
                onCheckedChange={(on) => set('responseFormat', on ? 'url' : 'b64_json')}
              />
              The server answers with image addresses, not image data
            </label>
          </>
        )}
        {!comfy && form.edit
          ? text('maxInputImages', 'Input images per job', 'capabilities.maxInputImages', {
              inputMode: 'numeric',
            })
          : null}
        {text('maxOutputCount', 'Images per run', 'capabilities.maxOutputCount', {
          inputMode: 'numeric',
        })}
        {text('concurrency', 'Jobs at once', 'limits.concurrency', { inputMode: 'numeric' })}
        {comfy
          ? null
          : text('timeoutSeconds', 'Timeout in seconds', 'limits.timeoutSeconds', {
              inputMode: 'numeric',
            })}
        {text('costPerImage', 'Price per image (your estimate, optional)', 'cost.perImage', {
          inputMode: 'decimal',
        })}
        {form.costPerImage.trim() ? text('currency', 'Currency', 'cost.currency') : null}
        {comfy ? null : (
          <label className="settings-custom-provider-field" htmlFor={`${id}-extra`}>
            <span>Extra input (JSON, fixed values sent with each request)</span>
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
          {busy ? 'Saving…' : submitLabel}
        </Button>
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
