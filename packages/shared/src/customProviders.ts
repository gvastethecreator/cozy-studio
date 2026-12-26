import { parseUrl, type ParsedUrl } from './parseUrl';
/**
 * Custom providers (ADR 0017, level 2): a descriptor the user creates in Settings. It holds no
 * code and no secret; Studio runs it with the executor of its kind.
 */
import { isSecretInputName, type ComfyAppData } from './comfyWorkflowFile';
import {
  readComfyModelRequirements,
  type ComfyModelCheckEntry,
  type ComfyModelRequirement,
} from './comfyModels';
import type { ComposerControlId, StudioImageSize } from './providerCapabilities';
import {
  PROVIDER_FEATURES,
  type ProviderFeature,
  type ProviderManifest,
} from './providers/manifest';
import { serverText, type ServerMessageCode, type ServerText } from './serverMessages';

export type CustomProviderFeature = Exclude<ProviderFeature, 'model_output'>;

/** Model output is derived from the graph, never a user-selectable feature. */
export const CUSTOM_PROVIDER_FEATURES = PROVIDER_FEATURES.filter(
  (feature): feature is CustomProviderFeature => feature !== 'model_output',
);

export const CUSTOM_PROVIDER_SCHEMA_VERSION = 1;
export const CUSTOM_PROVIDER_ID_PREFIX = 'custom.';
export const CUSTOM_PROVIDER_KINDS = ['openai-images', 'comfy-workflow'] as const;
export type CustomProviderKind = (typeof CUSTOM_PROVIDER_KINDS)[number];

export const CUSTOM_PROVIDER_TASKS = ['image_generation', 'image_edit', 'model_generate'] as const;
export type CustomProviderTask = (typeof CUSTOM_PROVIDER_TASKS)[number];

export const CUSTOM_PROVIDER_IMAGE_SIZES: readonly StudioImageSize[] = ['512px', '1K', '2K', '4K'];
export const CUSTOM_PROVIDER_ASPECT_RATIOS = [
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
] as const;

/** Request fields the `openai-images` mapping owns; `extraInput` cannot set them. */
export const OPENAI_IMAGES_RESERVED_INPUT = [
  'model',
  'prompt',
  'n',
  'size',
  'response_format',
  'image',
  'mask',
  'user',
  'stream',
] as const;

/** Headers the executor owns; a `header` auth cannot use them. */
const RESERVED_HEADERS = new Set([
  'accept',
  'connection',
  'content-length',
  'content-type',
  'cookie',
  'host',
  'transfer-encoding',
  'user-agent',
]);

export type CustomProviderAuth =
  | { type: 'bearer' }
  | { type: 'header'; headerName: string }
  | { type: 'none' };

export interface CustomProviderCapabilities {
  maxInputImages: number;
  maxOutputCount: number;
  imageSizes: StudioImageSize[];
  aspectRatios: string[];
  negativePrompt: boolean;
  transparentBackground: boolean;
  /** Workflow features the user declares for this provider; none when omitted (ADR 0019). */
  features?: ProviderFeature[];
}

/**
 * The workflow inputs Studio sets, each as `nodeId.inputName` in the API-format workflow. It is a
 * fixed mapping: no placeholders, expressions or scripts (ADR 0017).
 */
export const COMFY_NODE_MAP_FIELDS = [
  'prompt',
  'negativePrompt',
  'seed',
  'width',
  'height',
  'batchSize',
  'inputImage',
] as const;
export type ComfyNodeMapField = (typeof COMFY_NODE_MAP_FIELDS)[number];
export type ComfyNodeMap = Partial<Record<ComfyNodeMapField, string>>;

const COMFY_NUMBER_FIELDS = new Set<ComfyNodeMapField>(['seed', 'width', 'height', 'batchSize']);

/**
 * A workflow input that Create shows for each run (ADR 0017, amendment). The saved value fixes
 * its type and default; Studio writes the run's value into the input and parses nothing.
 */
export interface ComfyWorkflowControl {
  key: string;
  ref: string;
  label: string;
  type: ComfyWorkflowControlType;
  default: string | number | boolean;
}
export type ComfyWorkflowControlType = 'number' | 'text' | 'boolean' | 'choice';
export type ComfyWorkflowControlValues = Record<string, string | number | boolean>;
/** Exact strings from a saved workflow input's COMBO on this provider, never persisted as a list. */
export type ComfyWorkflowChoices = Record<string, string[]>;

/** ComfyUI may prefix a file with a model subfolder. Absolute paths and traversal are never choices. */
export function isComfyChoice(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= COMFY_CONTROL_TEXT_MAX &&
    value.trim().length > 0 &&
    !/[:\r\n\0]/.test(value) &&
    value.split(/[\\/]/).every((part) => part && part !== '.' && part !== '..')
  );
}
/** What Create and agents see of a control: never the reference into the workflow. */
export type ComfyWorkflowControlSpec = Omit<ComfyWorkflowControl, 'ref'>;

/** Resolve per-run overrides against this server's current lists, independently of the pinned defaults. */
export function resolveComfyChoices(
  check: { choices?: ComfyWorkflowChoices; models: readonly ComfyModelCheckEntry[] },
  controls: readonly ComfyWorkflowControlSpec[] | undefined,
  values: ComfyWorkflowControlValues | undefined,
) {
  const invalid = controls?.find((control) => {
    if (control.type !== 'choice') return false;
    const value = values?.[control.key];
    if (value === undefined) return false;
    return typeof value !== 'string' || !check.choices?.[control.key]?.includes(value);
  });
  const missing = check.models.filter(
    (model) =>
      model.state === 'missing' && (!model.choiceKey || values?.[model.choiceKey] === undefined),
  );
  return { invalid, missing };
}
export const COMFY_MAX_CONTROLS = 8;
const COMFY_CONTROL_KEY_PATTERN = /^[a-z0-9_]{1,32}$/;
const COMFY_CONTROL_TEXT_MAX = 2000;

/** The model name a Comfy workflow records on its jobs. */
export const COMFY_WORKFLOW_MODEL = 'workflow';
/** The largest workflow file Studio keeps. */
export const COMFY_WORKFLOW_MAX_BYTES = 1024 * 1024;

interface CustomProviderDescriptorBase {
  schemaVersion: 1;
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  models: string[];
  auth: CustomProviderAuth;
  tasks: CustomProviderTask[];
  capabilities: CustomProviderCapabilities;
  cost?: { perImage: number; currency: string };
  limits: { concurrency: number; timeoutSeconds: number };
}

