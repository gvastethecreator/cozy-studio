import {
  selectedNeonModel,
  neonModels as builtins,
} from '../../packages/shared/src/providers/neon';
import {
  CHATGPT_CREDIT_CONFIRMATION_REQUIRED,
  CHATGPT_CREDITS_STOPPED,
  CHATGPT_USAGE_EXHAUSTED,
} from '../../packages/shared/src/chatgptUsage';
import { buildFiledSourceSpec, filedBatchItems } from '../../lib/filedBatchItems';
import { parseLibraryOrganization } from '../../packages/shared/src/catalogCollections';
import type { CodeExtensionListItem } from '../../packages/shared/src/extensionApi/api';
import {
  generationId,
  generationInput,
  generationRequest,
  type ExtensionGeneration,
  type GenerationInput,
  type GenerationPreview,
  type GenerationReceipt,
  type GenerationRequest,
  type ExtensionJobBatch,
} from '../../packages/shared/src/extensionApi/generation';
import {
  getGoogleImageModelOption,
  resolveGoogleImageModel,
} from '../../packages/shared/src/googleImageContract';
import type { JobBatchDetail } from '../../packages/shared/src/jobBatches';
import { CreditSpendDeclinedError, withCreditSpendConfirmation } from '../creditSpendConfirmation';
import { createStudioEventStream } from '../studioEventSource';
import { getCatalogImageDetail, queryCatalog } from './catalog';
import { listCodeExtensions } from './codeExtensions';
import { StudioApiError, isStudioOfflineError } from './http';
import {
  BatchSubmissionUncertainError,
  cancelStudioJob,
  createReferenceHandoff,
  createStudioJobBatch,
  getStudioJobBatch,
  planStudioJobBatch,
} from './jobs';
import {
  getGenerationProviderCapabilities,
  getGenerationProviderRuntimePreflight,
} from './providers';
import { getEditableStudioSettings } from './settings';
import { createWorkspace, listWorkspaces } from './workspaces';

export type GenerationReview = GenerationPreview & {
  extensionId: string;
  title: string;
  workspace: string;
  provider: string;
};

class GenerationError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
function fail(code: string): never {
  throw new GenerationError(code);
}

// Studio API errors can carry settings, local paths and provider responses. Only return codes.
async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof BatchSubmissionUncertainError) fail('uncertain');
    if (error instanceof CreditSpendDeclinedError) fail('cancelled');
    if (isStudioOfflineError(error)) fail('unavailable');
    if (
      error instanceof StudioApiError &&
      (error.code === CHATGPT_CREDITS_STOPPED || error.code === CHATGPT_USAGE_EXHAUSTED)
    )
      fail(error.code);
    if (error instanceof StudioApiError)
      fail(error.status === 409 ? 'conflict' : error.status === 404 ? 'not_found' : 'rejected');
    if (error instanceof GenerationError) throw error;
    fail('invalid_request');
  }
}

