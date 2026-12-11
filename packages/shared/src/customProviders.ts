/**
 * Custom providers (ADR 0017, level 2): a descriptor the user creates in Settings. It holds no
 * code and no secret; Studio runs it with the executor of its kind.
 */
import type { ComposerControlId, StudioImageSize } from './providerCapabilities';
import type { ProviderManifest } from './providers/manifest';

export const CUSTOM_PROVIDER_SCHEMA_VERSION = 1;
export const CUSTOM_PROVIDER_ID_PREFIX = 'custom.';
export const CUSTOM_PROVIDER_KINDS = ['openai-images'] as const;
export type CustomProviderKind = (typeof CUSTOM_PROVIDER_KINDS)[number];

export const CUSTOM_PROVIDER_TASKS = ['image_generation', 'image_edit'] as const;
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
}

export interface CustomProviderDescriptor {
  schemaVersion: 1;
  id: string;
  kind: CustomProviderKind;
  label: string;
  baseUrl: string;
  model: string;
  models: string[];
  auth: CustomProviderAuth;
  tasks: CustomProviderTask[];
  capabilities: CustomProviderCapabilities;
  request: {
    sizeMode: 'pixels' | 'none';
    responseFormat: 'b64_json' | 'url';
    extraInput: Record<string, string | number | boolean>;
  };
  cost?: { perImage: number; currency: string };
  limits: { concurrency: number; timeoutSeconds: number };
}

export interface CustomProviderIssue {
  field: string;
  message: string;
}

export type CustomProviderValidation =
  | { ok: true; descriptor: CustomProviderDescriptor; warnings: CustomProviderIssue[] }
  | { ok: false; issues: CustomProviderIssue[] };

/** The parts of a WHATWG URL this module reads. Shared code has no DOM types, so it asks the runtime. */
interface ParsedUrl {
  protocol: string;
  hostname: string;
  host: string;
  username: string;
  password: string;
  search: string;
  hash: string;
  toString(): string;
}

