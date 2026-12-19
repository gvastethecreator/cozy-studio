import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Effect } from 'effect';
import type { Job, GenerationTaskSpec } from '../../../../packages/shared/src';
import type {
  ExtensionProviderDescriptor,
  ExtensionProviderInput,
  ExtensionProviderReview,
} from '../../../../packages/shared/src/extensionApi/providers';
import { EXTENSION_PROVIDER_IMAGE_BYTES } from '../../../../packages/shared/src/extensionApi/protocol';
import { isExtensionProviderId } from '../../../../packages/shared/src/providers/registry';
import type { ExtensionHost } from '../extensions/host/extensionHost';
import type { ExtensionCatalogBackend } from '../extensions/host/catalogBackend';
import type { ExtensionProviderSecrets } from '../extensions/host/providerSecrets';
import type { createCredentialBroker } from '../extensions/host/credentialBroker';
import { readImageFile } from '../extensions/host/imageFiles';
import { resolveLibraryPathFromRoot } from '../library';
import { stageModelResult } from '../models/modelStore';
import { sniffImageExtension } from '../metadataEmbedder';
import type { ProviderAdapter, ProviderIntakeError } from './adapter';
import {
  compileExtensionProviderInput,
  type HostedImageApiCompiledPayload,
} from './externalProviderInputs';
import { storeInlineImageResult } from './externalProviderResults';
import { combineProviderSignals, providerOperation, providerPromise } from './providerEffect';
import { serverText } from '../../../../packages/shared/src/serverMessages';

type Approved = Extract<ExtensionProviderReview, { status: 'review' }>;
type Dependencies = {
  host: Pick<ExtensionHost, 'listApprovedProviders' | 'executeProvider'>;
  secrets: Pick<ExtensionProviderSecrets, 'read' | 'executionId'>;
  broker: ReturnType<typeof createCredentialBroker>;
  getJob: (id: string) => Job | null | undefined;
  catalog: Pick<ExtensionCatalogBackend, 'imageSource'>;
};

const stale: ProviderIntakeError = {
  status: 409,
  body: {
    code: 'provider_approval_changed',
    error: 'Review the current provider and its credentials before submitting.',
  },
};
const unsupported: ProviderIntakeError = {
  status: 400,
  body: {
    code: 'unsupported_provider_input',
    error:
      'The extension does not support this request. Check the model, references and output controls.',
  },
};

/** The IPC input has no channel for masks, control images, per-reference weights or provider-specific options. */
function supportsExtensionInput(
  facts: ExtensionProviderDescriptor['facts'],
  spec: GenerationTaskSpec,
) {
  const { output, assets } = spec;
  return (
    (spec.task === 'model_generate'
      ? facts.features.includes('model_output') &&
        output.model?.format === 'glb' &&
        assets.length === 1 &&
        assets[0]?.role === 'input'
      : (!spec.recipeId || spec.recipeId === 'default') &&
        (spec.task === 'image_generate' || spec.task === 'image_edit')) &&
    (!output.mimeType || output.mimeType === 'image/png') &&
    (spec.task !== 'image_edit' || assets.length > 0) &&
    assets.length <= facts.maxInputImages &&
    assets.every(
      (a) =>
        (a.role === 'input' || a.role === 'reference') && (a.strength == null || a.strength === 1),
    ) &&
    output.count === 1 &&
    (!output.imageSize ||
      (facts.controls.includes('size') && facts.imageSizes.some((s) => s === output.imageSize))) &&
    (!output.aspectRatio || output.aspectRatio === 'auto' || facts.controls.includes('ratio')) &&
    (output.background === 'auto' || facts.controls.includes('background')) &&
    (output.background !== 'transparent' || facts.supportsTransparentBackground) &&
    (!spec.negativePrompt?.trim() || facts.controls.includes('negative'))
  );
}
function refused(): never {
  throw new Error(
    'Extension provider execution is no longer authorized or its inputs are unavailable.',
  );
}

