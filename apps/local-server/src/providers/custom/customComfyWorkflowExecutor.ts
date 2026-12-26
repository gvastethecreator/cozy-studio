import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { Effect } from 'effect';
import { describeMissingComfyModels } from '../../../../../packages/shared/src/comfyModels';
import {
  checkComfyControlValues,
  checkComfyNodeMap,
  checkComfyWorkflow,
  comfyControlFromRef,
  customProviderPixelSize,
  parseComfyInputRef,
  resolveComfyChoices,
  type ComfyNodeMapField,
  type ComfyWorkflowControl,
  type ComfyWorkflowProviderDescriptor,
} from '../../../../../packages/shared/src/customProviders';
import type { StudioImageSize } from '../../../../../packages/shared/src/providerCapabilities';
import { PROVIDER_API_KEY_SLOT } from '../../../../../packages/shared/src/providerSecrets';
import { seedFromString } from '../../../../../packages/shared/src/wildcards/rng';
import {
  createComfyWorkflowExecutor,
  type ComfyExecutionTarget,
  type CreateComfyExecutorOptions,
} from '../comfy/comfyExecutor';
import { applyComfyModelNames, checkComfyProvider } from '../comfy/comfyModelCheck';
import { comfyEndpoint, requestComfyJson } from '../comfy/comfyRuntime';
import type {
  ExternalProviderExecutionContext,
  ExternalProviderExecutor,
} from '../externalProvider';
import type { ComfyWorkflowCompiledInput } from '../externalProviderInputs';
import { isRecord, type ExternalProviderFetch } from '../externalProviderResults';
import { providerOperation } from '../providerEffect';
import { providerInputUpload } from '../providerInputUploads';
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

/** A control whose input the saved workflow no longer has, as a message. */
function missingControl(workflow: unknown, control: ComfyWorkflowControl) {
  const current = comfyControlFromRef(workflow, control.ref);
  return current && current.type === (control.type === 'choice' ? 'text' : control.type)
    ? null
    : `The workflow no longer has the input of ${control.label}.`;
}

function setInput(
  workflow: Record<string, unknown>,
  ref: string,
  value: string | number | boolean,
) {
  const parsed = parseComfyInputRef(ref)!;
  const node = workflow[parsed.nodeId] as { inputs: Record<string, unknown> };
  node.inputs[parsed.input] = value;
}

/**
 * Sends the workflow's mapped image to ComfyUI's temp folder, so jobs leave no file in its input
 * folder, and returns the annotated name a loader such as `LoadImage` reads (`name [temp]`).
 * The file is named by a hash of its bytes; when ComfyUI already holds it, nothing is uploaded.
 */