function parseUrl(raw: string): ParsedUrl {
  const Url = (globalThis as unknown as { URL: new (input: string) => ParsedUrl }).URL;
  return new Url(raw);
}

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
  const fail = (message: string) => ({ url: null, issue: { field, message }, warning: null });
  if (typeof raw !== 'string' || !raw.trim()) return fail('Enter the server address.');
  let url: ParsedUrl;
  try {
    url = parseUrl(raw.trim());
  } catch {
    return fail('Enter a full address such as https://api.example.com/v1.');
  }
  if (url.username || url.password) return fail('The address cannot hold a user name or key.');
  if (url.search || url.hash) return fail('The address cannot have a query or a # part.');
  let warning: CustomProviderIssue | null = null;
  if (url.protocol === 'http:') {
    if (isPrivateLanHost(url.hostname)) {
      warning = {
        field,
        message: 'This address is on your local network and is not encrypted.',
      };
    } else if (!isLoopbackHost(url.hostname)) {
      return fail('Use https://, or http:// only for this computer or your local network.');
    }
  } else if (url.protocol !== 'https:') {
    return fail('Use an https:// or http:// address.');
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

/** Parses and checks a descriptor, on save and again on load. */
export function validateCustomProviderDescriptor(input: unknown): CustomProviderValidation {
  const issues: CustomProviderIssue[] = [];
  const warnings: CustomProviderIssue[] = [];
  const issue = (field: string, message: string) => issues.push({ field, message });
  if (!isRecord(input)) return { ok: false, issues: [{ field: '', message: 'Invalid provider.' }] };

  if (input.schemaVersion !== CUSTOM_PROVIDER_SCHEMA_VERSION)
    issue('schemaVersion', 'This provider file needs a newer Studio.');
  const id = typeof input.id === 'string' ? input.id : '';
  if (!isCustomProviderId(id))
    issue('id', 'The id must be custom.<name> with lowercase letters, digits and dashes.');
  const kind = input.kind as CustomProviderKind;
  if (!CUSTOM_PROVIDER_KINDS.includes(kind)) issue('kind', 'Choose a supported kind.');
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 60) issue('label', 'Enter a name of up to 60 characters.');

  const base = checkCustomProviderUrl(input.baseUrl, 'baseUrl');
  if (base.issue) issues.push(base.issue);
  if (base.warning) warnings.push(base.warning);

  const model = typeof input.model === 'string' ? input.model.trim() : '';
  if (!model || model.length > 200) issue('model', 'Enter the model name.');
  const rawModels = Array.isArray(input.models) ? input.models : [];
  const models = [
    ...new Set(
      [model, ...rawModels]
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
  if (models.length > 20 || models.some((entry) => entry.length > 200))
    issue('models', 'List up to 20 models.');

  let auth: CustomProviderAuth = { type: 'none' };
  const rawAuth = isRecord(input.auth) ? input.auth : {};
  if (rawAuth.type === 'bearer') auth = { type: 'bearer' };
  else if (rawAuth.type === 'header') {
    const headerName = typeof rawAuth.headerName === 'string' ? rawAuth.headerName.trim() : '';
    if (!HEADER_NAME_PATTERN.test(headerName) || RESERVED_HEADERS.has(headerName.toLowerCase()))
      issue('auth.headerName', 'Enter a header name such as X-API-Key.');
    auth = { type: 'header', headerName };
  } else if (rawAuth.type !== 'none') issue('auth.type', 'Choose how the key is sent.');

  const rawTasks = Array.isArray(input.tasks) ? input.tasks : [];
  const tasks = CUSTOM_PROVIDER_TASKS.filter((task) => rawTasks.includes(task));
  if (tasks.length === 0 || tasks.length !== new Set(rawTasks).size)
    issue('tasks', 'Choose image generation, image editing or both.');

  const caps = isRecord(input.capabilities) ? input.capabilities : {};
  const maxOutputCount = intIn(caps.maxOutputCount ?? 1, 1, 10);
  if (maxOutputCount === null) issue('capabilities.maxOutputCount', 'Use 1 to 10 images.');
  const maxInputImages = intIn(caps.maxInputImages ?? 0, 0, 16);
  if (maxInputImages === null) issue('capabilities.maxInputImages', 'Use 0 to 16 images.');
  if (tasks.includes('image_edit') && maxInputImages === 0)
    issue('capabilities.maxInputImages', 'Image editing needs at least one input image.');
  const rawSizes = Array.isArray(caps.imageSizes) ? caps.imageSizes : ['1K'];
  const imageSizes = CUSTOM_PROVIDER_IMAGE_SIZES.filter((size) => rawSizes.includes(size));
  if (imageSizes.length === 0 || imageSizes.length !== new Set(rawSizes).size)
    issue('capabilities.imageSizes', 'Choose sizes from 512px, 1K, 2K and 4K.');
  const rawRatios = Array.isArray(caps.aspectRatios) ? caps.aspectRatios : ['1:1'];
  const aspectRatios = CUSTOM_PROVIDER_ASPECT_RATIOS.filter((ratio) => rawRatios.includes(ratio));
  if (aspectRatios.length === 0 || aspectRatios.length !== new Set(rawRatios).size)
    issue('capabilities.aspectRatios', 'Choose supported aspect ratios.');

  const request = isRecord(input.request) ? input.request : {};
  const sizeMode = request.sizeMode ?? 'pixels';
  if (sizeMode !== 'pixels' && sizeMode !== 'none')
    issue('request.sizeMode', 'Send the size in pixels or not at all.');
  const responseFormat = request.responseFormat ?? 'b64_json';
  if (responseFormat !== 'b64_json' && responseFormat !== 'url')
    issue('request.responseFormat', 'Ask for b64_json or url images.');
  const extraInput: Record<string, string | number | boolean> = {};
  const rawExtra = request.extraInput ?? {};
  if (!isRecord(rawExtra)) issue('request.extraInput', 'Extra input must be an object.');
  else {
    for (const [key, value] of Object.entries(rawExtra)) {
      if ((OPENAI_IMAGES_RESERVED_INPUT as readonly string[]).includes(key))
        issue('request.extraInput', `Studio sets "${key}" itself.`);
      else if (
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))
      )
        extraInput[key] = value;
      else issue('request.extraInput', `"${key}" must be text, a number or true/false.`);
    }
    if (utf8Length(JSON.stringify(extraInput)) > MAX_EXTRA_INPUT_BYTES)
      issue('request.extraInput', 'Extra input is limited to 4 KB.');
  }

  let cost: CustomProviderDescriptor['cost'];
  if (input.cost !== undefined && input.cost !== null) {
    const rawCost = isRecord(input.cost) ? input.cost : {};
    const perImage = rawCost.perImage;
    const currency = typeof rawCost.currency === 'string' ? rawCost.currency.trim() : '';
    if (typeof perImage !== 'number' || !(perImage >= 0 && perImage <= 1000))
      issue('cost.perImage', 'Enter a price per image from 0 to 1000.');
    if (!/^[A-Z]{3}$/.test(currency)) issue('cost.currency', 'Use a currency code such as USD.');
    cost = { perImage: Number(perImage), currency };
  }

  const limits = isRecord(input.limits) ? input.limits : {};
  const concurrency = intIn(limits.concurrency ?? 1, 1, 4);
  if (concurrency === null) issue('limits.concurrency', 'Run 1 to 4 jobs at a time.');
  const timeoutSeconds = intIn(limits.timeoutSeconds ?? 180, 10, 1800);
  if (timeoutSeconds === null) issue('limits.timeoutSeconds', 'Use 10 to 1800 seconds.');

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    warnings,
    descriptor: {
      schemaVersion: 1,
      id,
      kind,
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
        negativePrompt: caps.negativePrompt === true,
        transparentBackground: caps.transparentBackground === true,
      },
      request: {
        sizeMode: sizeMode as 'pixels' | 'none',
        responseFormat: responseFormat as 'b64_json' | 'url',
        extraInput,
      },
      ...(cost ? { cost } : {}),
      limits: { concurrency: concurrency!, timeoutSeconds: timeoutSeconds! },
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
  const controls: ComposerControlId[] = ['ratio'];
  if (capabilities.maxOutputCount > 1) controls.push('count');
  if (capabilities.imageSizes.length > 1) controls.push('size');
  if (capabilities.negativePrompt) controls.push('negative');
  if (capabilities.transparentBackground) controls.push('background');
  const requiresSecret = descriptor.auth.type !== 'none';
  const host = customProviderHost(descriptor) ?? descriptor.baseUrl;
  return {
    id: descriptor.id,
    origin: 'custom',
    label: descriptor.label,
    shortLabel: descriptor.label,
    compactLabel: descriptor.label,
    runtimeKind: 'hosted_api',
    auth: requiresSecret ? { apiKey: true } : {},
    requiresSecret,
    requiresLocalRuntime: false,
    facts: {
      maxInputImages: descriptor.tasks.includes('image_edit') ? capabilities.maxInputImages : 0,
      maxOutputCount: capabilities.maxOutputCount,
      supportsTransparentBackground: capabilities.transparentBackground,
      imageSizes: capabilities.imageSizes,
      controls,
    },
    readiness: {
      activeDetail: `Custom provider at ${host}.`,
      plannedDetail: `Custom provider at ${host}.`,
      missingDetail: `Add an API key for ${descriptor.label} in Studio Settings.`,
    },
    tested: record.lastSuccessAt !== null,
    order: null,
    reportsUsage: false,
    ui: {
      settings: {
        kind: 'fields',
        fields: {
          model: { source: 'text', defaultFrom: 'provider', suggestions: descriptor.models },
          reasoning: [],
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
