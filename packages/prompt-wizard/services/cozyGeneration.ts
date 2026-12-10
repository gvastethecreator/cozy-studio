import {
  buildFiledSourceSpec,
  filedBatchItems,
  type FiledSourceSpec,
} from '../../../lib/filedBatchItems';
import { parseLibraryOrganization } from '../../../packages/shared/src/catalogCollections';
import {
  getGoogleImageModelOption,
  resolveGoogleImageModel,
  type GoogleImageModel,
} from '../../../packages/shared/src/googleImageContract';
import type {
  CatalogImage,
  CatalogPage,
  CreateJobBatchRequest,
  CreateJobRequest,
  GenerationProviderCapabilitiesResponse,
  GenerationProviderId,
  Job,
  JobBatchDetail,
  ReferenceHandoffRequest,
  ReferenceHandoffResponse,
  StudioWorkspace,
} from '../../../packages/shared/src';
import { getCatalogImageDetail, queryCatalog } from '../../../services/studio-api/catalog';
import {
  StudioApiError,
  isStudioOfflineError,
  request as studioRequest,
} from '../../../services/studio-api/http';
import {
  BatchSubmissionUncertainError,
  cancelStudioJob,
  createReferenceHandoff,
  createStudioJobBatch,
  getStudioJobBatch,
} from '../../../services/studio-api/jobs';
import { getGenerationProviderCapabilities } from '../../../services/studio-api/providers';
import { getEditableStudioSettings } from '../../../services/studio-api/settings';
import { createWorkspace, listWorkspaces } from '../../../services/studio-api/workspaces';
import {
  COZY_BATCH_STATUSES,
  COZY_JOB_STATUSES,
  COZY_WORKSPACE_NAME,
  CozyContractError,
  cozyEnum,
  cozyId,
  cozyLibraryUrl,
  type CozyBatch,
  type CozyErrorCode,
  type CozyGenerateRequest,
  type CozyProvider,
  type CozyResultImage,
} from '../domain/integrations/cozy';
import type { UploadedMedia } from '../types';
import { ensureBase64Data } from '../utils/imageUtils';

/**
 * What a provider needs before it can generate. `sign_in` is a subscription without a
 * session (Studio Settings > Sign in); `setup` is anything else Cozy is missing.
 */
export type CozyProviderState = 'ready' | 'sign_in' | 'setup';

export interface CozyProviderOption extends CozyProvider {
  readonly state: CozyProviderState;
  readonly googleImageModel?: GoogleImageModel;
}

/** The analyzed image as Cozy needs it: a Library copy or the catalog image it came from. */
export type CozyReferenceMedia = Pick<UploadedMedia, 'name' | 'mimeType' | 'catalogImageId'> &
  Partial<Pick<UploadedMedia, 'data' | 'previewUrl'>>;

/** Items Cozy's `/api/jobs/batches/plan` accepts in one call. */
const COZY_PLAN_MAX_ITEMS = 16;

/** The Studio API calls generation uses. Tests pass their own. */
export interface CozyStudioApi {
  listProviders(): Promise<GenerationProviderCapabilitiesResponse>;
  readProviderDefaults(): Promise<{ defaultProviderId: string; googleImageModel?: string | null }>;
  listWorkspaces(): Promise<StudioWorkspace[]>;
  createWorkspace(input: { id: string; name: string }): Promise<StudioWorkspace>;
  handoff(input: ReferenceHandoffRequest): Promise<ReferenceHandoffResponse>;
  createBatch(body: CreateJobBatchRequest): Promise<JobBatchDetail>;
  /** Cozy's dry run of batch intake: no job, no batch, no provider call. */
  planBatch(items: CreateJobRequest[]): Promise<{ items: unknown[] }>;
  getBatch(batchId: string): Promise<JobBatchDetail>;
  cancelJob(jobId: string): Promise<Job>;
  queryCatalog(params: {
    workspaceId: string;
    batchId: string;
    limit: number;
  }): Promise<CatalogPage>;
  getCatalogImage(imageId: string): Promise<CatalogImage>;
}

