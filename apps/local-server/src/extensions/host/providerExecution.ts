import { randomBytes } from 'node:crypto';
import {
  EXTENSION_PROVIDER_IMAGE_BYTES,
  type HostToChildMessage,
} from '../../../../../packages/shared/src/extensionApi/protocol';
import type {
  ExtensionProviderDescriptor,
  ExtensionProviderInput,
} from '../../../../../packages/shared/src/extensionApi/providers';
import { checkGlb, MODEL_MAX_BYTES, type GlbRejection } from '../../models/glbCheck';
import { sniffImageExtension } from '../../metadataEmbedder';
import { authoringSharp } from '../../sharpAuthoringAdapter';
import type { createCredentialBroker, ProviderExecution } from './credentialBroker';

type Broker = ReturnType<typeof createCredentialBroker>;

export interface ProviderInvocation {
  scope: ProviderExecution;
  descriptor: ExtensionProviderDescriptor;
  /** Only the worker compiles input and attaches this job's authorized references. */
  input: ExtensionProviderInput;
  broker: Broker;
}

function refused(): never {
  throw new Error('Provider execution refused.');
}

/** Do not serialize a job, source spec, internal paths or the backing buffer of a reference. */
function project({ input, descriptor, scope }: ProviderInvocation): ExtensionProviderInput {
  const { facts } = descriptor;
  if (
    descriptor.id !== scope.provider.id ||
    input.references.length > facts.maxInputImages ||
    (input.task === 'model_generate' &&
      (!facts.features.includes('model_output') || input.references.length !== 1)) ||
    (input.imageSize && !facts.imageSizes.some((size) => size === input.imageSize)) ||
    (input.background === 'transparent' && !facts.supportsTransparentBackground)
  )
    return refused();
  let remaining = 2 * EXTENSION_PROVIDER_IMAGE_BYTES;
  const references = input.references.map(({ bytes, mimeType }) => {
    if (
      !(bytes instanceof Uint8Array) ||
      bytes.length > EXTENSION_PROVIDER_IMAGE_BYTES ||
      bytes.length > remaining
    )
      return refused();
    const format = sniffImageExtension(
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
    if (!format || mimeType !== (format === '.jpg' ? 'image/jpeg' : 'image/' + format.slice(1)))
      return refused();
    remaining -= bytes.length;
    return { bytes: new Uint8Array(bytes), mimeType };
  });
  return {
    task: input.task,
    prompt: input.prompt,
    model: input.model,
    references,
    negativePrompt: facts.controls.includes('negative') ? input.negativePrompt : undefined,
    aspectRatio: facts.controls.includes('ratio') ? input.aspectRatio : undefined,
    imageSize: facts.controls.includes('size') ? input.imageSize : undefined,
    background: facts.controls.includes('background') ? input.background : undefined,
  };
}

async function validateImage(bytes: unknown) {
  if (!(bytes instanceof Uint8Array) || bytes.length > EXTENSION_PROVIDER_IMAGE_BYTES)
    return refused();
  const buffer = Buffer.from(bytes);
  const format = sniffImageExtension(buffer);
  if (!format) return refused();
  // libvips can expose only the first frame of APNG. Detect its animation control chunk.
  if (format === '.png') {
    for (let offset = 8; offset + 12 <= buffer.length; offset += buffer.readUInt32BE(offset) + 12) {
      const type = buffer.toString('ascii', offset + 4, offset + 8);
      if (type === 'acTL') return refused();
      if (type === 'IDAT') break;
    }
  }
  const image = authoringSharp(buffer, { limitInputPixels: 64 * 1024 * 1024, failOn: 'warning' });
  const meta = await image.metadata();
  if ((meta.pages ?? 1) !== 1 || meta.width > 8192 || meta.height > 8192) return refused();
  await image.resize(1, 1).raw().toBuffer();
  return buffer;
}

export interface ProviderResult {
  image: Buffer;
  model?: Uint8Array;
  modelRejection?: GlbRejection;
}

async function validate(
  value: unknown,
  task: ExtensionProviderInput['task'],
): Promise<ProviderResult> {
  if (!value || typeof value !== 'object' || !('image' in value)) return refused();
  const image = await validateImage(value.image);
  if (!('model' in value)) return { image };
  const model = value.model;
  if (
    task !== 'model_generate' ||
    !model ||
    typeof model !== 'object' ||
    !('format' in model) ||
    model.format !== 'glb' ||
    !('bytes' in model) ||
    !(model.bytes instanceof Uint8Array) ||
    model.bytes.byteLength > MODEL_MAX_BYTES
  )
    return refused();
  const checked = checkGlb(model.bytes);
  // Only the bounded reason crosses into the job log. No rejected bytes reach disk.
  return checked.ok ? { image, model: model.bytes } : { image, modelRejection: checked.reason };
}

/** A child can serve several jobs. Only its current, unguessable call id grants broker access. */
export function createProviderChannel(host: {
  id: string;
  permissions: readonly string[];
  enabled: () => boolean;
  ready: () => Promise<unknown>;
  send: (message: HostToChildMessage) => void;
}) {
  const active = new Map<
    string,
    {
      cancel: () => void;
      credentials?: ReturnType<Broker>;
      complete?: (value: unknown) => void;
    }
  >();
  return {
    busy: () => active.size > 0,
    stop() {
      for (const execution of active.values()) execution.cancel();
    },
    result(callId: string, value: unknown) {
      active.get(callId)?.complete?.(value);
    },
    async credential(method: 'credentials.status' | 'credentials.fetch', args: unknown[]) {
      const [callId, slot, request] = args;
      const credentials = typeof callId === 'string' && active.get(callId)?.credentials;
      if (!credentials) return refused();
      return method === 'credentials.fetch'
        ? credentials.fetch(slot, request)
        : credentials.status(slot);
    },
    async execute(invocation: ProviderInvocation) {
      const { scope, broker } = invocation;
      const callId = randomBytes(24).toString('base64url');
      const controller = new AbortController();
      const brokerLifetime = new AbortController();
      const signal = AbortSignal.any([
        scope.signal,
        controller.signal,
        AbortSignal.timeout(120_000),
      ]);
      const current = () => !signal.aborted && host.enabled() && scope.isCurrent(scope.job);
      if (
        scope.extensionId !== host.id ||
        !scope.provider.id.startsWith(host.id + '/') ||
        scope.job.providerId !== scope.provider.id ||
        !['providers.contribute', 'credentials.broker'].every(
          (p) =>
            host.permissions.includes(p) &&
            scope.permissions.some((permission) => permission === p),
        ) ||
        !current()
      )
        return refused();
      const input = project(invocation);
      const interrupted = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Provider execution stopped.')), {
          once: true,
        });
      });
      const cancel = () => controller.abort();
      active.set(callId, { cancel });
      let dispatched = false;
      try {
        await Promise.race([host.ready(), interrupted]);
        if (!current()) return refused();
        const reply = new Promise<unknown>((complete) => {
          active.set(callId, {
            cancel,
            complete: (value) => {
              // No late requests from this call, even while Studio validates the image.
              active.set(callId, { cancel });
              brokerLifetime.abort();
              complete(value);
            },
            credentials: broker({
              ...scope,
              signal: AbortSignal.any([signal, brokerLifetime.signal]),
              isCurrent: current,
            }),
          });
          dispatched = true;
          host.send({ type: 'provider.execute', callId, providerId: scope.provider.id, input });
        });
        const value = await Promise.race([reply, interrupted]);
        dispatched = false;
        if (!current()) return refused();
        const result = await Promise.race([validate(value, input.task), interrupted]);
        if (!current()) return refused();
        return result;
      } catch {
        return refused();
      } finally {
        active.delete(callId);
        if (dispatched) host.send({ type: 'provider.cancel', callId });
        cancel();
      }
    },
  };
}