export interface OpenaiImagesProviderDescriptor extends CustomProviderDescriptorBase {
  kind: 'openai-images';
  request: {
    sizeMode: 'pixels' | 'none';
    responseFormat: 'b64_json' | 'url';
    extraInput: Record<string, string | number | boolean>;
  };
}

/**
 * A ComfyUI server and one API-format workflow. Studio keeps the workflow as a file next to its
 * database, never in the descriptor, so jobs and agents never carry it.
 */
export interface ComfyWorkflowProviderDescriptor extends CustomProviderDescriptorBase {
  kind: 'comfy-workflow';
  nodeMap: ComfyNodeMap;
  /** The node whose first image Studio keeps; without it, the first image of any node. */
  outputNode?: string;
  modelOutputNode?: string;
  /** Inputs Create shows for each run, besides the node map. */
  controls?: ComfyWorkflowControl[];
  /**
   * The model file each loader input needs, with the pins copied from a preset's catalog, so the
   * provider keeps working without the extension. Studio checks them against the server's model
   * lists and writes the listed name into each input before it submits.
   */
  modelFiles?: ComfyModelRequirement[];
  /** What the server needs besides core nodes. */
  requires?: ComfyWorkflowRequirements;
  /** The extension preset this provider was added from (API 1.4.0). */
  origin?: CustomProviderOrigin;
}

export interface ComfyWorkflowRequirements {
  /** Node classes from custom node packs; Studio checks them in `/object_info`. */
  customNodes?: string[];
  /** Fixed files in registered Comfy folders. */
  files?: string[];
  /** The oldest ComfyUI version that runs the workflow. */
  comfyMin?: string;
}

/** Where a preset-made provider came from. Studio never overwrites it from the preset silently. */
export interface CustomProviderOrigin {
  extensionId: string;
  presetId: string;
  presetVersion: number;
}

const NODE_CLASS_PATTERN = /^[A-Za-z0-9_+. -]{1,100}$/;
const EXTENSION_ID_PATTERN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
export const PROVIDER_PRESET_ID_PATTERN = /^[a-z][a-z0-9-]{0,62}$/;

function readRequirements(raw: unknown, issue: AddIssue): ComfyWorkflowRequirements | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) {
    issue('requires', 'requires must be an object.', 'requires');
    return undefined;
  }
  const requirements: ComfyWorkflowRequirements = {};
  if (raw.customNodes !== undefined) {
    if (
      !Array.isArray(raw.customNodes) ||
      raw.customNodes.length > 16 ||
      !raw.customNodes.every((name) => typeof name === 'string' && NODE_CLASS_PATTERN.test(name))
    )
      issue('requires.customNodes', 'List up to 16 node class names.', 'requiresNodes');
    else if (raw.customNodes.length) requirements.customNodes = [...new Set(raw.customNodes)];
  }
  if (raw.files !== undefined) {
    if (
      !Array.isArray(raw.files) ||
      raw.files.length > 64 ||
      !raw.files.every(
        (path) =>
          typeof path === 'string' &&
          path.length <= 256 &&
          /^[\w-]+(?:\/[\w-][\w.-]*)+$/.test(path),
      )
    )
      issue(
        'requires.files',
        'List up to 64 relative model paths starting with a ComfyUI folder name.',
        'requiresFiles',
      );
    else requirements.files = [...new Set<string>(raw.files)];
  }
  if (raw.comfyMin !== undefined) {
    if (typeof raw.comfyMin !== 'string' || !/^\d+\.\d+\.\d+$/.test(raw.comfyMin))
      issue('requires.comfyMin', 'Use a ComfyUI version such as 0.3.75.', 'requiresVersion');
    else requirements.comfyMin = raw.comfyMin;
  }
  return Object.keys(requirements).length ? requirements : undefined;
}

function readOrigin(raw: unknown, issue: AddIssue): CustomProviderOrigin | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (
    !isRecord(raw) ||
    typeof raw.extensionId !== 'string' ||
    !EXTENSION_ID_PATTERN.test(raw.extensionId) ||
    typeof raw.presetId !== 'string' ||
    !PROVIDER_PRESET_ID_PATTERN.test(raw.presetId) ||
    intIn(raw.presetVersion, 1, 1_000_000) === null
  ) {
    issue('origin', 'origin needs extensionId, presetId and a whole presetVersion.', 'origin');
    return undefined;
  }
  return {
    extensionId: raw.extensionId,
    presetId: raw.presetId,
    presetVersion: raw.presetVersion as number,
  };
}

export type CustomProviderDescriptor =
  | OpenaiImagesProviderDescriptor
  | ComfyWorkflowProviderDescriptor;

export interface CustomProviderIssue {
  field: string;
  message: string;
  /** The same problem for the client, in the language of the UI. */
  text?: ServerText;
}

type IssueCode = ServerMessageCode extends infer Code
  ? Code extends `custom.issue.${infer Name}`
    ? Name
    : never
  : never;
type AddIssue = (
  field: string,
  message: string,
  code: IssueCode,
  params?: ServerText['params'],
) => void;

const providerIssue = (...[field, message, code, params]: Parameters<AddIssue>) =>
  ({ field, message, text: serverText(`custom.issue.${code}`, params) }) as CustomProviderIssue;

export type CustomProviderValidation =
  | { ok: true; descriptor: CustomProviderDescriptor; warnings: CustomProviderIssue[] }
  | { ok: false; issues: CustomProviderIssue[] };

function utf8Length(value: string) {
  const Encoder = (
    globalThis as unknown as { TextEncoder: new () => { encode(input: string): Uint8Array } }
  ).TextEncoder;
  return new Encoder().encode(value).length;
}

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const HEADER_NAME_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const MAX_EXTRA_INPUT_BYTES = 4096;

export function isCustomProviderId(providerId: string | null | undefined): boolean {
  if (!providerId?.startsWith(CUSTOM_PROVIDER_ID_PREFIX)) return false;
  return SLUG_PATTERN.test(providerId.slice(CUSTOM_PROVIDER_ID_PREFIX.length));
}

/** `custom.<slug>` from a label; the caller makes it unique. */
export function customProviderIdFromLabel(label: string): string {
  const slug = label
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return `${CUSTOM_PROVIDER_ID_PREFIX}${slug || 'provider'}`;
}