const studioApi: CozyStudioApi = {
  listProviders: getGenerationProviderCapabilities,
  readProviderDefaults: async () => {
    const settings = await getEditableStudioSettings();
    return {
      defaultProviderId: settings.defaultProviderId,
      googleImageModel: settings.providerDefaults.google?.model,
    };
  },
  listWorkspaces,
  createWorkspace,
  handoff: createReferenceHandoff,
  createBatch: createStudioJobBatch,
  planBatch: (items) =>
    studioRequest<{ items: unknown[] }>('/api/jobs/batches/plan', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  getBatch: getStudioJobBatch,
  cancelJob: cancelStudioJob,
  queryCatalog,
  getCatalogImage: getCatalogImageDetail,
};

export class CozyGenerationError extends Error {
  constructor(readonly code: CozyErrorCode) {
    super(`Cozy generation failed: ${code}`);
    this.name = 'CozyGenerationError';
  }
}

/** Maps a Studio API failure to a code the panel can explain. Server messages are not shown. */
export function toCozyGenerationError(error: unknown): CozyGenerationError {
  if (error instanceof CozyGenerationError) return error;
  if (error instanceof BatchSubmissionUncertainError) return new CozyGenerationError('uncertain');
  if (error instanceof DOMException && error.name === 'AbortError')
    return new CozyGenerationError('cancelled');
  if (error instanceof CozyContractError) return new CozyGenerationError('invalid_response');
  if (isStudioOfflineError(error)) return new CozyGenerationError('unavailable');
  if (error instanceof StudioApiError) {
    if (error.status === 409) return new CozyGenerationError('conflict');
    if (error.status === 404) return new CozyGenerationError('not_found');
    if (error.status >= 400 && error.status < 500) return new CozyGenerationError('rejected');
  }
  return new CozyGenerationError('http_error');
}

/** Same id the Cozy MCP gives a workspace it creates by name, so both find the same one. */
async function workspaceIdForName(name: string) {
  const bytes = new TextEncoder().encode(name.toLowerCase());
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `ws-${hex.slice(0, 12)}`;
}

function parseBatch(detail: JobBatchDetail, expectedId: string): CozyBatch {
  if (detail.id !== expectedId || !Array.isArray(detail.jobs)) throw new CozyContractError();
  return Object.freeze({
    id: cozyId(detail.id),
    workspaceId: cozyId(detail.workspaceId),
    status: cozyEnum(detail.status, COZY_BATCH_STATUSES),
    jobs: Object.freeze(
      detail.jobs.map((job) =>
        Object.freeze({
          id: cozyId(job.id),
          status: cozyEnum(job.status, COZY_JOB_STATUSES),
          providerId: cozyId(job.providerId, 100),
        }),
      ),
    ),
  });
}

function resultImage(image: CatalogImage): CozyResultImage {
  return Object.freeze({
    id: cozyId(image.id),
    publicUrl: cozyLibraryUrl(image.publicUrl),
    thumbnailUrl: image.thumbnailUrl ? cozyLibraryUrl(image.thumbnailUrl) : null,
  });
}

function referenceName(url: string) {
  const segment = url.slice(url.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(segment) || 'reference';
  } catch {
    return segment || 'reference';
  }
}

/**
 * Generation through Cozy's own Studio API: the same jobs, catalog and providers the Studio UI
 * uses. No address, no MCP access level, no polling loop and no fallback provider.
 */
export function createCozyGeneration(api: CozyStudioApi = studioApi) {
  const call = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      throw toCozyGenerationError(error);
    }
  };

  const ensureWorkspace = (name = COZY_WORKSPACE_NAME) =>
    call(async () => {
      const wanted = name.trim().toLowerCase();
      const found = (await api.listWorkspaces()).find(
        (workspace) =>
          String(workspace?.name ?? '')
            .trim()
            .toLowerCase() === wanted,
      );
      if (found) return cozyId(found.id);
      // Idempotent by id: a second create returns the workspace the first one made.
      return cozyId((await api.createWorkspace({ id: await workspaceIdForName(name), name })).id);
    });

  /** The batch items for a request. The same request always gives the same items. */
  const batchItems = async (request: CozyGenerateRequest) => {
    const workspaceId = request.workspaceId ?? (await ensureWorkspace(request.workspaceName));
    const catalogUrls = await call(() =>
      Promise.all(
        request.referenceIds.map(async (id) => ({
          id,
          url: cozyLibraryUrl((await api.getCatalogImage(id)).publicUrl),
        })),
      ),
    );
    const attachments = [
      ...catalogUrls.map(({ id, url }) => ({ id, name: id, url })),
      ...(request.referenceUrls ?? []).map((url) => ({
        id: referenceName(url),
        name: referenceName(url),
        url,
      })),
    ].map(({ id, name, url }) => ({ id, name, dataUrl: '', sourceUrl: url, strength: 1 }));
    const providerId = request.providerId as GenerationProviderId;
    let sourceSpec: FiledSourceSpec;
    try {
      // The same items an agent's studio_generate sends.
      sourceSpec = buildFiledSourceSpec({
        requestId: request.requestId,
        providerId,
        task: request.task,
        config: {
          prompt: request.prompt,
          negativePrompt: request.negativePrompt,
          attachments,
          aspectRatio: request.aspectRatio,
          imageSize: request.imageSize,
        },
        libraryOrganization: parseLibraryOrganization({
          tags: request.tags ?? [],
          collection: request.collection ?? null,
        }),
      });
    } catch {
      throw new CozyGenerationError('invalid_request');
    }
    return filedBatchItems(sourceSpec, { workspaceId, providerId, count: request.count }).map(
      (item) =>
        request.googleImageModel
          ? {
              ...item,
              execution: {
                model: request.googleImageModel,
                reasoningEffort: 'minimal',
                serviceTier: null,
              },
            }
          : item,
    );
  };

  return {
    ensureWorkspace,

    /** Providers to offer and Cozy's default. Google uses Studio's configured model. */
    providers: () =>
      call(async () => {
        const [{ providers }, { defaultProviderId, googleImageModel }] = await Promise.all([
          api.listProviders(),
          api.readProviderDefaults(),
        ]);
        const listed: CozyProviderOption[] = providers
          .filter(
            (provider) =>
              provider.hasAdapter &&
              (provider.providerId !== 'dry_run' || defaultProviderId === 'dry_run'),
          )
          .map((provider) => ({
            providerId: provider.providerId,
            label:
              provider.providerId === 'google'
                ? getGoogleImageModelOption(googleImageModel).displayName
                : provider.label,
            ...(provider.providerId === 'google'
              ? { googleImageModel: resolveGoogleImageModel(googleImageModel) }
              : {}),
            canExecute: provider.canExecute,
            state: provider.canExecute
              ? 'ready'
              : provider.subscriptionAuthState === 'not_applicable' ||
                  provider.subscriptionAuthState === 'logged_in'
                ? 'setup'
                : 'sign_in',
          }));
        return { providers: listed, defaultProviderId };
      }),

    /**
     * The one way the analyzed image reaches Cozy. A Library image keeps its catalog file;
     * any other image is saved once by the reference handoff (same bytes, same path). Returns
     * the Library path that generation, Create and Styles use.
     */
    importReference: (media: CozyReferenceMedia) =>
      call(async () => {
        if (media.catalogImageId)
          return cozyLibraryUrl((await api.getCatalogImage(media.catalogImageId)).publicUrl);
        const base64 = await ensureBase64Data(media as UploadedMedia);
        const saved = await api.handoff({
          references: [
            {
              name: media.name || 'prompt-wizard-reference',
              dataUrl: `data:${media.mimeType};base64,${base64}`,
              strength: 1,
            },
          ],
        });
        const reference = saved.references[0];
        if (!reference) throw new CozyContractError();
        return cozyLibraryUrl(reference.publicUrl);
      }),

    batchItems,

    /**
     * Cozy's own plan for one job per request. It never spends and never creates a job. Cozy
     * plans at most `COZY_PLAN_MAX_ITEMS` at a time, so a longer batch is planned in parts.
     */
    plan: async (requests: readonly CozyGenerateRequest[]) => {
      const items = await Promise.all(
        requests.map(async (request) => (await batchItems({ ...request, count: 1 }))[0]!),
      );
      const planned: unknown[] = [];
      for (let start = 0; start < items.length; start += COZY_PLAN_MAX_ITEMS) {
        const part = items.slice(start, start + COZY_PLAN_MAX_ITEMS);
        const response = await call(() => api.planBatch(part));
        if (!Array.isArray(response.items) || response.items.length !== part.length)
          throw new CozyGenerationError('invalid_response');
        planned.push(...response.items);
      }
      return { items: planned };
    },

    /** Sends a saved request. Repeating it with the same request is safe: Cozy answers the same batch. */
    submit: async (request: CozyGenerateRequest): Promise<CozyBatch> => {
      const items = await batchItems(request);
      const detail = await call(() => api.createBatch({ requestId: request.requestId, items }));
      return call(async () => {
        const batch = parseBatch(detail, request.requestId);
        if (batch.jobs.some((job) => job.providerId !== request.providerId))
          throw new CozyContractError();
        return batch;
      });
    },

    batch: (batchId: string) => call(async () => parseBatch(await api.getBatch(batchId), batchId)),

    results: (workspaceId: string, batchId: string) =>
      call(async () => {
        const page = await api.queryCatalog({ workspaceId, batchId, limit: 100 });
        return {
          images: page.images
            .filter((image) => image.batchId === batchId && !image.isDeleted)
            .map(resultImage),
          hasMore: page.hasMore,
        };
      }),

    image: (imageId: string) => call(async () => resultImage(await api.getCatalogImage(imageId))),

    cancel: (jobIds: readonly string[]) =>
      call(async () => {
        for (const jobId of jobIds) await api.cancelJob(jobId);
      }),
  };
}

export type CozyGeneration = ReturnType<typeof createCozyGeneration>;

export const cozyGeneration = createCozyGeneration();
