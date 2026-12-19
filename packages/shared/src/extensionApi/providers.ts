import { z } from 'zod';
import type { GenerationTaskKind } from '../generationContracts';
import { PROVIDER_FEATURES, type ProviderManifest } from '../providers/manifest';

const unique = <T>(items: T[]) => new Set(items).size === items.length;

// v1 has no wildcard, port or address literals. Resolution and address checks belong to
// the broker at request time. Keeping paths literal avoids ambiguous escaped separators.
function exactHost(host: string) {
  const labels = host.split('.');
  return (
    labels.length > 1 &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
    /^[a-z]{2,63}$/.test(labels.at(-1)!) &&
    !host.endsWith('.localhost') &&
    !host.endsWith('.local')
  );
}

const slot = z.strictObject({
  slot: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/),
  labelKey: z
    .string()
    .max(128)
    .regex(/^ext\.[a-zA-Z0-9_.-]+$/),
  hosts: z.array(z.string().max(253).refine(exactHost)).min(1).max(8).refine(unique),
  pathPrefixes: z
    .array(
      z
        .string()
        .max(256)
        .regex(/^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.~-]*\/)+$/),
    )
    .min(1)
    .max(8)
    .refine(unique),
  methods: z
    .array(z.enum(['GET', 'POST']))
    .min(1)
    .max(2)
    .refine(unique),
  inject: z.union([
    z.strictObject({ header: z.literal('Authorization'), format: z.literal('Bearer {secret}') }),
    z.strictObject({ header: z.literal('x-api-key'), format: z.literal('{secret}') }),
  ]),
});

const contribution = z.strictObject({
  id: z.string().max(160),
  manifest: z.string().regex(/^providers\/[a-z][a-z0-9-]{0,62}\.json$/),
  credentials: z
    .array(slot)
    .min(1)
    .max(4)
    .refine((slots) => unique(slots.map((s) => s.slot))),
});

export type CodeExtensionProvider = z.infer<typeof contribution>;

/** One worker-authorized image. The host projects only the fields needed by this provider. */
export interface ExtensionProviderInput {
  task: GenerationTaskKind;
  prompt: string;
  negativePrompt?: string;
  model?: string;
  aspectRatio?: string;
  imageSize?: string;
  background?: string;
  references: { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; bytes: Uint8Array }[];
}

/** The AbortSignal operations available to a handler. The shared package has no DOM dependency. */
export interface ExtensionProviderSignal {
  readonly aborted: boolean;
  throwIfAborted(): void;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

/** API 1.28.0. Only model_generate with model_output can attach one self-contained GLB. */
export interface ExtensionProviderResult {
  image: Uint8Array;
  model?: { format: 'glb'; bytes: Uint8Array };
}

export interface ExtensionProviderDefinition {
  /** Return one static PNG, JPEG or WebP. Use the broker for any download. */
  execute(
    input: ExtensionProviderInput,
    signal: ExtensionProviderSignal,
  ): Promise<Uint8Array | ExtensionProviderResult>;
}

export interface ExtensionCredentialsApi {
  /** Both methods are scoped to the active provider invocation. */
  status(slot: string): Promise<{ configured: boolean; hint: string | null }>;
  fetch(
    slot: string,
    request: {
      method: 'GET' | 'POST';
      url: string;
      headers?: Record<string, string>;
      body?: string | Uint8Array;
    },
  ): Promise<{ status: number; headers: { 'content-type'?: string }; body: Uint8Array }>;
}

export function parseProviderContributions(extensionId: string, value: unknown) {
  const result = z.array(contribution).min(1).max(4).safeParse(value);
  if (!result.success) return null;
  const providers = result.data;
  const prefix = extensionId + '/';
  if (
    !providers.every(
      ({ id }) => id.startsWith(prefix) && /^[a-z][a-z0-9-]{0,62}$/.test(id.slice(prefix.length)),
    ) ||
    !unique(providers.map(({ id }) => id)) ||
    !unique(providers.map(({ manifest }) => manifest))
  )
    return null;
  return providers;
}

/** The static subset an extension may describe. Studio owns runtime, trust, auth and UI. */
export type ExtensionProviderDescriptor = Pick<
  ProviderManifest,
  'label' | 'shortLabel' | 'compactLabel' | 'facts'
> & {
  id: string;
  origin: 'extension';
};

const label = z
  .string()
  .min(1)
  .max(80)
  .refine((text) => text.trim() === text && !/[\p{Cc}\p{Cf}]/u.test(text));
const descriptor = z.strictObject({
  id: z.string(),
  origin: z.literal('extension'),
  label,
  shortLabel: label,
  compactLabel: label,
  facts: z.strictObject({
    maxInputImages: z.int().min(0).max(10),
    maxOutputCount: z.int().min(1).max(10),
    supportsTransparentBackground: z.boolean(),
    imageSizes: z
      .array(z.enum(['512px', '1K', '2K', '4K', '8K']))
      .min(1)
      .refine(unique),
    controls: z.array(z.enum(['ratio', 'count', 'background', 'size', 'negative'])).refine(unique),
    features: z.array(z.enum(PROVIDER_FEATURES)).refine(unique),
  }),
});

export function parseExtensionProviderDescriptor(
  id: string,
  value: unknown,
): ExtensionProviderDescriptor | null {
  const result = descriptor.safeParse(value);
  return result.success && result.data.id === id ? result.data : null;
}

export type ExtensionProviderReview =
  | { status: 'unverified' | 'invalid' }
  | {
      status: 'review';
      approvalId: string;
      providers: {
        descriptor: ExtensionProviderDescriptor;
        credentials: CodeExtensionProvider['credentials'];
      }[];
    };