/** `localhost`, `127.0.0.0/8` and `::1`. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host === '::1') return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

/** `10/8`, `172.16/12`, `192.168/16` and IPv6 unique-local and link-local addresses. */
export function isPrivateLanHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return /^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host);
}

/**
 * URL rules for a descriptor's endpoint: `https:` for any host, `http:` only for loopback and,
 * with a warning, a private LAN host. No user info, query or fragment.
 */
export function checkCustomProviderUrl(
  raw: unknown,
  field: string,
): { url: string | null; issue: CustomProviderIssue | null; warning: CustomProviderIssue | null } {
  const fail = (message: string, code: IssueCode) => ({
    url: null,
    issue: providerIssue(field, message, code),
    warning: null,
  });
  if (typeof raw !== 'string' || !raw.trim()) return fail('Enter the server address.', 'address');
  let url: ParsedUrl;
  try {
    url = parseUrl(raw.trim());
  } catch {
    return fail('Enter a full address such as https://api.example.com/v1.', 'addressFull');
  }
  if (url.username || url.password)
    return fail('The address cannot hold a user name or key.', 'addressUser');
  if (url.search || url.hash)
    return fail('The address cannot have a query or a # part.', 'addressQuery');
  let warning: CustomProviderIssue | null = null;
  if (url.protocol === 'http:') {
    if (isPrivateLanHost(url.hostname)) {
      warning = providerIssue(
        field,
        'This address is on your local network and is not encrypted.',
        'addressLan',
      );
    } else if (!isLoopbackHost(url.hostname)) {
      return fail(
        'Use https://, or http:// only for this computer or your local network.',
        'addressHttps',
      );
    }
  } else if (url.protocol !== 'https:') {
    return fail('Use an https:// or http:// address.', 'addressScheme');
  }
  return { url: url.toString().replace(/\/+$/, ''), issue: null, warning };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function intIn(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null;
}

/** `nodeId.inputName`: node ids are the API-format keys, such as `6` or `12:3`. */
const COMFY_INPUT_REF_PATTERN = /^([A-Za-z0-9:_-]{1,64})\.([A-Za-z0-9_]{1,64})$/;

export function parseComfyInputRef(ref: string): { nodeId: string; input: string } | null {
  const match = COMFY_INPUT_REF_PATTERN.exec(ref);
  return match ? { nodeId: match[1]!, input: match[2]! } : null;
}

type ComfyApiNode = { class_type: string; inputs: Record<string, unknown>; _meta?: unknown };

/**
 * Checks that a workflow is in ComfyUI's API format (`Export (API)`): an object of nodes, each
 * with `class_type` and `inputs`. Returns a message, or null when it is.
 */
export function checkComfyWorkflow(workflow: unknown): string | null {
  if (!isRecord(workflow) || Object.keys(workflow).length === 0)
    return 'Choose a workflow file exported from ComfyUI with Export (API).';
  if (Array.isArray(workflow.nodes))
    return 'This is a ComfyUI editor file. In ComfyUI, save it with Export (API) instead.';
  for (const node of Object.values(workflow)) {
    if (!isRecord(node) || typeof node.class_type !== 'string' || !isRecord(node.inputs))
      return 'Every node needs class_type and inputs. Export the workflow with Export (API).';
  }
  return null;
}

/** The text of a problem from `checkComfyWorkflow` for the client. */
export function comfyWorkflowProblemText(problem: string): ServerText | undefined {
  if (problem.startsWith('Choose a workflow file')) return serverText('custom.workflowNotExport');
  if (problem.startsWith('This is a ComfyUI editor'))
    return serverText('custom.workflowEditorFile');
  if (problem.startsWith('Every node needs')) return serverText('custom.workflowNodes');
  return undefined;
}

function comfyNodes(workflow: unknown): [string, ComfyApiNode][] {
  if (!isRecord(workflow)) return [];
  return Object.entries(workflow).filter(
    (entry): entry is [string, ComfyApiNode] =>
      isRecord(entry[1]) && typeof entry[1].class_type === 'string' && isRecord(entry[1].inputs),
  );
}

/** The node's title in the ComfyUI editor, else its class. */
function comfyNodeTitle(node: ComfyApiNode) {
  const title =
    isRecord(node._meta) && typeof node._meta.title === 'string' ? node._meta.title.trim() : '';
  return title || node.class_type;
}

/** Adds the node id to a label that another entry also uses, so each choice reads apart. */
function withUniqueLabels<T extends { label: string; nodeId: string }>(entries: T[]): T[] {
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.label, (counts.get(entry.label) ?? 0) + 1);
  return entries.map((entry) =>
    (counts.get(entry.label) ?? 0) > 1
      ? { ...entry, label: `${entry.label} #${entry.nodeId}` }
      : entry,
  );
}

/**
 * The inputs of a workflow that hold a text, number or true/false value, for the node map and
 * the inputs in Create. `label` reads "Node title · input".
 */
export function listComfyWorkflowInputs(workflow: unknown) {
  return withUniqueLabels(
    comfyNodes(workflow).flatMap(([nodeId, node]) =>
      Object.entries(node.inputs).flatMap(([input, value]) => {
        const type =
          typeof value === 'string'
            ? 'text'
            : typeof value === 'number'
              ? 'number'
              : typeof value === 'boolean'
                ? 'boolean'
                : null;
        return type && COMFY_INPUT_REF_PATTERN.test(`${nodeId}.${input}`)
          ? [
              {
                ref: `${nodeId}.${input}`,
                nodeId,
                nodeTitle: comfyNodeTitle(node),
                input,
                label: `${comfyNodeTitle(node)} · ${input}`,
                type,
                value: value as string | number | boolean,
              },
            ]
          : [];
      }),
    ),
  );
}