// Read only the bytes that intake prepared for this job. Recheck catalog membership after I/O.
async function projectReferences(
  catalog: Dependencies['catalog'],
  workspaceId: string,
  libraryRoot: string,
  assets: HostedImageApiCompiledPayload['assets'],
  inputHashes: (string | null)[],
) {
  if (inputHashes.length !== assets.length) return refused();
  const references: ExtensionProviderInput['references'] = [];
  let remaining = 2 * EXTENSION_PROVIDER_IMAGE_BYTES;
  for (const [index, asset] of assets.entries()) {
    const file = asset.localPath;
    if (!file) return refused();
    const id = asset.catalogId;
    const hash = inputHashes[index];
    if (
      hash &&
      (id ||
        hash !==
          /^\.studio\/inputs\/([0-9a-f]{64})\.(?:jpg|jpeg|webp|png)$/.exec(
            path.relative(libraryRoot, file).replaceAll('\\', '/'),
          )?.[1])
    )
      return refused();
    const source = id ? catalog.imageSource(id, workspaceId) : null;
    if (!hash && source?.filePath !== file) return refused();
    const root = source?.root ?? libraryRoot;
    const bytes = await readImageFile(
      root,
      path.relative(root, file).replaceAll('\\', '/'),
      Math.min(remaining, EXTENSION_PROVIDER_IMAGE_BYTES),
    );
    if (
      hash
        ? createHash('sha256').update(bytes).digest('hex') !== hash
        : !id || catalog.imageSource(id, workspaceId)?.filePath !== file
    )
      return refused();
    const format = sniffImageExtension(bytes);
    if (!format) return refused();
    references.push({
      bytes,
      mimeType: format === '.jpg' ? 'image/jpeg' : format === '.webp' ? 'image/webp' : 'image/png',
    });
    remaining -= bytes.byteLength;
  }
  return references;
}