async function digest(text: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function asset(url: string) {
  if (!/^\/library\/[A-Za-z0-9._~%/-]+$/.test(url) || url.includes('..') || url.includes('//'))
    fail('invalid_response');
  return url;
}

async function choices() {
  const [settings, capabilities] = await Promise.all([
    getEditableStudioSettings(),
    getGenerationProviderCapabilities(),
  ]);
  const neon = capabilities.providers.some((p) => p.providerId === 'neon')
    ? (await getGenerationProviderRuntimePreflight()).providers.find((p) => p.providerId === 'neon')
        ?.neonCatalog
    : undefined;
  const neonModels = (neon?.images ?? builtins).filter((m) => !m.locked);
  const providers = capabilities.providers
    .filter(
      (p) =>
        p.hasAdapter &&
        p.providerId !== 'codex' &&
        p.runtimeKind !== 'codex_app_server' &&
        (p.providerId !== 'dry_run' || settings.defaultProviderId === 'dry_run'),
    )
    .map((p) => {
      const model =
        p.providerId === 'google'
          ? resolveGoogleImageModel(settings.providerDefaults.google?.model)
          : undefined;
      const state =
        p.canExecute && (p.providerId !== 'neon' || neonModels.length)
          ? ('ready' as const)
          : ['not_applicable', 'logged_in'].includes(p.subscriptionAuthState)
            ? ('setup' as const)
            : ('sign_in' as const);
      return {
        providerId: p.providerId,
        label: model ? getGoogleImageModelOption(model).displayName : p.label,
        state,
        ...(p.providerId === 'neon' && {
          neonModels,
          neonModel: selectedNeonModel(neonModels, settings.providerDefaults.neon?.model)?.id,
        }),
        ...(model && { googleImageModel: model }),
      };
    });
  const defaultProviderId =
    providers.find((p) => p.providerId === settings.defaultProviderId)?.providerId ?? null;
  return { providers, defaultProviderId, extensions: capabilities.extensionProviders };
}

async function prepare(request: GenerationRequest) {
  const {
    requestId,
    workspaceId,
    providerId,
    count,
    task,
    prompt,
    negativePrompt,
    aspectRatio,
    imageSize,
    referenceIds,
    neonModel,
    googleImageModel,
  } = request;
  const [available, workspaces] = await Promise.all([choices(), listWorkspaces()]);
  const provider = available.providers.find((p) => p.providerId === providerId);
  if (provider?.state !== 'ready') fail('provider_unavailable');
  if (
    providerId === 'neon'
      ? !provider.neonModels?.some((m) => m.id === neonModel)
      : neonModel !== undefined
  )
    fail('invalid_request');
  if (provider.googleImageModel !== googleImageModel) fail('provider_changed');
  const workspace = workspaces.find((w) => w.id === workspaceId);
  if (!workspace) fail('not_found');
  if (task === 'image_edit' && !referenceIds.length) fail('invalid_request');
  const attachments = await Promise.all(
    referenceIds.map(async (id) => {
      const image = await getCatalogImageDetail(id);
      if (image.id !== id || image.isDeleted || image.sourceExists === false) fail('not_found');
      return { id, name: id, dataUrl: '', sourceUrl: asset(image.publicUrl), strength: 1 };
    }),
  );
  const spec = buildFiledSourceSpec({
    requestId,
    providerId,
    task,
    config: { prompt, negativePrompt, attachments, aspectRatio, imageSize },
    libraryOrganization: parseLibraryOrganization({
      tags: request.tags ?? [],
      collection: request.collection ?? null,
    }),
  });
  const approval = available.extensions?.find((item) => item.id === providerId)?.approvalId;
  const items = filedBatchItems(spec, { workspaceId, providerId, count }).map((item) => ({
    ...item,
    ...(approval && { expectedProviderApprovalId: approval }),
    ...((googleImageModel || neonModel) && {
      execution: {
        model: (googleImageModel ?? neonModel)!,
        reasoningEffort: 'minimal' as const,
        serviceTier: null,
      },
    }),
  }));
  // Planning goes through the same spend policy as intake. Only submission can ask for consent.
  const plan = await planStudioJobBatch({ requestId, items }).catch((error) => {
    if (
      providerId === 'chatgpt' &&
      error instanceof StudioApiError &&
      error.code === CHATGPT_CREDIT_CONFIRMATION_REQUIRED
    )
      return null;
    throw error;
  });
  if (!plan) return { items, workspace: workspace.name, provider: provider.label, preview: [] };
  if (
    plan.items.length !== count ||
    plan.items.some(
      (item) =>
        item.providerId !== providerId ||
        item.kind !== task ||
        typeof item.prompt !== 'string' ||
        typeof item.model !== 'string',
    )
  )
    fail('invalid_response');
  return {
    items,
    workspace: workspace.name,
    provider: provider.label,
    preview: plan.items.map(({ prompt, model }) => ({ prompt, model })),
  };
}

function snapshot(detail: JobBatchDetail, receipt: GenerationReceipt): ExtensionJobBatch {
  if (
    detail.id !== receipt.requestId ||
    detail.workspaceId !== receipt.workspaceId ||
    !detail.jobs.length
  )
    fail('invalid_response');
  return {
    id: detail.id,
    workspaceId: detail.workspaceId,
    status: detail.status,
    jobs: detail.jobs.map((job) => {
      if (
        job.batchId !== detail.id ||
        job.workspaceId !== detail.workspaceId ||
        !job.providerId ||
        job.providerId === 'codex'
      )
        fail('invalid_response');
      return { id: generationId.parse(job.id), status: job.status, providerId: job.providerId };
    }),
  };
}

function readFile(file: object) {
  if (
    !(file instanceof File) ||
    file.size < 1 ||
    file.size > 32 * 1024 * 1024 ||
    !/^image\/(png|jpeg|webp)$/.test(file.type)
  )
    fail('invalid_request');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new GenerationError('invalid_request'));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function createExtensionGeneration(
  extension: Pick<CodeExtensionListItem, 'id' | 'title' | 'state' | 'version' | 'permissions'>,
  review: (value: GenerationReview) => Promise<boolean>,
  takeAction: (event: object) => void,
): Promise<ExtensionGeneration> {
  const allowed = (item: typeof extension | undefined) =>
    item?.state === 'enabled' &&
    item.version === extension.version &&
    item.permissions.includes('generation.submit') &&
    item.permissions.includes('catalog.read');
  const guard = () => {
    if (!allowed(extension)) fail('permission_denied');
  };
  const live = async () => {
    guard();
    if (!allowed((await listCodeExtensions()).extensions.find((e) => e.id === extension.id)))
      fail('permission_denied');
  };
  const prefix = allowed(extension)
    ? 'batch-' + (await digest(extension.id)).slice(0, 24) + '-'
    : '';
  const receiptOf = (value: GenerationReceipt) => {
    guard();
    const requestId = generationId.parse(value.requestId);
    const workspaceId = generationId.parse(value.workspaceId);
    if (
      !requestId.startsWith(prefix) ||
      !/^[a-f0-9]{32}-[a-f0-9]{32}$/.test(requestId.slice(prefix.length))
    )
      fail('invalid_receipt');
    return { requestId, workspaceId };
  };
  // Keep retries tied to the saved input, independently of prompt expansion and server defaults.
  const identify = async (input: GenerationInput, nonce: string) =>
    prefix + nonce + '-' + (await digest(JSON.stringify(input))).slice(0, 32);
  const read = async (receipt: GenerationReceipt) =>
    snapshot(await getStudioJobBatch(receipt.requestId), receipt);
  // Newly planned objects have never been sent. Persisted or repeated requests need a lookup.
  const fresh = new WeakSet<GenerationRequest>();
  const submit = async (value: GenerationRequest) => {
    const request = generationRequest.parse(value);
    const { requestId, ...input } = request;
    const receipt = receiptOf(request);
    if ((await identify(input, requestId.slice(prefix.length, prefix.length + 32))) !== requestId)
      fail('conflict');
    await live();
    // A lost acknowledgement may follow credit consent. Look up the original before replanning.
    if (!fresh.has(value))
      try {
        return await read(receipt);
      } catch (error) {
        if (!(error instanceof StudioApiError && error.status === 404)) throw error;
      }
    const { items, workspace, provider, preview } = await prepare(request);
    if (
      !(await review({
        extensionId: extension.id,
        title: extension.title,
        request,
        items: preview,
        creditConfirmationRequired: !preview.length,
        workspace,
        provider,
      }))
    )
      return null;
    fresh.delete(value);
    const detail = await withCreditSpendConfirmation(
      async (confirmed) => {
        await live();
        return createStudioJobBatch({
          requestId,
          items: confirmed ? items.map((item) => ({ ...item, confirmCreditSpend: true })) : items,
        });
      },
      { images: request.count },
    );
    const batch = snapshot(detail, receipt);
    if (
      batch.jobs.length !== request.count ||
      batch.jobs.some((j) => j.providerId !== request.providerId)
    )
      fail('invalid_response');
    return batch;
  };
  return {
    providers: () =>
      call(async () => {
        await live();
        const { providers, defaultProviderId } = await choices();
        return { providers, defaultProviderId };
      }),
    workspaces: () =>
      call(async () => {
        await live();
        return (await listWorkspaces()).map(({ id, name }) => ({ id, name }));
      }),
    ensureWorkspace: (event, rawName) =>
      call(async () => {
        guard();
        takeAction(event);
        const name = rawName.trim();
        if (!name || name.length > 100) fail('invalid_request');
        const key = name.toLowerCase();
        await live();
        const found = (await listWorkspaces()).find((w) => w.name.trim().toLowerCase() === key);
        const workspace =
          found ?? (await createWorkspace({ id: 'ws-' + (await digest(key)).slice(0, 12), name }));
        if (workspace.name.trim().toLowerCase() !== key) fail('conflict');
        return { id: workspace.id, name: workspace.name };
      }),
    importReference: (event, workspaceId, file) =>
      call(async () => {
        guard();
        takeAction(event);
        generationId.parse(workspaceId);
        const dataUrl = await readFile(file);
        await live();
        const { references } = await createReferenceHandoff({
          workspaceId,
          references: [{ name: 'reference', dataUrl, strength: 1 }],
        });
        const image = references[0];
        if (!image?.catalogImageId) fail('invalid_response');
        return {
          catalogImageId: image.catalogImageId,
          mimeType: image.mimeType,
          width: image.width,
          height: image.height,
        };
      }),
    plan: (value) =>
      call(async () => {
        guard();
        const input = generationInput.parse(value);
        await live();
        if (input.providerId === 'neon' && !input.neonModel)
          input.neonModel = (await choices()).providers.find(
            (p) => p.providerId === 'neon',
          )?.neonModel;
        if (input.providerId === 'google' && !input.googleImageModel)
          input.googleImageModel = resolveGoogleImageModel(
            (await getEditableStudioSettings()).providerDefaults.google?.model,
          );
        const request = {
          ...input,
          requestId: await identify(
            generationInput.parse(input),
            crypto.randomUUID().replaceAll('-', ''),
          ),
        };
        const { preview: items } = await prepare(request);
        fresh.add(request);
        return { request, items, creditConfirmationRequired: !items.length };
      }),
    submit: (request) => call(() => submit(request)),
    batch: (value) =>
      call(async () => {
        const receipt = receiptOf(value);
        await live();
        return read(receipt);
      }),
    results: (value) =>
      call(async () => {
        const receipt = receiptOf(value);
        await live();
        const { workspaceId, id: batchId } = await read(receipt);
        const page = await queryCatalog({ workspaceId, batchId, limit: 100 });
        return {
          images: page.images
            .filter(
              (image) =>
                !image.isDeleted && image.workspaceId === workspaceId && image.batchId === batchId,
            )
            .map((image) => ({
              id: image.id,
              publicUrl: asset(image.publicUrl),
              thumbnailUrl: image.thumbnailUrl ? asset(image.thumbnailUrl) : null,
            })),
          hasMore: page.hasMore,
        };
      }),
    cancel: (event, value) =>
      call(async () => {
        const receipt = receiptOf(value);
        takeAction(event);
        await live();
        const batch = await read(receipt);
        for (const job of batch.jobs)
          if (job.status === 'queued' || job.status === 'running') await cancelStudioJob(job.id);
      }),
    subscribe(receipts, refresh) {
      guard();
      const ids = new Set(receipts.map((r) => receiptOf(r).requestId));
      const stream = createStudioEventStream();
      const mark = (id?: string | null) => {
        if (id && ids.has(id)) refresh([id]);
      };
      const all = () => refresh([...ids]);
      let subscribing = true;
      const off = [
        stream.onJobUpdate('*', (job) => mark(job.batchId)),
        stream.onCatalogChanged((event) => {
          if (event.type !== 'catalog.batch_changed') mark(event.image.batchId);
        }),
        stream.onConnectionChange((connected) => {
          if (connected && !subscribing) all();
        }),
        stream.onRevisionGap?.(all),
      ];
      subscribing = false;
      all();
      return () => {
        for (const dispose of off) dispose?.();
        stream.close();
      };
    },
  };
}