/** Checks each mapped input against the workflow: it exists and holds a value of the right type. */
export function checkComfyNodeMap(
  workflow: unknown,
  nodeMap: Partial<Record<ComfyNodeMapField, string>>,
): CustomProviderIssue[] {
  const issues: CustomProviderIssue[] = [];
  const issue: AddIssue = (...args) => void issues.push(providerIssue(...args));
  const nodes = isRecord(workflow) ? workflow : {};
  const seen = new Map<string, ComfyNodeMapField>();
  for (const field of COMFY_NODE_MAP_FIELDS) {
    const ref = nodeMap[field];
    if (!ref) continue;
    const key = `nodeMap.${field}`;
    const parsed = parseComfyInputRef(ref);
    const node = parsed ? nodes[parsed.nodeId] : null;
    if (!parsed || !isRecord(node) || !isRecord(node.inputs)) {
      issue(key, `The workflow has no node ${parsed?.nodeId ?? ref}.`, 'noNode', {
        node: parsed?.nodeId ?? ref,
      });
      continue;
    }
    const value = node.inputs[parsed.input];
    const wantsNumber = COMFY_NUMBER_FIELDS.has(field);
    if (seen.has(ref)) issue(key, `${ref} is already used.`, 'refUsed', { ref });
    else if (value === undefined)
      issue(key, `Node ${parsed.nodeId} has no input ${parsed.input}.`, 'noInput', {
        node: parsed.nodeId,
        input: parsed.input,
      });
    else if (Array.isArray(value))
      issue(key, `${ref} comes from another node. Choose a value.`, 'refLinked', { ref });
    else if (wantsNumber ? typeof value !== 'number' : typeof value !== 'string')
      issue(
        key,
        `${ref} holds ${typeof value}; this needs ${wantsNumber ? 'a number' : 'text'}.`,
        wantsNumber ? 'needsNumber' : 'needsText',
        { ref },
      );
    seen.set(ref, field);
  }
  return issues;
}

/**
 * A first node map for a workflow: the sampler's positive and negative text, its seed, its
 * latent size and batch, and the first Load Image. The user reviews it before saving.
 */
export function suggestComfyNodeMap(
  workflow: unknown,
  app: ComfyAppData | null = null,
): Partial<ComfyNodeMap> {
  const nodes = comfyNodes(workflow);
  const byId = new Map(nodes);
  const link = (value: unknown) =>
    Array.isArray(value) && (typeof value[0] === 'string' || typeof value[0] === 'number')
      ? String(value[0])
      : null;
  const valueRef = (nodeId: string | null, input: string, type: 'string' | 'number') => {
    const node = nodeId ? byId.get(nodeId) : undefined;
    return node && typeof node.inputs[input] === type ? `${nodeId}.${input}` : undefined;
  };
  const sampler = nodes.find(([, node]) => link(node.inputs.positive) !== null);
  const map: Partial<ComfyNodeMap> = {};
  const set = (field: ComfyNodeMapField, ref: string | undefined) => {
    if (ref && !Object.values(map).includes(ref)) map[field] = ref;
  };
  if (sampler) {
    const [id, node] = sampler;
    set('prompt', valueRef(link(node.inputs.positive), 'text', 'string'));
    set('negativePrompt', valueRef(link(node.inputs.negative), 'text', 'string'));
    set('seed', valueRef(id, 'seed', 'number') ?? valueRef(id, 'noise_seed', 'number'));
    const latent = link(node.inputs.latent_image);
    set('width', valueRef(latent, 'width', 'number'));
    set('height', valueRef(latent, 'height', 'number'));
    set('batchSize', valueRef(latent, 'batch_size', 'number'));
  }
  const first = (input: string, type: 'string' | 'number', classType?: string) =>
    nodes
      .filter(([, node]) => !classType || node.class_type === classType)
      .map(([id]) => valueRef(id, input, type))
      .find((ref) => ref && !Object.values(map).includes(ref));
  // App Mode marks the inputs the workflow's author meant to change: prefer them.
  const appInputs = (app?.inputs ?? []).flatMap((ref) => {
    const parsed = parseComfyInputRef(ref);
    const node = parsed ? byId.get(parsed.nodeId) : undefined;
    return parsed && node ? [{ ref, node, input: parsed.input }] : [];
  });
  const appText = appInputs.filter(
    (entry) => typeof entry.node.inputs[entry.input] === 'string' && entry.input !== 'image',
  );
  const appRef = (names: string[], type: 'string' | 'number') =>
    appInputs.find(
      (entry) => names.includes(entry.input) && typeof entry.node.inputs[entry.input] === type,
    )?.ref;
  if (appText.length > 0) {
    const negative = (entry: (typeof appText)[number]) =>
      /neg/i.test(comfyNodeTitle(entry.node)) || /neg/i.test(entry.input);
    const positive = appText.find((entry) => !negative(entry));
    if (positive) set('prompt', positive.ref);
    const negativeEntry = appText.find(negative);
    if (negativeEntry && !map.negativePrompt) set('negativePrompt', negativeEntry.ref);
  }
  if (!map.seed) set('seed', appRef(['seed', 'noise_seed'], 'number'));
  if (!map.width && !map.height) {
    const width = appRef(['width'], 'number');
    const height = appRef(['height'], 'number');
    if (width && height) {
      set('width', width);
      set('height', height);
    }
  }
  if (!map.inputImage) {
    const image = appInputs.find(
      (entry) => entry.input === 'image' && entry.node.class_type === 'LoadImage',
    );
    set('inputImage', image?.ref);
  }
  if (!map.prompt) set('prompt', first('text', 'string'));
  if (!map.seed) set('seed', first('seed', 'number') ?? first('noise_seed', 'number'));
  if (!map.width && !map.height) {
    set('width', first('width', 'number'));
    if (map.width) set('height', valueRef(map.width.split('.')[0]!, 'height', 'number'));
    if (!map.height) delete map.width;
  }
  if (!map.inputImage) set('inputImage', first('image', 'string', 'LoadImage'));
  return map;
}

/** Nodes that can be the output: Save and Preview nodes, and the outputs App Mode marks. */
export function listComfyOutputNodes(workflow: unknown, app: ComfyAppData | null = null) {
  const marked = new Set(app?.outputs ?? []);
  return withUniqueLabels(
    comfyNodes(workflow)
      .filter(([id, node]) => marked.has(id) || /save|preview/i.test(node.class_type))
      .map(([id, node]) => ({ id, nodeId: id, label: comfyNodeTitle(node), app: marked.has(id) })),
  );
}

/** App Mode's first output, else the only Save Image node; undefined leaves the choice open. */
export function suggestComfyOutputNode(
  workflow: unknown,
  app: ComfyAppData | null = null,
): string | undefined {
  const nodes = new Map(comfyNodes(workflow));
  const marked = app?.outputs.find((id) => nodes.has(id));
  if (marked) return marked;
  const saves = [...nodes].filter(([, node]) => /save/i.test(node.class_type));
  return saves.length === 1 ? saves[0]![0] : undefined;
}

function humanLabel(input: string) {
  const words = input.replace(/_/g, ' ').trim();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 40);
}