/** A Studio instance owns its provider list. Ambient request scope is only used for lookups. */
export function createExtensionProviderRegistry({
  host,
  secrets,
  broker,
  catalog,
  getJob,
}: Dependencies) {
  let adapters: ProviderAdapter[] = [];
  let revision = 0;
  let closed = false;
  function build(
    { descriptor, credentials }: Approved['providers'][number],
    policyId: string,
    approvalId: string,
  ): ProviderAdapter {
    const { id, facts } = descriptor;
    if (!isExtensionProviderId(id)) return refused();
    const providerId = id;
    const current = () =>
      !closed &&
      secrets.executionId(id, policyId) === approvalId &&
      adapters.some((a) => a.manifest.id === id && a.manifest.approvalId === approvalId);
    const ready = () =>
      current() && credentials.every(({ slot }) => !!secrets.read(id, slot, policyId)?.value);
    return {
      manifest: {
        ...descriptor,
        approvalId,
        runtimeKind: 'hosted_api',
        auth: { apiKey: true },
        requiresSecret: true,
        requiresLocalRuntime: false,
        readiness: {
          activeDetail: 'Approved extension provider.',
          plannedDetail: 'Extension unavailable.',
          missingDetail: 'Set up all approved keys in Settings.',
          texts: {
            active: serverText('detail.extension.active'),
            planned: serverText('detail.extension.planned'),
            missing: serverText('detail.extension.missing'),
          },
        },
        order: null,
        reportsUsage: false,
        tested: false,
        ui: {
          settings: {
            kind: 'fields',
            fields: {
              model: { source: 'runtime', defaultFrom: 'provider' },
              reasoning: null,
              serviceTier: null,
            },
          },
          composer: 'other',
        },
      },
      workerTarget: 'external',
      maxConcurrentJobs: 1,
      compile: compileExtensionProviderInput,
      defaults: () => ({ model: 'default', reasoningEffort: 'minimal', serviceTier: null }),
      envRuntime: {
        secretEnvNames: [],
        localRuntimeEnvNames: [],
        secretRequired: true,
        approvedKeysReady: ready,
        defaultModel: () => 'default',
        availableModels: ['default'],
      },
      intake: {
        checkExecution({ request, execution, sourceSpec: spec, workspaceId }) {
          if (!ready() || request.expectedProviderApprovalId !== approvalId) return stale;
          if (
            (!spec && request.kind !== 'image_generate') ||
            execution.model !== 'default' ||
            execution.serviceTier ||
            Object.keys(request.execution?.providerOptions ?? {}).length ||
            (spec && !supportsExtensionInput(facts, spec))
          )
            return unsupported;
          const refs = request.references ?? [];
          const images = spec?.assets ?? [];
          if (!workspaceId || refs.length !== images.filter((a) => a.dataUrl).length)
            return unsupported;
          for (const a of images) {
            if (a.dataUrl) {
              if (
                a.localPath ||
                a.sourceUrl ||
                a.catalogId ||
                !refs.some((r) => r.dataUrl === a.dataUrl && r.strength === 1)
              )
                return unsupported;
              continue;
            }
            const image =
              typeof a.catalogId === 'string' && catalog.imageSource(a.catalogId, workspaceId);
            if (!image) return unsupported;
            a.localPath = image.filePath;
            delete a.sourceUrl;
          }
          return null;
        },
        supportsTransparentOutput: () => facts.supportsTransparentBackground,
        resolveProviderOptions({ sourceSpec: spec, preparedInputHashes, workspaceId }) {
          if (!ready()) return { ok: false, error: stale };
          const inputHashes: (string | null)[] = [];
          for (const a of spec?.assets ?? []) {
            if (!workspaceId || !a.localPath || a.dataUrl) return { ok: false, error: unsupported };
            const digest = a.catalogId ? null : preparedInputHashes?.get(a.localPath);
            if (
              a.catalogId
                ? catalog.imageSource(a.catalogId, workspaceId)?.filePath !== a.localPath
                : !digest
            )
              return { ok: false, error: unsupported };
            inputHashes.push(digest ?? null);
          }
          return {
            ok: true,
            providerOptions: { extension: { approvalId, descriptor, inputHashes } },
          };
        },
      },
      retry: {
        checkRetry: ({ job }) =>
          ready() &&
          !job.remoteExecution &&
          job.execution?.providerOptions?.extension?.approvalId === approvalId
            ? null
            : stale,
      },

      createExecutor:
        () =>
        ({ job, compiledInput }) =>
          providerOperation(
            Effect.gen(function* () {
              const payload = compiledInput.payload as HostedImageApiCompiledPayload;
              const root = job.libraryContext?.rootPath;
              const checkpoint = job.checkpointRemoteExecution;
              const attempt = job.attempt ?? 1;
              const startedAt = Date.now();
              const snapshot = job.execution?.providerOptions?.extension;
              if (
                !root ||
                !checkpoint ||
                job.remoteExecution ||
                job.providerId !== id ||
                snapshot?.approvalId !== approvalId ||
                payload.apiFamily !== 'extension' ||
                payload.model !== 'default' ||
                (job.sourceSpec && !supportsExtensionInput(facts, job.sourceSpec))
              )
                return refused();
              const isCurrent = () => {
                const live = getJob(job.id);
                return (
                  !job.signal?.aborted &&
                  !!live &&
                  live.status === 'running' &&
                  live.workspaceId === job.workspaceId &&
                  live.providerId === id &&
                  (live.attempt ?? 1) === attempt &&
                  live.execution?.providerOptions?.extension?.approvalId === approvalId &&
                  ready()
                );
              };
              let submitted = false;
              const { image, model, modelRejection } = yield* providerPromise(
                async (effectSignal) => {
                  const signal = combineProviderSignals(effectSignal, job.signal);
                  if (!isCurrent() || signal.aborted) return refused();
                  const references = await projectReferences(
                    catalog,
                    job.workspaceId,
                    root,
                    payload.assets,
                    snapshot.inputHashes,
                  );
                  return host.executeProvider({
                    approvalId: policyId,
                    broker,
                    job: { id: job.id, providerId, attempt },
                    signal,
                    isCurrent,
                    beforeRequest() {
                      if (submitted) return;
                      checkpoint({ providerId, phase: 'submitting', startedAt });
                      submitted = true;
                    },
                    input: {
                      task: compiledInput.task,
                      prompt: payload.prompt,
                      model: 'default',
                      references,
                      negativePrompt: payload.negativePrompt ?? undefined,
                      background: payload.output.background,
                      imageSize: payload.output.imageSize ?? undefined,
                      aspectRatio: payload.output.aspectRatio ?? undefined,
                    },
                  });
                },
              );
              if (!isCurrent()) return refused();
              if (compiledInput.task === 'model_generate' && !model && !modelRejection) {
                // The provider answered definitively. Never resubmit this call on recovery.
                checkpoint({ providerId, phase: 'failed', startedAt });
                throw new Error('model_missing: The provider returned no 3D model.');
              }
              const result = yield* storeInlineImageResult({
                providerId,
                providerSlug: id.replace('/', '-'),
                model: 'default',
                endpointBase: 'extension',
                job,
                compiledInput,
                responseJson: null,
                image,
                requestAttempts: submitted ? 1 : 0,
                startedAt,
                files: {
                  resolveLibraryPath: (...segments) =>
                    resolveLibraryPathFromRoot(root, ...segments),
                  mkdir: mkdirSync,
                  writeFile: writeFileSync,
                  now: Date.now,
                },
              });
              if (model) result.models = [stageModelResult(root, job.id, model)];
              if (modelRejection) result.modelRejection = modelRejection;
              checkpoint({ providerId, phase: 'completed', startedAt });
              return result;
            }),
          ),
    };
  }
  return {
    list: () => adapters,
    async refresh() {
      if (closed) return;
      const turn = ++revision;
      const approved = await host.listApprovedProviders().catch(() => []);
      if (!closed && revision === turn)
        adapters = approved.flatMap(({ providers, approvalId: policyId }) =>
          providers.flatMap((provider) => {
            const executionId = secrets.executionId(provider.descriptor.id, policyId);
            return executionId ? [build(provider, policyId, executionId)] : [];
          }),
        );
    },
    close() {
      closed = true;
      adapters = [];
    },
  };
}