function uploadInputImage(
  fetch: ExternalProviderFetch,
  baseUrl: string,
  providerId: string,
  apiKey: string | null,
  asset: ComfyWorkflowCompiledInput['payload']['assets'][number],
  readImage: (path: string) => Uint8Array,
  signal?: AbortSignal,
) {
  return providerOperation(
    Effect.gen(function* () {
      if (!asset.localPath) throw new Error(`Input image "${asset.name}" is not a local file.`);
      const extension = extname(asset.localPath).toLowerCase() || '.png';
      const bytes = new Uint8Array(readImage(asset.localPath));
      const mimeType = MIME_BY_EXTENSION[extension] ?? 'image/png';
      const slot = providerInputUpload({
        providerId,
        endpoint: baseUrl,
        credentials: [apiKey],
        mimeType,
        bytes,
      });
      return yield* slot.lock.withPermits(1)(
        Effect.gen(function* () {
          const name = `cozy-${slot.id.slice(0, 32)}${extension}`;
          const view = new URL(comfyEndpoint(baseUrl, 'view'));
          view.searchParams.set('filename', name);
          view.searchParams.set('type', 'temp');
          const existing = yield* Effect.promise(() =>
            fetch(view.toString(), {
              method: 'HEAD',
              redirect: 'error',
              signal: signal
                ? AbortSignal.any([signal, AbortSignal.timeout(5000)])
                : AbortSignal.timeout(5000),
            }).catch(() => null),
          );
          signal?.throwIfAborted();
          if (existing?.status === 200) return `${name} [temp]`;
          const form = new FormData();
          form.append('image', new File([bytes], name, { type: mimeType }));
          form.append('type', 'temp');
          form.append('overwrite', 'true');
          const response = yield* requestComfyJson(
            fetch,
            comfyEndpoint(baseUrl, 'upload/image'),
            { method: 'POST', body: form, signal, redirect: 'error' },
            30_000,
          );
          const body = response.body;
          if (!response.ok || !isRecord(body) || typeof body.name !== 'string')
            throw new Error(`ComfyUI did not accept the input image (HTTP ${response.status}).`);
          const subfolder = typeof body.subfolder === 'string' ? body.subfolder : '';
          return `${subfolder ? `${subfolder}/${body.name}` : body.name} [temp]`;
        }),
      );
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
    if ((compiledInput.task === 'model_generate') !== Boolean(descriptor.modelOutputNode))
      throw new Error('Choose a ComfyUI workflow matching this output type.');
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
    // Retries keep the job id. Each new variation gets a different one.
    const seed = seedFromString(job.id);
    // Intake checked these against the saved controls; check again against the snapshot.
    const controls = descriptor.controls ?? [];
    const controlValues = checkComfyControlValues(
      controls,
      job.execution?.providerOptions?.workflowControls,
    );
    if (!controlValues.ok) throw new Error(`${descriptor.label}: ${controlValues.message}`);
    return {
      providerId: providerId as `custom.${string}`,
      providerSlug: providerId.replace(/[^a-z0-9-]/g, '-'),
      base: descriptor.baseUrl,
      identity: createHash('sha256').update(descriptor.baseUrl).digest('hex'),
      fetch: serverFetch,
      model: descriptor.model,
      ...(descriptor.outputNode ? { outputNode: descriptor.outputNode } : {}),
      ...(descriptor.modelOutputNode ? { modelOutputNode: descriptor.modelOutputNode } : {}),
      diagnostics: {
        mappedInputs: Object.keys(descriptor.nodeMap).sort(),
        seed,
        ...(controls.length ? { workflowControls: Object.keys(controlValues.values).sort() } : {}),
      },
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
              (descriptor.outputNode &&
              !isRecord((saved as Record<string, unknown>)[descriptor.outputNode])
                ? `The workflow has no output node ${descriptor.outputNode}.`
                : null) ??
              controls.map((control) => missingControl(saved, control)).find(Boolean) ??
              null;
            if (problem) throw new Error(`${descriptor.label}: ${problem} Edit the provider.`);
            const workflow = structuredClone(saved) as Record<string, unknown>;
            // Model files go in by the name the server lists, subfolder included.
            if (
              descriptor.modelFiles?.length ||
              descriptor.requires ||
              controls.some((control) => control.type === 'choice')
            ) {
              const check = yield* Effect.promise(() =>
                checkComfyProvider(descriptor, saved, serverFetch, signal),
              );
              if (check.code !== 'ready' && check.code !== 'comfy_models_missing')
                throw new Error(`${descriptor.label}: ${check.message}`);
              const { invalid, missing } = resolveComfyChoices(
                check,
                controls,
                controlValues.values,
              );
              if (invalid)
                throw new Error(
                  `${descriptor.label}: ${invalid.label} is unavailable on this ComfyUI server.`,
                );
              if (missing.length)
                throw new Error(`${descriptor.label}: ${describeMissingComfyModels(missing)}`);
              applyComfyModelNames(workflow, check.models);
            }
            const { nodeMap } = descriptor;
            const values: Partial<Record<ComfyNodeMapField, string | number>> = {
              prompt:
                payload.negativePrompt && !nodeMap.negativePrompt
                  ? `${payload.prompt}\n\nAvoid: ${payload.negativePrompt}`
                  : payload.prompt,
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
              if (payload.assets.length > 1)
                throw new Error(`${descriptor.label} has only one mapped input image.`);
              const asset = payload.assets[0];
              if (!asset) throw new Error(`${descriptor.label} needs an input image.`);
              values.inputImage = yield* uploadInputImage(
                serverFetch,
                descriptor.baseUrl,
                providerId,
                apiKey,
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
            // Create values go in after the node map; a missing value keeps the saved one.
            for (const control of controls) {
              const value = controlValues.values[control.key];
              if (value !== undefined) setInput(workflow, control.ref, value);
            }
            return workflow;
          }),
        ),
    };
  };
  return createComfyWorkflowExecutor({ ...options, fetch, target });
}