function controlKey(input: string, taken: Set<string>) {
  const base =
    input
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 28) || 'input';
  let key = base;
  for (let index = 2; taken.has(key); index += 1) key = `${base}_${index}`;
  taken.add(key);
  return key;
}

/**
 * A control for one workflow input, or null when it cannot be one: missing, linked, not a text,
 * number or true/false value, or named like a key.
 */
export function comfyControlFromRef(
  workflow: unknown,
  ref: string,
  taken: Set<string> = new Set(),
): ComfyWorkflowControl | null {
  const parsed = parseComfyInputRef(ref);
  const node = parsed ? new Map(comfyNodes(workflow)).get(parsed.nodeId) : undefined;
  if (!parsed || !node || isSecretInputName(parsed.input)) return null;
  const value = node.inputs[parsed.input];
  const type =
    typeof value === 'string'
      ? 'text'
      : typeof value === 'number' && Number.isFinite(value)
        ? 'number'
        : typeof value === 'boolean'
          ? 'boolean'
          : null;
  if (!type) return null;
  return {
    key: controlKey(parsed.input, taken),
    ref,
    label: humanLabel(parsed.input),
    type,
    default: value as string | number | boolean,
  };
}

/** App Mode inputs that the node map does not set, as controls for Create. */
export function suggestComfyControls(
  workflow: unknown,
  app: ComfyAppData | null,
  nodeMap: Partial<Record<ComfyNodeMapField, string>>,
): ComfyWorkflowControl[] {
  const mapped = new Set(Object.values(nodeMap));
  const taken = new Set<string>();
  return (app?.inputs ?? [])
    .filter((ref) => !mapped.has(ref))
    .map((ref) => comfyControlFromRef(workflow, ref, taken))
    .filter((control): control is ComfyWorkflowControl => control !== null)
    .slice(0, COMFY_MAX_CONTROLS);
}

function readControls(
  raw: unknown,
  workflow: unknown,
  nodeMap: Partial<ComfyNodeMap>,
  issue: AddIssue,
): ComfyWorkflowControl[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > COMFY_MAX_CONTROLS) {
    issue('controls', `Show up to ${COMFY_MAX_CONTROLS} inputs in Create.`, 'controls', {
      max: COMFY_MAX_CONTROLS,
    });
    return [];
  }
  const mapped = new Set(Object.values(nodeMap));
  const keys = new Set<string>();
  const refs = new Set<string>();
  const controls: ComfyWorkflowControl[] = [];
  raw.forEach((entry, index) => {
    const field = `controls.${index}`;
    const control = isRecord(entry) ? entry : {};
    const key = typeof control.key === 'string' ? control.key : '';
    const ref = typeof control.ref === 'string' ? control.ref : '';
    const label = typeof control.label === 'string' ? control.label.trim() : '';
    const type = control.type;
    const parsed = parseComfyInputRef(ref);
    if (!COMFY_CONTROL_KEY_PATTERN.test(key) || keys.has(key))
      return issue(
        field,
        'Each input needs its own key of lowercase letters, digits and _.',
        'controlKey',
      );
    if (!parsed)
      return issue(field, 'Use node.input, such as 3.steps.', 'ref', { example: '3.steps' });
    if (mapped.has(ref) || refs.has(ref))
      return issue(field, `${ref} is already set by Studio or another input.`, 'refTaken', { ref });
    if (isSecretInputName(parsed.input))
      return issue(
        field,
        `${parsed.input} looks like a key and cannot be shown in Create.`,
        'controlSecret',
        { input: parsed.input },
      );
    if (!label || label.length > 40)
      return issue(field, 'Enter a label of up to 40 characters.', 'controlLabel');
    if (type !== 'number' && type !== 'text' && type !== 'boolean' && type !== 'choice')
      return issue(field, 'Choose number, text, choice or true/false.', 'controlType');
    let value = control.default;
    if (workflow !== undefined) {
      // The saved workflow is the source of the type and the default.
      const fromWorkflow = comfyControlFromRef(workflow, ref);
      if (!fromWorkflow)
        return issue(field, `${ref} is not a value input of the workflow.`, 'controlInput', {
          ref,
        });
      if (fromWorkflow.type !== (type === 'choice' ? 'text' : type))
        return issue(field, `${ref} holds ${fromWorkflow.type}, not ${type}.`, 'controlMismatch', {
          ref,
        });
      value = fromWorkflow.default;
    }
    const checked = checkControlValue({ type } as ComfyWorkflowControl, value);
    if (checked === undefined)
      return issue(field, 'The default does not match the type.', 'controlDefault');
    keys.add(key);
    refs.add(ref);
    controls.push({ key, ref, label, type, default: checked });
  });
  return controls;
}

function checkControlValue(
  control: Pick<ComfyWorkflowControl, 'type'>,
  value: unknown,
): string | number | boolean | undefined {
  if (control.type === 'number')
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  if (control.type === 'boolean') return typeof value === 'boolean' ? value : undefined;
  if (control.type === 'choice') return isComfyChoice(value) ? value : undefined;
  return typeof value === 'string' && value.length <= COMFY_CONTROL_TEXT_MAX ? value : undefined;
}

/** Checks a run's values against the provider's controls; missing values keep the default. */
export function checkComfyControlValues(
  controls: readonly Pick<ComfyWorkflowControl, 'key' | 'label' | 'type'>[] | undefined,
  values: unknown,
): { ok: true; values: ComfyWorkflowControlValues } | { ok: false; message: string } {
  if (values === undefined || values === null) return { ok: true, values: {} };
  if (!isRecord(values)) return { ok: false, message: 'workflowControls must be an object.' };
  const byKey = new Map((controls ?? []).map((control) => [control.key, control]));
  const checked: ComfyWorkflowControlValues = {};
  for (const [key, value] of Object.entries(values)) {
    const control = byKey.get(key);
    if (!control)
      return {
        ok: false,
        message: byKey.size
          ? `This workflow has no input "${key}". It offers: ${[...byKey.keys()].join(', ')}.`
          : 'This provider shows no workflow inputs.',
      };
    const accepted = checkControlValue(control, value);
    if (accepted === undefined)
      return {
        ok: false,
        message:
          control.type === 'choice'
            ? `${control.label} takes one of this provider’s listed choices.`
            : control.type === 'text'
              ? `${control.label} takes text of up to ${COMFY_CONTROL_TEXT_MAX} characters.`
              : control.type === 'number'
                ? `${control.label} takes a number.`
                : `${control.label} takes true or false.`,
      };
    checked[key] = accepted;
  }
  return { ok: true, values: checked };
}

