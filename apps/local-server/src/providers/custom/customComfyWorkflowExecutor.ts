import { createHash, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { Effect } from 'effect';
import {
  checkComfyNodeMap,
  checkComfyWorkflow,
  customProviderPixelSize,
  parseComfyInputRef,
  type ComfyNodeMapField,
  type ComfyWorkflowProviderDescriptor,
} from '../../../../../packages/shared/src/customProviders';
import type { StudioImageSize } from '../../../../../packages/shared/src/providerCapabilities';
import { PROVIDER_API_KEY_SLOT } from '../../../../../packages/shared/src/providerSecrets';
import {
  createComfyWorkflowExecutor,
  type ComfyExecutionTarget,
  type CreateComfyExecutorOptions,
} from '../comfy/comfyExecutor';
import { comfyEndpoint, requestComfyJson } from '../comfy/comfyRuntime';
import type {
  ExternalProviderExecutionContext,
  ExternalProviderExecutor,
} from '../externalProvider';
import type { ComfyWorkflowCompiledInput } from '../externalProviderInputs';
import { isRecord, type ExternalProviderFetch } from '../externalProviderResults';
import { providerOperation } from '../providerEffect';
import { getProviderSecretStore, type ProviderSecretStore } from '../secretStore';
import { readCustomProviderSnapshot } from './customOpenaiImagesExecutor';
import { readCustomWorkflow } from './customComfyWorkflow';

const MIME_BY_EXTENSION: Record<string, string> = {
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export interface CustomComfyWorkflowExecutorDependencies extends Omit<
  CreateComfyExecutorOptions,
  'target' | 'env' | 'readFile'
> {
  secretStore?: () => ProviderSecretStore;
  readWorkflow?: (providerId: string) => unknown;
  readImage?: (path: string) => Uint8Array;
  randomSeed?: () => number;
}

/** Adds the bearer key to requests for the provider's own server, and to nothing else. */
function withServerKey(
  fetch: ExternalProviderFetch,
  baseUrl: string,
  apiKey: string | null,
): ExternalProviderFetch {
  if (!apiKey) return fetch;
  const origin = new URL(baseUrl).origin;
  return (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (new URL(url).origin !== origin) return fetch(input, init);
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${apiKey}`);
    return fetch(input, { ...init, headers, redirect: 'error' });
  };
}

function setInput(workflow: Record<string, unknown>, ref: string, value: string | number) {
  const parsed = parseComfyInputRef(ref)!;
  const node = workflow[parsed.nodeId] as { inputs: Record<string, unknown> };
  node.inputs[parsed.input] = value;
}

/** Sends the job's first input image to ComfyUI's input folder and returns its name there. */
function uploadInputImage(
  fetch: ExternalProviderFetch,
  baseUrl: string,
  job: ExternalProviderExecutionContext['job'],
  asset: ComfyWorkflowCompiledInput['payload']['assets'][number],
  readImage: (path: string) => Uint8Array,
  signal?: AbortSignal,
) {
  return providerOperation(
    Effect.gen(function* () {
      if (!asset.localPath) throw new Error(`Input image "${asset.name}" is not a local file.`);
      const extension = extname(asset.localPath).toLowerCase();
      const form = new FormData();
      form.append(
        'image',
        new File(
          [new Uint8Array(readImage(asset.localPath))],
          `cozy-${job.id}${extension || '.png'}`,
          { type: MIME_BY_EXTENSION[extension] ?? 'image/png' },
        ),
      );
      form.append('type', 'input');
      form.append('overwrite', 'true');
      const response = yield* requestComfyJson(
        fetch,
        comfyEndpoint(baseUrl, 'upload/image'),
        { method: 'POST', body: form, signal },
        30_000,
      );
      const body = response.body;
      if (!response.ok || !isRecord(body) || typeof body.name !== 'string')
        throw new Error(`ComfyUI did not accept the input image (HTTP ${response.status}).`);
      const subfolder = typeof body.subfolder === 'string' ? body.subfolder : '';
      return subfolder ? `${subfolder}/${body.name}` : body.name;
    }),
  );
}

/**
 * Runs a custom `comfy-workflow` provider with the shared Comfy executor (ADR 0017, level 2).
 * Studio sets only the mapped inputs of the saved workflow; there are no placeholders.
 */
export function createCustomComfyWorkflowExecutor({
  fetch = globalThis.fetch as ExternalProviderFetch,
  secretStore = getProviderSecretStore,
  readWorkflow = (providerId) => readCustomWorkflow(providerId),
  readImage = readFileSync,
  randomSeed = () => randomInt(0, 2 ** 32),
  ...options
}: CustomComfyWorkflowExecutorDependencies = {}): ExternalProviderExecutor {
  const target = ({
    providerId,
    job,
    compiledInput,
  }: ExternalProviderExecutionContext): ComfyExecutionTarget => {
    const snapshot = readCustomProviderSnapshot(providerId, job.execution?.providerOptions);
    if (snapshot.kind !== 'comfy-workflow')
      throw new Error(`${snapshot.label} is not a ComfyUI workflow provider.`);
    const descriptor: ComfyWorkflowProviderDescriptor = snapshot;
    // The provider reads only its own key, at run time.
    let apiKey: string | null = null;
    if (descriptor.auth.type === 'bearer') {
      apiKey = secretStore().read(providerId, PROVIDER_API_KEY_SLOT)?.value ?? null;
      if (!apiKey)
        throw new Error(
          `Missing Provider Secret: add an API key for ${descriptor.label} in Studio Settings.`,
        );
    }
    const serverFetch = withServerKey(fetch, descriptor.baseUrl, apiKey);
    const payload = (compiledInput as ComfyWorkflowCompiledInput).payload;
    const seed = randomSeed();
    return {
      providerId: providerId as `custom.${string}`,
      providerSlug: providerId.replace(/[^a-z0-9-]/g, '-'),
      base: descriptor.baseUrl,
      identity: createHash('sha256').update(descriptor.baseUrl).digest('hex'),
      fetch: serverFetch,
      model: descriptor.model,
      diagnostics: { mappedInputs: Object.keys(descriptor.nodeMap).sort(), seed },
      prepareWorkflow: (signal) =>
        providerOperation(
          Effect.gen(function* () {
            const saved = readWorkflow(providerId);
            if (saved === null)
              throw new Error(
                `The workflow of ${descriptor.label} is missing. Edit the provider and choose its workflow file again.`,
              );
            const problem =
              checkComfyWorkflow(saved) ??
              checkComfyNodeMap(saved, descriptor.nodeMap)[0]?.message ??
              null;
            if (problem) throw new Error(`${descriptor.label}: ${problem} Edit the provider.`);
            const workflow = structuredClone(saved) as Record<string, unknown>;
            const { nodeMap } = descriptor;
            const values: Partial<Record<ComfyNodeMapField, string | number>> = {
              prompt: payload.prompt,
              negativePrompt: payload.negativePrompt ?? '',
              seed,
              batchSize: 1,
            };
            if (nodeMap.width && nodeMap.height) {
              const [width, height] = customProviderPixelSize(
                payload.output.aspectRatio,
                payload.output.imageSize as StudioImageSize | null,
              )
                .split('x')
                .map(Number);
              values.width = width!;
              values.height = height!;
            }
            if (nodeMap.inputImage) {
              const asset = payload.assets[0];
              if (!asset) throw new Error(`${descriptor.label} needs an input image.`);
              values.inputImage = yield* uploadInputImage(
                serverFetch,
                descriptor.baseUrl,
                job,
                asset,
                readImage,
                signal,
              );
            } else if (payload.assets.length > 0) {
              throw new Error(`${descriptor.label} does not accept input images.`);
            }
            for (const [field, ref] of Object.entries(nodeMap) as [ComfyNodeMapField, string][]) {
              const value = values[field];
              if (value !== undefined) setInput(workflow, ref, value);
            }
            return workflow;
          }),
        ),
    };
  };
  return createComfyWorkflowExecutor({ ...options, fetch, target });
}
