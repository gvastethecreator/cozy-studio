import { IconArrowLeft, IconDots, IconPlus, IconUpload, IconX } from '@tabler/icons-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FileUpload } from '@/components/ui/file-upload';
import { Input } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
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
  CUSTOM_PROVIDER_FEATURES,
  CUSTOM_PROVIDER_IMAGE_SIZES,
  checkComfyWorkflow,
  comfyWorkflowProblemText,
  comfyControlFromRef,
  listComfyOutputNodes,
  listComfyWorkflowInputs,
  parseComfyInputRef,
  suggestComfyControls,
  suggestComfyNodeMap,
  suggestComfyOutputNode,
  type ComfyNodeMapField,
  type ComfyWorkflowControl,
  type CustomProviderDescriptor,
  type CustomProviderFeature,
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
import type { ProviderFeature } from '../../packages/shared/src/providers/manifest';
import { providerReadyLabel } from '../../lib/subscriptionAuthUi';
import { providerReadyPillClass } from '../../lib/providerBrand';
import { StudioApiError } from '../../services/studio-api/http';
import {
  exportCustomProvider,
  removeCustomProvider,
  testCustomProvider,
  type CustomProviderView,
} from '../../services/studio-api/providers';
import { ComfyOffLine } from '../ComfyStartButton';
import { ProviderBrandMark, ProviderUntestedBadge } from '../ProviderBrandMark';
import { t, useT, type TranslationKey } from '../../lib/i18n';
import { ProviderApiKeyControls } from './ProviderApiKeyControls';
import { SettingsInfo, useSettingsSubpage } from './SettingsLayout';
import type { ServerText } from '../../packages/shared/src/serverMessages';
import { localizedServerText } from '../../lib/serverText';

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
  /** App Mode's choices in the chosen file, for the badge; not saved. */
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
  /** Workflow features the user declares (ADR 0019 requires). */
  features: ProviderFeature[];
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
  features: [],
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

export const NODE_MAP_LABELS: Record<ComfyNodeMapField, TranslationKey> = {
  prompt: 'settings.customProviders.input.prompt',
  negativePrompt: 'settings.customProviders.input.negativePrompt',
  seed: 'settings.customProviders.input.seed',
  width: 'settings.customProviders.input.width',
  height: 'settings.customProviders.input.height',
  batchSize: 'settings.customProviders.input.batchSize',
  inputImage: 'settings.customProviders.input.inputImage',
};

const CONTROL_TYPE_LABELS: Record<ComfyWorkflowControl['type'], TranslationKey> = {
  number: 'settings.customProviders.form.controlType.number',
  text: 'settings.customProviders.form.controlType.text',
  choice: 'settings.customProviders.form.controlType.choice',
  boolean: 'settings.customProviders.form.controlType.boolean',
};

const FEATURE_LABELS: Record<
  CustomProviderFeature,
  { label: TranslationKey; info: TranslationKey }
> = {
  multi_reference: {
    label: 'settings.customProviders.feature.multiReference',
    info: 'settings.customProviders.feature.multiReferenceInfo',
  },
  precise_edit: {
    label: 'settings.customProviders.feature.preciseEdit',
    info: 'settings.customProviders.feature.preciseEditInfo',
  },
  exact_layout: {
    label: 'settings.customProviders.feature.exactLayout',
    info: 'settings.customProviders.feature.exactLayoutInfo',
  },
  perception_maps: {
    label: 'settings.customProviders.feature.perceptionMaps',
    info: 'settings.customProviders.feature.perceptionMapsInfo',
  },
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
    features: [...(descriptor.capabilities.features ?? [])],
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
        features: CUSTOM_PROVIDER_FEATURES.filter((feature) => form.features.includes(feature)),
      },
      ...cost,
      limits: {
        concurrency: Number(form.concurrency),
        timeoutSeconds: Number(form.timeoutSeconds),
      },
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
      features: CUSTOM_PROVIDER_FEATURES.filter((feature) => form.features.includes(feature)),
    },
    request: { sizeMode: form.sizeMode, responseFormat: form.responseFormat, extraInput },
    ...cost,
    limits: { concurrency: Number(form.concurrency), timeoutSeconds: Number(form.timeoutSeconds) },
  };
}