function readNodeMap(raw: unknown, issue: AddIssue) {
  const nodeMap: Partial<ComfyNodeMap> = {};
  if (!isRecord(raw)) {
    issue('nodeMap.prompt', 'Choose the input that gets the prompt.', 'prompt');
    return nodeMap;
  }
  for (const [field, ref] of Object.entries(raw)) {
    if (!(COMFY_NODE_MAP_FIELDS as readonly string[]).includes(field))
      issue('nodeMap', `Studio does not set "${field}".`, 'field', { field });
    else if (ref === undefined || ref === null || ref === '') continue;
    else if (typeof ref !== 'string' || !parseComfyInputRef(ref))
      issue(`nodeMap.${field}`, 'Use node.input, such as 6.text.', 'ref', { example: '6.text' });
    else nodeMap[field as ComfyNodeMapField] = ref;
  }

  if (Boolean(nodeMap.width) !== Boolean(nodeMap.height))
    issue('nodeMap.height', 'Choose both width and height, or neither.', 'size');
  return nodeMap;
}

/**
 * Parses and checks a descriptor, on save and again on load. A `comfy-workflow` descriptor is
 * also checked against its workflow when the caller has it.
 */
export function validateCustomProviderDescriptor(
  input: unknown,
  options: { workflow?: unknown } = {},
): CustomProviderValidation {
  const issues: CustomProviderIssue[] = [];
  const warnings: CustomProviderIssue[] = [];
  const issue: AddIssue = (...args) => void issues.push(providerIssue(...args));
  // Another JSON file gets one sentence, not a line for each field that it lacks.
  if (!isRecord(input) || (input.schemaVersion === undefined && input.kind === undefined)) {
    issue('', 'This file is not a provider file.', 'notFile');
    return { ok: false, issues };
  }

  if (input.schemaVersion !== CUSTOM_PROVIDER_SCHEMA_VERSION)
    issue('schemaVersion', 'This provider file needs a newer Studio.', 'newer');
  const id = typeof input.id === 'string' ? input.id : '';
  if (!isCustomProviderId(id))
    issue('id', 'The id must be custom.<name> with lowercase letters, digits and dashes.', 'id');
  const kind = input.kind as CustomProviderKind;
  if (!CUSTOM_PROVIDER_KINDS.includes(kind)) issue('kind', 'Choose a supported kind.', 'kind');
  const comfy = kind === 'comfy-workflow';
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 60) issue('label', 'Enter a name of up to 60 characters.', 'name');

  const base = checkCustomProviderUrl(input.baseUrl, 'baseUrl');
  if (base.issue) issues.push(base.issue);
  if (base.warning) warnings.push(base.warning);

  // A workflow is its own model; its jobs record one fixed name.
  const model = comfy
    ? COMFY_WORKFLOW_MODEL
    : typeof input.model === 'string'
      ? input.model.trim()
      : '';
  if (!model || model.length > 200) issue('model', 'Enter the model name.', 'model');
  const rawModels = !comfy && Array.isArray(input.models) ? input.models : [];
  const models = [
    ...new Set(
      [model, ...rawModels]
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
  if (models.length > 20 || models.some((entry) => entry.length > 200))
    issue('models', 'List up to 20 models.', 'models');

  let auth: CustomProviderAuth = { type: 'none' };
  const rawAuth = isRecord(input.auth) ? input.auth : {};
  if (rawAuth.type === 'bearer') auth = { type: 'bearer' };
  else if (rawAuth.type === 'header' && !comfy) {
    const headerName = typeof rawAuth.headerName === 'string' ? rawAuth.headerName.trim() : '';
    if (!HEADER_NAME_PATTERN.test(headerName) || RESERVED_HEADERS.has(headerName.toLowerCase()))
      issue('auth.headerName', 'Enter a header name such as X-API-Key.', 'header');
    auth = { type: 'header', headerName };
  } else if (rawAuth.type !== 'none')
    issue(
      'auth.type',
      comfy ? 'ComfyUI takes a bearer key or none.' : 'Choose how the key is sent.',
      comfy ? 'authComfy' : 'auth',
    );

  const nodeMap = comfy ? readNodeMap(input.nodeMap, issue) : {};
  let workflowOk = false;
  if (comfy && options.workflow !== undefined) {
    const workflowIssue = checkComfyWorkflow(options.workflow);
    if (workflowIssue)
      issues.push({
        field: 'workflow',
        message: workflowIssue,
        text: comfyWorkflowProblemText(workflowIssue),
      });
    else {
      workflowOk = true;
      issues.push(...checkComfyNodeMap(options.workflow, nodeMap));
    }
  }
  let outputNode: string | undefined;
  if (
    comfy &&
    input.outputNode !== undefined &&
    input.outputNode !== null &&
    input.outputNode !== ''
  ) {
    const raw = input.outputNode;
    if (typeof raw !== 'string' || !/^[A-Za-z0-9:_-]{1,64}$/.test(raw))
      issue('outputNode', 'Choose the node whose image Studio keeps.', 'outputNode');
    else if (workflowOk && !isRecord((options.workflow as Record<string, unknown>)[raw]))
      issue('outputNode', `The workflow has no node ${raw}.`, 'noNode', { node: raw });
    else outputNode = raw;
  }
  const modelOutputNode = input.modelOutputNode;
  if (modelOutputNode !== undefined) {
    if (
      !comfy ||
      typeof modelOutputNode !== 'string' ||
      !/^[A-Za-z0-9:_-]{1,64}$/.test(modelOutputNode) ||
      !outputNode ||
      modelOutputNode === outputNode ||
      (workflowOk && !isRecord((options.workflow as Record<string, unknown>)[modelOutputNode]))
    )
      issue(
        'modelOutputNode',
        'Choose distinct preview and GLB output nodes in the ComfyUI workflow.',
        'modelOutput',
      );
    if (!nodeMap.inputImage)
      issue('nodeMap.inputImage', 'Map one image to generate a model.', 'modelImage');
  } else if (comfy && isRecord(input.nodeMap) && !nodeMap.prompt)
    issue('nodeMap.prompt', 'Choose the input that gets the prompt.', 'prompt');
  const controls = comfy
    ? readControls(input.controls, workflowOk ? options.workflow : undefined, nodeMap, issue)
    : [];
  const modelFiles = comfy
    ? readComfyModelRequirements(input.modelFiles, {
        workflow: workflowOk ? options.workflow : undefined,
        // Only a server-checked choice may override a pinned model for a single run.
        taken: new Set([
          ...Object.values(nodeMap),
          ...controls.filter((control) => control.type !== 'choice').map((control) => control.ref),
        ]),
      })
    : { requirements: [], issues: [] };
  for (const { field, message } of modelFiles.issues)
    // The detail names fields of the file, so it stays as it is.
    issue(field, message, 'modelFile', {
      file: Number(field.split('.')[1] ?? 0) + 1,
      detailStart: 0,
    });
  const requires = comfy ? readRequirements(input.requires, issue) : undefined;
  const origin = comfy ? readOrigin(input.origin, issue) : undefined;
  const sized = !comfy || Boolean(nodeMap.width && nodeMap.height);

  // The GLB mapping selects model generation. Other image inputs select editing.
  const rawTasks = comfy
    ? [modelOutputNode ? 'model_generate' : nodeMap.inputImage ? 'image_edit' : 'image_generation']
    : Array.isArray(input.tasks)
      ? input.tasks
      : [];
  const tasks = CUSTOM_PROVIDER_TASKS.filter((task) => rawTasks.includes(task));
  if (
    (!comfy && tasks.includes('model_generate')) ||
    tasks.length === 0 ||
    tasks.length !== new Set(rawTasks).size
  )
    issue('tasks', 'Choose image generation, image editing or both.', 'tasks');

  const caps = isRecord(input.capabilities) ? input.capabilities : {};
  const maxOutputCount = intIn(caps.maxOutputCount ?? 1, 1, 10);
  if (modelOutputNode && maxOutputCount !== 1)
    issue('capabilities.maxOutputCount', 'A model has one preview.', 'onePreview');
  if (maxOutputCount === null)
    issue('capabilities.maxOutputCount', 'Use 1 to 10 images.', 'outputCount');
  const maxInputImages = comfy
    ? nodeMap.inputImage
      ? 1
      : 0
    : intIn(caps.maxInputImages ?? 0, 0, 16);
  if (maxInputImages === null)
    issue('capabilities.maxInputImages', 'Use 0 to 16 images.', 'inputCount');
  if (tasks.includes('image_edit') && maxInputImages === 0)
    issue(
      'capabilities.maxInputImages',
      'Image editing needs at least one input image.',
      'editInput',
    );
  // Without a mapped width and height the workflow keeps its own size.
  const rawSizes = sized && Array.isArray(caps.imageSizes) ? caps.imageSizes : ['1K'];
  const imageSizes = CUSTOM_PROVIDER_IMAGE_SIZES.filter((size) => rawSizes.includes(size));
  if (imageSizes.length === 0 || imageSizes.length !== new Set(rawSizes).size)
    issue('capabilities.imageSizes', 'Choose sizes from 512px, 1K, 2K and 4K.', 'sizes');
  const rawRatios = sized && Array.isArray(caps.aspectRatios) ? caps.aspectRatios : ['1:1'];
  const aspectRatios = CUSTOM_PROVIDER_ASPECT_RATIOS.filter((ratio) => rawRatios.includes(ratio));
  if (aspectRatios.length === 0 || aspectRatios.length !== new Set(rawRatios).size)
    issue('capabilities.aspectRatios', 'Choose supported aspect ratios.', 'ratios');
  const rawFeatures = caps.features ?? [];
  const features = CUSTOM_PROVIDER_FEATURES.filter(
    (feature) => Array.isArray(rawFeatures) && rawFeatures.includes(feature),
  );
  if (!Array.isArray(rawFeatures) || features.length !== new Set(rawFeatures).size)
    issue(
      'capabilities.features',
      `Choose features from ${CUSTOM_PROVIDER_FEATURES.join(', ')}.`,
      'features',
      { list: CUSTOM_PROVIDER_FEATURES.join(', ') },
    );

  const request = isRecord(input.request) ? input.request : {};
  const sizeMode = request.sizeMode ?? 'pixels';
  if (sizeMode !== 'pixels' && sizeMode !== 'none')
    issue('request.sizeMode', 'Send the size in pixels or not at all.', 'sizeMode');
  const responseFormat = request.responseFormat ?? 'b64_json';
  if (responseFormat !== 'b64_json' && responseFormat !== 'url')
    issue('request.responseFormat', 'Ask for b64_json or url images.', 'responseFormat');
  const extraInput: Record<string, string | number | boolean> = {};
  const rawExtra = comfy ? {} : (request.extraInput ?? {});
  if (!isRecord(rawExtra)) issue('request.extraInput', 'Extra input must be an object.', 'extra');
  else {
    for (const [key, value] of Object.entries(rawExtra)) {
      if ((OPENAI_IMAGES_RESERVED_INPUT as readonly string[]).includes(key))
        issue('request.extraInput', `Studio sets "${key}" itself.`, 'extraReserved', { key });
      else if (
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))
      )
        extraInput[key] = value;
      else
        issue(
          'request.extraInput',
          `"${key}" must be text, a number or true/false.`,
          'extraValue',
          { key },
        );
    }
    if (utf8Length(JSON.stringify(extraInput)) > MAX_EXTRA_INPUT_BYTES)
      issue('request.extraInput', 'Extra input is limited to 4 KB.', 'extraSize');
  }

  let cost: CustomProviderDescriptor['cost'];
  if (input.cost !== undefined && input.cost !== null) {
    const rawCost = isRecord(input.cost) ? input.cost : {};
    const perImage = rawCost.perImage;
    const currency = typeof rawCost.currency === 'string' ? rawCost.currency.trim() : '';
    if (typeof perImage !== 'number' || !(perImage >= 0 && perImage <= 1000))
      issue('cost.perImage', 'Enter a price per image from 0 to 1000.', 'price');
    if (!/^[A-Z]{3}$/.test(currency))
      issue('cost.currency', 'Use a currency code such as USD.', 'currency');
    cost = { perImage: Number(perImage), currency };
  }

  const limits = isRecord(input.limits) ? input.limits : {};
  const concurrency = intIn(limits.concurrency ?? 1, 1, 4);
  if (concurrency === null)
    issue('limits.concurrency', 'Run 1 to 4 jobs at a time.', 'concurrency');
  const timeoutSeconds = intIn(limits.timeoutSeconds ?? 180, 10, 1800);
  if (timeoutSeconds === null) issue('limits.timeoutSeconds', 'Use 10 to 1800 seconds.', 'timeout');

  if (issues.length > 0) return { ok: false, issues };
  const common = {
    schemaVersion: 1 as const,
    id,
    label,
    baseUrl: base.url!,
    model,
    models,
    auth,
    tasks,
    capabilities: {
      maxInputImages: maxInputImages!,
      maxOutputCount: maxOutputCount!,
      imageSizes,
      aspectRatios,
      negativePrompt: comfy ? Boolean(nodeMap.negativePrompt) : caps.negativePrompt === true,
      transparentBackground: !comfy && caps.transparentBackground === true,
      ...(features.length ? { features } : {}),
    },
    ...(cost ? { cost } : {}),
    limits: { concurrency: concurrency!, timeoutSeconds: timeoutSeconds! },
  };
  return {
    ok: true,
    warnings,
    descriptor: comfy
      ? {
          ...common,
          kind: 'comfy-workflow',
          nodeMap: nodeMap as ComfyNodeMap,
          ...(outputNode ? { outputNode } : {}),
          ...(typeof modelOutputNode === 'string' ? { modelOutputNode } : {}),
          ...(controls.length ? { controls } : {}),
          ...(modelFiles.requirements.length ? { modelFiles: modelFiles.requirements } : {}),
          ...(requires ? { requires } : {}),
          ...(origin ? { origin } : {}),
        }
      : {
          ...common,
          kind: 'openai-images',
          request: {
            sizeMode: sizeMode as 'pixels' | 'none',
            responseFormat: responseFormat as 'b64_json' | 'url',
            extraInput,
          },
        },
  };
}