export function issuesFromError(error: unknown): CustomProviderIssue[] {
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

/** Fields the page shows next to their input; other issues list above the buttons. */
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

/** The largest workflow file the page reads; a ComfyUI PNG carries the image too. */
const WORKFLOW_FILE_MAX_BYTES = 50 * 1024 * 1024;

export function downloadProviderFile(file: CustomProviderDescriptor & { workflow?: unknown }) {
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

/** The problem in the language of the UI. */
export const issueText = ({ text, message }: CustomProviderIssue) =>
  localizedServerText(text, message);

export function IssueList({ issues }: { issues: CustomProviderIssue[] }) {
  return (
    <ul role="alert" className="settings-custom-provider-issues">
      {issues.map((issue, index) => (
        <li key={`${issue.field}-${index}`} className="settings-field-error">
          {issueText(issue)}
        </li>
      ))}
    </ul>
  );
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

/** A titled card of rows, built like the groups of the other Settings pages. */
function PageGroup({
  title,
  info,
  action,
  children,
}: {
  title: string;
  info?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section className="settings-group" aria-labelledby={headingId}>
      <header className="settings-group-header">
        <h3 id={headingId}>{title}</h3>
        {info ? <SettingsInfo label={title} text={info} /> : null}
        {action ? <div className="settings-group-action">{action}</div> : null}
      </header>
      <div className="settings-group-body">{children}</div>
    </section>
  );
}

/** One field: label, tooltip and a short note on the left, the control on the right. */
function FieldRow({
  label,
  htmlFor,
  info,
  note,
  error,
  stack = false,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  info?: string;
  note?: ReactNode;
  error?: string;
  stack?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="settings-row" data-layout={stack ? 'stack' : 'inline'}>
      <div className="settings-row-label">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
        {info && typeof label === 'string' ? <SettingsInfo label={label} text={info} /> : null}
        {note ? <small>{note}</small> : null}
      </div>
      <div className="settings-row-control">{children}</div>
      {error ? <span className="settings-field-error settings-row-error">{error}</span> : null}
    </div>
  );
}

/**
 * Settings → Providers → a custom provider (ADR 0017): its connection, its ComfyUI workflow,
 * the inputs Create shows and its limits, as one page with ordinary Settings groups.
 */
export function CustomProviderPage({
  record,
  capability,
  apiKey,
  onApiKeyChanged,
  onSubmit,
  onBack,
  onRemoved,
}: {
  /** The saved provider; undefined for a new one. */
  record?: CustomProviderView;
  capability?: Capability;
  apiKey?: ProviderSecretStatus;
  onApiKeyChanged: (next: ProviderSecretStatusResponse) => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
  onBack: () => void;
  onRemoved: (label: string) => Promise<void>;
}) {
  const { t } = useT();
  const id = useId();
  const descriptor = record?.descriptor;
  const providerId = descriptor?.id;
  const [form, setForm] = useState<FormState>(() =>
    descriptor ? formFromDescriptor(descriptor) : EMPTY_FORM,
  );
  // What the page opened with; leaving asks first when the form or the key field differs from it.
  const [opened, setOpened] = useState(form);
  const [keyDraft, setKeyDraft] = useState(false);
  const dirty = useMemo(() => {
    const { workflow, ...rest } = form;
    const { workflow: openedWorkflow, ...openedRest } = opened;
    return workflow !== openedWorkflow || JSON.stringify(rest) !== JSON.stringify(openedRest);
  }, [form, opened]);
  const leave = useSettingsSubpage(dirty || keyDraft);
  const goBack = () => leave(onBack);
  const [issues, setIssues] = useState<CustomProviderIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<{
    ok: boolean;
    message: string;
    messageText?: ServerText;
  } | null>(null);
  const [testing, setTesting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const comfy = form.kind === 'comfy-workflow';
  const savedGraph = descriptor?.kind === 'comfy-workflow' && form.workflow === opened.workflow;
  const pinned = (ref: string) =>
    savedGraph &&
    descriptor?.kind === 'comfy-workflow' &&
    descriptor.modelFiles?.some((file) => file.ref === ref);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const toggle = <K extends 'imageSizes' | 'aspectRatios' | 'features'>(
    key: K,
    value: FormState[K][number],
  ) =>
    setForm((current) => {
      const list = current[key] as string[];
      return {
        ...current,
        [key]: list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value],
      };
    });
  const issueFor = (field: string) => {
    const issue = issues.find((entry) => entry.field === field);
    return issue && issueText(issue);
  };

  // The page opens at its top, where the back button is.
  useEffect(() => {
    top.current?.scrollIntoView?.({ block: 'start' });
  }, []);

  const workflowInputs = useMemo(() => listComfyWorkflowInputs(form.workflow), [form.workflow]);
  const inputByRef = useMemo(
    () => new Map(workflowInputs.map((input) => [input.ref, input])),
    [workflowInputs],
  );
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
  const controlChoices = workflowInputs.filter(
    (input) =>
      !Object.values(form.nodeMap).includes(input.ref) &&
      !form.controls.some((control) => control.ref === input.ref) &&
      !isSecretInputName(parseComfyInputRef(input.ref)?.input ?? ''),
  );
  const sized = !comfy || Boolean(form.nodeMap.width && form.nodeMap.height);
  const nodeNote = (ref: string | undefined) => {
    const nodeId = ref ? (parseComfyInputRef(ref)?.nodeId ?? null) : null;
    return nodeId ? t('settings.customProviders.form.node', { id: nodeId }) : undefined;
  };

  const needsSavedWorkflow = comfy && providerId !== undefined && form.workflow === undefined;
  useEffect(() => {
    if (!needsSavedWorkflow || !providerId) return;
    let live = true;
    exportCustomProvider(providerId)
      .then((file) => {
        if (!live || !file.workflow) return;
        const saved = {
          workflow: file.workflow,
          workflowName: t('settings.customProviders.form.savedWorkflow'),
        };
        setForm((current) => ({ ...current, ...saved }));
        // The saved workflow is not a change.
        setOpened((current) => ({ ...current, ...saved }));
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
    if (problem) return fail(localizedServerText(comfyWorkflowProblemText(problem), problem));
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

  const save = async () => {
    // Sending the graph means the user replaced it, which drops preset pins and origin.
    const payload = descriptorFromForm(savedGraph ? { ...form, workflow: undefined } : form);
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

  const runTest = () => {
    if (!providerId) return;
    setTesting(true);
    testCustomProvider(providerId)
      .then((result) => setTest(result))
      .catch((error: unknown) =>
        setTest({
          ok: false,
          message:
            error instanceof Error ? error.message : t('settings.customProviders.row.testFailed'),
        }),
      )
      .finally(() => setTesting(false));
  };

  const text = (
    field: keyof FormState,
    label: string,
    issueField: string,
    options: {
      placeholder?: string;
      inputMode?: 'decimal' | 'numeric';
      info?: string;
      short?: boolean;
    } = {},
  ) => (
    <FieldRow
      label={label}
      htmlFor={`${id}-${field}`}
      info={options.info}
      error={issueFor(issueField)}
    >
      <Input
        id={`${id}-${field}`}
        value={form[field] as string}
        placeholder={options.placeholder}
        inputMode={options.inputMode}
        spellCheck={false}
        autoComplete="off"
        className={options.short ? 'settings-custom-provider-short' : undefined}
        aria-invalid={Boolean(issueFor(issueField)) || undefined}
        onChange={(event) => set(field, event.target.value as never)}
      />
    </FieldRow>
  );

  const canExecute = capability?.canExecute ?? false;
  const off = capability?.status === 'off';
  const title = descriptor?.label ?? t('settings.customProviders.page.newTitle');
  const notices =
    form.app || form.stripped > 0 ? (
      <span className="settings-custom-provider-notices">
        {form.app ? (
          <Badge
            className="settings-custom-provider-notice"
            data-tooltip={t('settings.customProviders.form.appFound')}
            tabIndex={0}
          >
            {t('settings.customProviders.form.appBadge')}
          </Badge>
        ) : null}
        {form.stripped > 0 ? (
          <Badge
            className="settings-custom-provider-notice"
            data-tooltip={t('settings.customProviders.form.stripped', { count: form.stripped })}
            tabIndex={0}
          >
            {t('settings.customProviders.form.strippedBadge', { count: form.stripped })}
          </Badge>
        ) : null}
      </span>
    ) : null;

  return (
    <div className="settings-form-stack settings-custom-provider-page" ref={top}>
      <header className="settings-custom-provider-page-header">
        <div className="settings-custom-provider-page-back">
          <Button type="button" variant="ghost" size="xs" onClick={goBack}>
            <IconArrowLeft className="size-3.5" aria-hidden="true" />
            {t('settings.customProviders.page.back')}
          </Button>
        </div>
        {providerId ? <ProviderBrandMark providerId={providerId} size="sm" /> : null}
        <h2>{title}</h2>
        {providerId ? (
          <>
            <ProviderUntestedBadge providerId={providerId} status={capability?.status} />
            {canExecute || off ? (
              <Badge
                className={providerReadyPillClass({
                  canExecute,
                  status: capability?.status ?? 'active',
                })}
              >
                {providerReadyLabel({ canExecute, status: capability?.status ?? 'active' })}
              </Badge>
            ) : null}
            <div className="settings-custom-provider-page-actions">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={testing || off}
                data-tooltip={
                  comfy
                    ? t('settings.customProviders.row.testNoteComfy')
                    : t('settings.customProviders.row.testNote')
                }
                onClick={runTest}
              >
                {testing
                  ? t('settings.customProviders.row.testing')
                  : t('settings.customProviders.row.test')}
              </Button>
              {descriptor ? (
                <ProviderMenu
                  label={descriptor.label}
                  onExport={() =>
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
                      )
                  }
                  onRemove={() => setConfirmRemove(true)}
                />
              ) : null}
            </div>
          </>
        ) : null}
      </header>
      {off || test || confirmRemove ? (
        <div className="settings-custom-provider-page-status">
          {off ? <ComfyOffLine /> : null}
          {test && !off ? (
            <p
              role="status"
              className={test.ok ? 'settings-google-status' : 'settings-provider-attention'}
            >
              {localizedServerText(test.messageText, test.message)}
            </p>
          ) : null}
          {confirmRemove && descriptor ? (
            <RemoveConfirm
              descriptor={descriptor}
              onCancel={() => setConfirmRemove(false)}
              onRemoved={onRemoved}
            />
          ) : null}
        </div>
      ) : null}

      <PageGroup title={t('settings.customProviders.page.connection')}>
        {providerId === undefined ? (
          <FieldRow
            label={t('settings.customProviders.form.kind')}
            info={t('settings.customProviders.form.kindInfo')}
          >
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
          </FieldRow>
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
        {comfy ? null : (
          <>
            {text('model', t('settings.customProviders.form.model'), 'model', {
              placeholder: 'model-name',
            })}
            {text('otherModels', t('settings.customProviders.form.otherModels'), 'models')}
          </>
        )}
        <FieldRow
          label={t('settings.customProviders.form.key')}
          info={comfy ? t('settings.customProviders.form.keyInfoComfy') : undefined}
        >
          <ChoiceSelect
            label={t('settings.customProviders.form.keySent')}
            value={form.authType}
            choices={translatedChoices(
              comfy ? AUTH_CHOICES.filter((choice) => choice.value !== 'header') : AUTH_CHOICES,
            )}
            onChange={(value) => set('authType', value as FormState['authType'])}
          />
        </FieldRow>
        {!comfy && form.authType === 'header'
          ? text('headerName', t('settings.customProviders.form.headerName'), 'auth.headerName', {
              placeholder: 'X-API-Key',
            })
          : null}
        {apiKey && form.authType !== 'none' ? (
          <ProviderApiKeyControls
            status={apiKey}
            onChanged={onApiKeyChanged}
            onDraftChange={setKeyDraft}
          />
        ) : null}
        {comfy ? null : (
          <FieldRow label={t('settings.customProviders.form.tasks')} error={issueFor('tasks')}>
            <span className="settings-custom-provider-checks">
              <label>
                <Checkbox checked={form.generate} onCheckedChange={(on) => set('generate', on)} />
                {t('settings.customProviders.form.generate')}
              </label>
              <label>
                <Checkbox checked={form.edit} onCheckedChange={(on) => set('edit', on)} />
                {t('settings.customProviders.form.edit')}
              </label>
            </span>
          </FieldRow>
        )}
      </PageGroup>

      {comfy ? (
        <PageGroup
          title={t('settings.customProviders.form.workflow')}
          info={t('settings.customProviders.form.workflowInfo')}
          action={
            form.workflow !== undefined ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => replaceInput.current?.click()}
                >
                  <IconUpload className="size-3" aria-hidden="true" />
                  {t('settings.customProviders.form.replaceWorkflow')}
                </Button>
                <input
                  ref={replaceInput}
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
              </>
            ) : null
          }
        >
          {form.workflow === undefined ? (
            needsSavedWorkflow ? (
              <p className="settings-note settings-custom-provider-loading">
                {t('settings.customProviders.form.workflowLoading')}
              </p>
            ) : (
              <FileUpload
                className="settings-custom-provider-drop"
                value={[]}
                multiple={false}
                maxFiles={1}
                accept=".json,.png,application/json,image/png"
                onReject={() =>
                  setIssues([
                    { field: 'workflow', message: t('settings.customProviders.form.notWorkflow') },
                  ])
                }
                onValueChange={(files) => {
                  if (files[0]) void loadWorkflow(files[0]);
                }}
                error={issueFor('workflow')}
                emptyTitle={t('settings.customProviders.form.drop')}
                emptyDescription={t('settings.customProviders.form.dropHint')}
                dropTitle={t('settings.customProviders.form.dropRelease')}
                hint={t('settings.customProviders.form.workflowFormat')}
                dropzoneLabel={t('settings.customProviders.form.chooseWorkflowFile')}
              />
            )
          ) : (
            <>
              <FieldRow
                label={t('settings.customProviders.form.file')}
                note={notices}
                error={issueFor('workflow')}
              >
                <span className="settings-custom-provider-file">
                  <span className="settings-custom-provider-file-name">{form.workflowName}</span>
                  <span className="settings-note">
                    {t('settings.customProviders.form.inputCount', {
                      count: workflowInputs.length,
                    })}
                  </span>
                </span>
              </FieldRow>
              {COMFY_NODE_MAP_FIELDS.filter((field) => field !== 'height').map((field) => {
                const choicesFor = (target: ComfyNodeMapField) => {
                  const type = NUMBER_INPUTS.has(target) ? 'number' : 'text';
                  return [
                    ...(target === 'prompt'
                      ? []
                      : [{ value: NOT_USED, label: t('settings.customProviders.form.notUsed') }]),
                    ...workflowInputs
                      .filter((input) => input.type === type)
                      .map((input) => ({ value: input.ref, label: input.label })),
                  ];
                };
                const select = (target: ComfyNodeMapField) => (
                  <ChoiceSelect
                    key={target}
                    label={t(NODE_MAP_LABELS[target])}
                    value={form.nodeMap[target] ?? NOT_USED}
                    choices={choicesFor(target)}
                    onChange={(value) =>
                      setForm((current) => {
                        const nodeMap = { ...current.nodeMap };
                        if (value === NOT_USED) delete nodeMap[target];
                        else nodeMap[target] = value;
                        return { ...current, nodeMap };
                      })
                    }
                  />
                );
                // Width and height share one row: they are one size.
                const size = field === 'width';
                return (
                  <FieldRow
                    key={field}
                    label={
                      size ? t('settings.customProviders.form.size') : t(NODE_MAP_LABELS[field])
                    }
                    note={nodeNote(form.nodeMap[field])}
                    error={
                      issueFor(`nodeMap.${field}`) ??
                      (size ? issueFor('nodeMap.height') : undefined)
                    }
                  >
                    {size ? (
                      <span className="settings-custom-provider-pair">
                        {select(field)}
                        {select('height')}
                      </span>
                    ) : (
                      select(field)
                    )}
                  </FieldRow>
                );
              })}
              <FieldRow
                label={t('settings.customProviders.form.output')}
                info={t('settings.customProviders.form.outputInfo')}
                note={
                  form.outputNode
                    ? t('settings.customProviders.form.node', { id: form.outputNode })
                    : undefined
                }
                error={issueFor('outputNode')}
              >
                <ChoiceSelect
                  label={t('settings.customProviders.form.output')}
                  value={form.outputNode || ANY_OUTPUT}
                  choices={outputChoices}
                  onChange={(value) => set('outputNode', value === ANY_OUTPUT ? '' : value)}
                />
              </FieldRow>
            </>
          )}
        </PageGroup>
      ) : null}

      {comfy && form.workflow !== undefined ? (
        <PageGroup
          title={t('settings.customProviders.form.controls')}
          info={t('settings.customProviders.form.controlsInfo')}
          action={
            form.controls.length < COMFY_MAX_CONTROLS && controlChoices.length > 0 ? (
              <Menu modal={false}>
                <MenuTrigger render={<Button variant="secondary" size="xs" />} type="button">
                  <IconPlus className="size-3" aria-hidden="true" />
                  {t('settings.customProviders.form.addControl')}
                </MenuTrigger>
                <MenuContent
                  side="bottom"
                  align="end"
                  className="max-h-80 w-64 overflow-y-auto p-1.5"
                >
                  {controlChoices.map((input) => (
                    <MenuItem
                      key={input.ref}
                      onSelect={() =>
                        setForm((current) => {
                          const control = comfyControlFromRef(
                            current.workflow,
                            input.ref,
                            new Set(current.controls.map((entry) => entry.key)),
                          );
                          if (control && pinned(control.ref)) control.type = 'choice';
                          return control
                            ? { ...current, controls: [...current.controls, control] }
                            : current;
                        })
                      }
                    >
                      {input.label}
                    </MenuItem>
                  ))}
                </MenuContent>
              </Menu>
            ) : null
          }
        >
          {form.controls.length === 0 ? (
            <p className="settings-note settings-custom-provider-loading">
              {t('settings.customProviders.form.controlsEmpty')}
            </p>
          ) : (
            form.controls.map((control, index) => {
              const input = inputByRef.get(control.ref);
              return (
                <FieldRow
                  key={control.key}
                  label={
                    <Input
                      value={control.label}
                      maxLength={40}
                      className="settings-custom-provider-control-label"
                      aria-label={t('settings.customProviders.form.controlLabel', {
                        input: input?.label ?? control.ref,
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
                  }
                  note={[
                    input?.label ?? control.ref,
                    t(CONTROL_TYPE_LABELS[control.type]),
                    String(control.default),
                  ].join(' · ')}
                  error={issueFor(`controls.${index}`)}
                >
                  {(control.type === 'text' || control.type === 'choice') &&
                  !pinned(control.ref) ? (
                    <ChoiceSelect
                      label={t('settings.customProviders.form.controlMode', {
                        label: control.label,
                      })}
                      value={control.type}
                      choices={(['text', 'choice'] as const).map((type) => ({
                        value: type,
                        label: t(CONTROL_TYPE_LABELS[type]),
                      }))}
                      onChange={(next) => {
                        if (next !== 'text' && next !== 'choice') return;
                        setForm((current) => ({
                          ...current,
                          controls: current.controls.map((entry) =>
                            entry.key === control.key ? { ...entry, type: next } : entry,
                          ),
                        }));
                      }}
                    />
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('settings.customProviders.form.removeControl', {
                      label: control.label,
                    })}
                    data-tooltip={t('settings.customProviders.form.removeControl', {
                      label: control.label,
                    })}
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        controls: current.controls.filter((entry) => entry.key !== control.key),
                      }))
                    }
                  >
                    <IconX className="size-3.5" aria-hidden="true" />
                  </Button>
                </FieldRow>
              );
            })
          )}
          {issueFor('controls') ? (
            <span className="settings-field-error">{issueFor('controls')}</span>
          ) : null}
        </PageGroup>
      ) : null}

      {comfy ? null : (
        <PageGroup title={t('settings.customProviders.page.request')}>
          <FieldRow label={t('settings.customProviders.form.pixelSize')}>
            <Checkbox
              checked={form.sizeMode === 'pixels'}
              aria-label={t('settings.customProviders.form.pixelSize')}
              onCheckedChange={(on) => set('sizeMode', on ? 'pixels' : 'none')}
            />
          </FieldRow>
          <FieldRow label={t('settings.customProviders.form.urlResponse')}>
            <Checkbox
              checked={form.responseFormat === 'url'}
              aria-label={t('settings.customProviders.form.urlResponse')}
              onCheckedChange={(on) => set('responseFormat', on ? 'url' : 'b64_json')}
            />
          </FieldRow>
          {form.edit
            ? text(
                'maxInputImages',
                t('settings.customProviders.form.maxInputImages'),
                'capabilities.maxInputImages',
                { inputMode: 'numeric', short: true },
              )
            : null}
          <FieldRow
            label={t('settings.customProviders.form.extraInput')}
            htmlFor={`${id}-extra`}
            error={issueFor('request.extraInput')}
            stack
          >
            <Textarea
              id={`${id}-extra`}
              value={form.extraInput}
              rows={3}
              spellCheck={false}
              placeholder='{ "steps": 4 }'
              onChange={(event) => set('extraInput', event.target.value)}
            />
          </FieldRow>
        </PageGroup>
      )}

      <PageGroup title={t('settings.customProviders.page.limits')}>
        {sized ? (
          <>
            <FieldRow label={t('settings.customProviders.form.sizes')}>
              <span className="settings-custom-provider-checks">
                {CUSTOM_PROVIDER_IMAGE_SIZES.map((size) => (
                  <label key={size}>
                    <Checkbox
                      checked={form.imageSizes.includes(size)}
                      onCheckedChange={() => toggle('imageSizes', size)}
                    />
                    {size}
                  </label>
                ))}
              </span>
            </FieldRow>
            <FieldRow label={t('settings.customProviders.form.aspectRatios')}>
              <span className="settings-custom-provider-checks">
                {CUSTOM_PROVIDER_ASPECT_RATIOS.map((ratio) => (
                  <label key={ratio}>
                    <Checkbox
                      checked={form.aspectRatios.includes(ratio)}
                      onCheckedChange={() => toggle('aspectRatios', ratio)}
                    />
                    {ratio}
                  </label>
                ))}
              </span>
            </FieldRow>
          </>
        ) : null}
        <FieldRow
          label={t('settings.customProviders.form.features')}
          info={t('settings.customProviders.form.featuresInfo')}
        >
          <span
            className="settings-custom-provider-features"
            role="group"
            aria-label={t('settings.customProviders.form.features')}
          >
            {CUSTOM_PROVIDER_FEATURES.map((feature) => (
              <button
                key={feature}
                type="button"
                data-provider-feature={feature}
                aria-pressed={form.features.includes(feature)}
                data-tooltip={t(FEATURE_LABELS[feature].info)}
                onClick={() => toggle('features', feature)}
              >
                {t(FEATURE_LABELS[feature].label)}
              </button>
            ))}
          </span>
        </FieldRow>
        {text(
          'maxOutputCount',
          t('settings.customProviders.form.maxOutputCount'),
          'capabilities.maxOutputCount',
          { inputMode: 'numeric', short: true },
        )}
        {text('concurrency', t('settings.customProviders.form.concurrency'), 'limits.concurrency', {
          inputMode: 'numeric',
          short: true,
        })}
        {comfy
          ? null
          : text(
              'timeoutSeconds',
              t('settings.customProviders.form.timeout'),
              'limits.timeoutSeconds',
              { inputMode: 'numeric', short: true },
            )}
        {text('costPerImage', t('settings.customProviders.form.price'), 'cost.perImage', {
          inputMode: 'decimal',
          info: t('settings.customProviders.form.priceInfo'),
          placeholder: t('settings.customProviders.form.optional'),
          short: true,
        })}
        {form.costPerImage.trim()
          ? text('currency', t('settings.customProviders.form.currency'), 'cost.currency', {
              short: true,
            })
          : null}
      </PageGroup>

      {issues.some((issue) => !INLINE_FIELDS.has(issue.field)) ? (
        <IssueList issues={issues.filter((issue) => !INLINE_FIELDS.has(issue.field))} />
      ) : null}
      <div className="settings-custom-provider-page-footer">
        <Button type="button" variant="ghost" size="sm" onClick={goBack}>
          {t('settings.customProviders.cancel')}
        </Button>
        <Button type="button" size="sm" disabled={busy} onClick={() => void save()}>
          {busy
            ? t('settings.customProviders.saving')
            : providerId
              ? t('settings.customProviders.save')
              : t('settings.customProviders.add')}
        </Button>
      </div>
    </div>
  );
}

/** Export and Remove, out of the way behind one button. */
export function ProviderMenu({
  label,
  onExport,
  onRemove,
}: {
  label: string;
  onExport: () => void;
  onRemove: () => void;
}) {
  const { t } = useT();
  const more = t('settings.customProviders.page.more', { label });
  return (
    <Menu modal={false}>
      <MenuTrigger
        render={<Button variant="ghost" size="icon-xs" />}
        type="button"
        aria-label={more}
        data-tooltip={more}
      >
        <IconDots className="size-4" aria-hidden="true" />
      </MenuTrigger>
      <MenuContent side="bottom" align="end" className="w-48 p-1.5">
        <MenuItem onSelect={onExport}>{t('settings.customProviders.row.export')}</MenuItem>
        <MenuItem variant="destructive" onSelect={onRemove}>
          {t('settings.customProviders.row.remove')}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** Asks once before a provider and its key go. */
export function RemoveConfirm({
  descriptor,
  onCancel,
  onRemoved,
}: {
  descriptor: CustomProviderDescriptor;
  onCancel: () => void;
  onRemoved: (label: string) => Promise<void>;
}) {
  const { t } = useT();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="settings-custom-provider-confirm" role="group">
      <Button
        type="button"
        variant="destructive"
        size="xs"
        onClick={() => {
          removeCustomProvider(descriptor.id)
            .then(() => onRemoved(descriptor.label))
            .catch((removeError: unknown) =>
              setError(
                removeError instanceof Error
                  ? removeError.message
                  : t('settings.customProviders.row.removeFailed'),
              ),
            );
        }}
      >
        {t('settings.customProviders.row.removeWithKey')}
      </Button>
      <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
        {t('settings.customProviders.row.keep')}
      </Button>
      {error ? (
        <p role="alert" className="settings-field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