/** The host Studio shows for a descriptor; never the path, which can identify an account. */
export function customProviderHost(descriptor: Pick<CustomProviderDescriptor, 'baseUrl'>) {
  try {
    return parseUrl(descriptor.baseUrl).host;
  } catch {
    return null;
  }
}

/** A saved custom provider: its descriptor and what Studio learned from running it. */
export interface CustomProviderRecord {
  descriptor: CustomProviderDescriptor;
  createdAt: string;
  updatedAt: string;
  /** Finish time of the last job that saved an image; null until one did. */
  lastSuccessAt: string | null;
}

/** Projects a custom provider into the manifest that the rest of Studio reads. */
export function customProviderManifest(record: CustomProviderRecord): ProviderManifest {
  const { descriptor } = record;
  const { capabilities } = descriptor;
  const comfy = descriptor.kind === 'comfy-workflow';
  // A workflow without a mapped width and height keeps its own size.
  const sized = !comfy || Boolean(descriptor.nodeMap.width && descriptor.nodeMap.height);
  const controls: ComposerControlId[] = sized ? ['ratio'] : [];
  if (capabilities.maxOutputCount > 1) controls.push('count');
  if (sized && capabilities.imageSizes.length > 1) controls.push('size');
  if (capabilities.negativePrompt) controls.push('negative');
  if (capabilities.transparentBackground) controls.push('background');
  if (comfy && descriptor.controls?.length) controls.push('workflow');
  const requiresSecret = descriptor.auth.type !== 'none';
  const host = customProviderHost(descriptor) ?? descriptor.baseUrl;
  return {
    id: descriptor.id,
    origin: 'custom',
    label: descriptor.label,
    shortLabel: descriptor.label,
    compactLabel: descriptor.label,
    runtimeKind: comfy ? 'local_workflow' : 'hosted_api',
    auth: requiresSecret ? { apiKey: true } : {},
    requiresSecret,
    requiresLocalRuntime: false,
    facts: {
      maxInputImages:
        descriptor.tasks.includes('image_edit') || descriptor.tasks.includes('model_generate')
          ? capabilities.maxInputImages
          : 0,
      maxOutputCount: capabilities.maxOutputCount,
      supportsTransparentBackground: capabilities.transparentBackground,
      imageSizes: capabilities.imageSizes,
      controls,
      features: descriptor.tasks.includes('model_generate')
        ? [...(capabilities.features ?? []), 'model_output']
        : (capabilities.features ?? []),
    },
    readiness: {
      activeDetail: comfy ? `ComfyUI workflow at ${host}.` : `Custom provider at ${host}.`,
      plannedDetail: comfy ? `ComfyUI workflow at ${host}.` : `Custom provider at ${host}.`,
      missingDetail: `Add an API key for ${descriptor.label} in Studio Settings.`,
      texts: {
        active: serverText(comfy ? 'detail.customComfy.ready' : 'detail.custom.ready', { host }),
        planned: serverText(comfy ? 'detail.customComfy.ready' : 'detail.custom.ready', { host }),
        missing: serverText('detail.custom.missing', { label: descriptor.label }),
      },
    },
    tested: record.lastSuccessAt !== null,
    ...(comfy && descriptor.controls?.length
      ? { workflowControls: descriptor.controls.map(({ ref: _ref, ...spec }) => spec) }
      : {}),
    order: null,
    reportsUsage: false,
    ui: {
      settings: {
        kind: 'fields',
        fields: {
          model: { source: 'text', defaultFrom: 'provider', suggestions: descriptor.models },
          // A ComfyUI workflow has no reasoning setting.
          reasoning: comfy ? false : [],
          serviceTier: null,
        },
      },
      composer: 'other',
    },
  };
}

const LONG_EDGE: Record<StudioImageSize, number> = {
  '512px': 512,
  '1K': 1024,
  '2K': 2048,
  '4K': 4096,
  '8K': 8192,
};

/** `WIDTHxHEIGHT` for `sizeMode: 'pixels'`: the long edge from the size, rounded to 64. */
export function customProviderPixelSize(
  aspectRatio: string | null | undefined,
  imageSize: StudioImageSize | null | undefined,
) {
  const [w, h] = (aspectRatio ?? '1:1').split(':').map(Number);
  const ratioW = w && h ? w : 1;
  const ratioH = w && h ? h : 1;
  const longEdge = LONG_EDGE[imageSize ?? '1K'] ?? 1024;
  const round = (value: number) => Math.max(64, Math.round(value / 64) * 64);
  return ratioW >= ratioH
    ? `${longEdge}x${round((longEdge * ratioH) / ratioW)}`
    : `${round((longEdge * ratioW) / ratioH)}x${longEdge}`;
}
