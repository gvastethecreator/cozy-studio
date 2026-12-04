import React, { useEffect, useRef, useState } from 'react';
import {
  NavArrowRight as ChevronRight,
  CoffeeCup as Coffee,
  OpenNewWindow as ExternalLink,
  Link,
  Refresh as RefreshCw,
  Square,
  MagicWand as WandSparkles,
} from 'iconoir-react';
import {
  createCozyGenerateRequest,
  createCozyGenerationLink,
  isCozyLinkSettled,
  normalizeCozyBaseUrl,
  parseCozyGenerationLink,
  updateCozyGenerationLink,
  type CozyBatchStatus,
  type CozyCatalogImage,
  type CozyGenerationLink,
  type CozyLinkStatus,
  type CozyMcpAccess,
  type CozyProvider,
} from '../domain/integrations/cozy';
import { CozyStudioClientError, type CozyStudioClient } from '../services/cozyStudioClient';
import { listCozyAssetIndex, readCozyAsset, saveCozyAsset } from '../services/storage';
import {
  COZY_MONITOR_DELAY_MS,
  cozyMonitorMode,
  isCurrentCozyObservation,
  mergeCozyObservation,
  useCozyStore,
  type CozyConnectionState,
  type CozyObservation,
} from '../store/cozyStore';
import { useSettingsStore } from '../store/settingsStore';
import { Button } from './ui/Button';
import type { UploadedMedia } from '../types';
import { ensureBase64Data } from '../utils/imageUtils';

export interface CozyStudioPanelProps {
  promptId: string;
  prompt: string;
  analysisId?: string | null;
  aspectRatio?: string;
  imageSize?: string;
  referenceImage?: UploadedMedia | null;
  link?: CozyGenerationLink | null;
  /** Upsert by requestId. This is awaited before a generation request is sent. */
  onLinkChange: (link: CozyGenerationLink) => void | Promise<void>;
  disabled?: boolean;
}

const STATUS_LABELS: Record<CozyLinkStatus, string> = {
  pending: 'Solicitud guardada',
  unknown: 'Pendiente de confirmar',
  rejected: 'Solicitud no aceptada',
  queued: 'En cola',
  running: 'Generando',
  needs_review: 'Requiere revisión en Cozy',
  completed: 'Completada',
  partial: 'Completada parcialmente',
  failed: 'Falló',
  cancelled: 'Cancelada',
};

const INVALID_LINK =
  'El vínculo guardado no es válido. Revisá su solicitud en Cozy antes de volver a generar.';
const INVALID_URL = 'Usá una URL local como http://127.0.0.1:17223.';
const CONNECT_FIRST = 'Conectá el Cozy Studio correspondiente a esta solicitud.';

class LinkPersistenceError extends Error {
  constructor() {
    super(
      'No se pudo guardar el vínculo local. Volvé a intentar guardar antes de enviar otra solicitud.',
    );
  }
}

function parsePanelLink(
  link: CozyGenerationLink | null | undefined,
  promptId: string,
): CozyGenerationLink | null {
  if (!link) return null;
  const restored = parseCozyGenerationLink(link);
  if (restored.promptId !== promptId) throw new Error('prompt');
  return restored;
}

function chosenProvider(value: string | undefined): string | undefined {
  if (!value || value === 'google' || value === 'dry_run') return undefined;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(value)) return undefined;
  return value;
}

function connectionLabel(connection: CozyConnectionState): string {
  if (connection.phase === 'idle') return 'Sin conectar';
  if (connection.phase === 'connecting') return 'Conectando…';
  if (connection.phase === 'error')
    return connection.mcpAccess === 'off' ? 'Acceso desactivado' : 'Sin conexión';
  if (connection.status.mcpAccess === 'write') return 'Conectado';
  if (connection.status.mcpAccess === 'read') return 'Sólo lectura';
  if (connection.status.mcpAccess === 'organize') return 'Sin generación';
  return 'Acceso desactivado';
}

function sameCatalog(
  current: readonly CozyCatalogImage[],
  next: readonly CozyCatalogImage[],
): boolean {
  return (
    current.length === next.length &&
    current.every((image, index) => {
      const other = next[index];
      return (
        image.id === other?.id &&
        image.publicUrl === other.publicUrl &&
        image.thumbnailUrl === other.thumbnailUrl
      );
    })
  );
}

function CozyResultImage({
  id,
  image,
  digest,
}: {
  id: string;
  image?: CozyCatalogImage;
  digest?: string;
}) {
  const [localUrl, setLocalUrl] = useState<string>();
  const [copyError, setCopyError] = useState(false);
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    setLocalUrl(undefined);
    setCopyError(false);
    if (digest)
      void readCozyAsset(digest)
        .then((record) => {
          if (!active) return;
          if (!record) {
            setCopyError(true);
            return;
          }
          url = URL.createObjectURL(
            new Blob([new Uint8Array(record.bytes)], { type: record.mimeType }),
          );
          setLocalUrl(url);
        })
        .catch(() => {
          if (active) setCopyError(true);
        });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [digest]);
  const source = digest && !copyError ? localUrl : (image?.thumbnailUrl ?? image?.publicUrl);
  return (
    <>
      {source ? (
        <a
          href={localUrl ?? image?.publicUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Abrir imagen ${id}${localUrl ? ' guardada localmente' : ' en Cozy'}`}
          className="relative block overflow-hidden rounded-lg border border-app-line bg-app-inset"
        >
          <img
            src={source}
            alt="Imagen generada en Cozy Studio"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="aspect-square w-full object-cover"
          />
          <ExternalLink
            aria-hidden="true"
            className="absolute bottom-1 right-1 h-3 w-3 text-app-text drop-shadow"
          />
        </a>
      ) : (
        <p className="grid aspect-square place-items-center rounded-lg bg-app-inset p-3 text-center text-xs text-app-muted">
          {digest && !copyError ? 'Abriendo copia…' : 'Conectá Cozy para ver esta imagen.'}
        </p>
      )}
      {localUrl && <p className="text-xs text-app-accent">Copia local</p>}
      {copyError && (
        <p role="status" className="text-xs text-app-warning">
          No se pudo abrir la copia local.
        </p>
      )}
    </>
  );
}

export function CozyStudioPanel({
  promptId,
  prompt,
  analysisId,
  aspectRatio = '1:1',
  imageSize = '1K',
  referenceImage,
  link,
  onLinkChange,
  disabled = false,
}: CozyStudioPanelProps) {
  const draftUrl = useCozyStore((state) => state.draftUrl);
  const connection = useCozyStore((state) => state.connection);
  const rememberedProvider = chosenProvider(
    useSettingsStore((state) => state.globalSettings.cozyProviderId),
  );
  const [activeLink, setActiveLink] = useState<CozyGenerationLink | null>(() => {
    try {
      return parsePanelLink(link, promptId);
    } catch {
      return null;
    }
  });
  const [invalidLink, setInvalidLink] = useState(() => {
    try {
      parsePanelLink(link, promptId);
      return false;
    } catch {
      return true;
    }
  });
  const activeLinkRef = useRef(activeLink);
  const [providerOverride, setProviderOverride] = useState<string | null>(null);
  const [images, setImages] = useState<readonly CozyCatalogImage[]>([]);
  const [referenceIds, setReferenceIds] = useState<readonly string[]>([]);
  const [useSourceImage, setUseSourceImage] = useState(false);
  const [hasMoreImages, setHasMoreImages] = useState(false);
  const [error, setError] = useState<string | null>(invalidLink ? INVALID_LINK : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [visible, setVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  );
  const [connectionOpen, setConnectionOpen] = useState(
    () => useCozyStore.getState().connection.phase !== 'ready',
  );
  const abortRef = useRef<AbortController | null>(null);
  const pollAbort = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const queue = useRef(Promise.resolve());
  const mutationGen = useRef(0);
  const observeSeq = useRef(0);
  const appliedSeq = useRef(0);
  const hydratedRef = useRef<string | null>(null);
  const onLinkChangeRef = useRef(onLinkChange);
  onLinkChangeRef.current = onLinkChange;

  const providerId =
    activeLink && !isCozyLinkSettled(activeLink)
      ? activeLink.request.providerId
      : (providerOverride ?? activeLink?.request.providerId ?? rememberedProvider ?? 'chatgpt');

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abortRef.current?.abort();
      pollAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    if (connection.phase === 'ready') setConnectionOpen(false);
    else if (connection.phase === 'error' || connection.phase === 'idle') setConnectionOpen(true);
  }, [connection.phase]);

  useEffect(() => {
    try {
      const restored = parsePanelLink(link, promptId);
      if (activeLinkRef.current?.requestId !== restored?.requestId) {
        setImages([]);
        setHasMoreImages(false);
        hydratedRef.current = null;
        appliedSeq.current = 0;
      }
      activeLinkRef.current = restored;
      setActiveLink(restored);
      setInvalidLink(false);
      if (!restored) setError((current) => (current === INVALID_LINK ? null : current));
    } catch {
      activeLinkRef.current = null;
      setActiveLink(null);
      setInvalidLink(true);
      setError(INVALID_LINK);
    }
  }, [link, promptId]);

  const connectedUrl = connection.phase === 'ready' ? connection.baseUrl : null;
  useEffect(() => {
    if (connectedUrl && activeLinkRef.current?.baseUrl === connectedUrl) return;
    setImages([]);
    setHasMoreImages(false);
  }, [connectedUrl, activeLink?.baseUrl, activeLink?.requestId]);

  const commit = (produce: (latest: CozyGenerationLink | null) => CozyGenerationLink | null) => {
    const run = queue.current.then(async () => {
      const next = produce(activeLinkRef.current);
      if (!next) return;
      try {
        await onLinkChangeRef.current(next);
      } catch {
        throw new LinkPersistenceError();
      }
      activeLinkRef.current = next;
      if (alive.current) setActiveLink(next);
    });
    queue.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const reportError = (failure: unknown, client?: CozyStudioClient) => {
    if (!alive.current) return;
    if (failure instanceof CozyStudioClientError) {
      if (client) {
        const current = useCozyStore.getState().connection;
        if (current.phase !== 'ready' || current.client !== client) return;
        useCozyStore.getState().reportFailure(client, failure);
        if (useCozyStore.getState().connection.phase === 'error') {
          setError(null);
          return;
        }
      }
      setError(failure.message);
      return;
    }
    setError(
      failure instanceof LinkPersistenceError
        ? failure.message
        : 'No se pudo preparar la solicitud. Revisá la prompt y las opciones seleccionadas.',
    );
  };

  const runAction = async (name: string, action: (signal: AbortSignal) => Promise<void>) => {
    if (abortRef.current || disabled) return;
    const startedConnection = useCozyStore.getState().connection;
    mutationGen.current += 1;
    pollAbort.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(name);
    setError(null);
    try {
      await action(controller.signal);
    } catch (failure) {
      reportError(
        failure,
        startedConnection.phase === 'ready' ? startedConnection.client : undefined,
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (alive.current) setBusy(null);
    }
  };

  const requireClient = (captured?: CozyGenerationLink) => {
    const current = useCozyStore.getState().connection;
    if (current.phase !== 'ready' || (captured && captured.baseUrl !== current.baseUrl)) {
      throw new CozyStudioClientError('invalid_request', CONNECT_FIRST);
    }
    return current.client;
  };

  const rememberProvider = (id: string) => {
    if (!chosenProvider(id) || useSettingsStore.getState().globalSettings.cozyProviderId === id)
      return;
    useSettingsStore.getState().updateGlobalSettings({ cozyProviderId: id });
  };

  const applyObservation = async (
    signal: AbortSignal,
    automatic: boolean,
    epoch: number,
    startedGen: number,
    seq: number,
    observation: CozyObservation,
    page: { images: readonly CozyCatalogImage[]; hasMore: boolean } | null,
  ) => {
    const hydrateKey = `${epoch}:${observation.requestId}`;
    const markHydrated =
      automatic && (observation.status === 'completed' || observation.status === 'partial');
    await commit((latest) => {
      const ready = useCozyStore.getState().connection;
      if (
        signal.aborted ||
        !latest ||
        !isCurrentCozyObservation({
          mounted: !automatic || alive.current,
          epoch: ready.phase === 'ready' ? ready.epoch : -1,
          observedEpoch: epoch,
          generation: mutationGen.current,
          observedGeneration: startedGen,
          connectedBaseUrl: ready.phase === 'ready' ? ready.baseUrl : null,
          link: latest,
          observation,
          seq,
          appliedSeq: appliedSeq.current,
        })
      )
        return null;
      if (markHydrated) hydratedRef.current = hydrateKey;
      appliedSeq.current = seq;
      return mergeCozyObservation(latest, observation);
    });
    const ready = useCozyStore.getState().connection;
    const sameSession =
      alive.current &&
      startedGen === mutationGen.current &&
      ready.phase === 'ready' &&
      ready.epoch === epoch &&
      activeLinkRef.current?.requestId === observation.requestId;
    const settled =
      activeLinkRef.current?.status === 'completed' || activeLinkRef.current?.status === 'partial';
    if (markHydrated && (!sameSession || !settled)) hydratedRef.current = null;
    if (!sameSession) return;
    if (page) {
      setImages((current) => (sameCatalog(current, page.images) ? current : page.images));
      setHasMoreImages(page.hasMore);
    }
  };

  const observeReceipt = async (
    signal: AbortSignal,
    automatic: boolean,
  ): Promise<CozyBatchStatus | null> => {
    const startedGen = mutationGen.current;
    const seq = ++observeSeq.current;
    const current = useCozyStore.getState().connection;
    if (current.phase !== 'ready') {
      if (automatic) return null;
      throw new CozyStudioClientError('invalid_request', CONNECT_FIRST);
    }
    const captured = activeLinkRef.current;
    if (!captured || captured.baseUrl !== current.baseUrl) {
      if (automatic) return null;
      throw new CozyStudioClientError('invalid_request', CONNECT_FIRST);
    }
    const epoch = current.epoch;
    try {
      const batch = await current.client.batch(captured.batchId ?? captured.requestId, signal);
      const wantCatalog =
        !automatic || ['queued', 'running', 'completed', 'partial'].includes(batch.status);
      const page = wantCatalog
        ? await current.client.catalog(
            { workspaceId: batch.workspaceId, batchId: batch.id },
            signal,
          )
        : null;
      if (signal.aborted || startedGen !== mutationGen.current) return null;
      const observation: CozyObservation = {
        baseUrl: current.baseUrl,
        requestId: captured.requestId,
        batchId: batch.id,
        cozyWorkspaceId: batch.workspaceId,
        jobIds: batch.jobs.map((job) => job.id),
        status: batch.status,
        ...(page ? { catalogImageIds: page.images.map((image) => image.id) } : {}),
      };
      await applyObservation(signal, automatic, epoch, startedGen, seq, observation, page);
      return batch.status;
    } catch (failure) {
      if (
        signal.aborted ||
        (failure instanceof CozyStudioClientError && failure.code === 'cancelled')
      )
        return null;
      if (automatic && (!alive.current || startedGen !== mutationGen.current)) return null;
      if (!automatic) throw failure;
      reportError(failure, current.client);
      return null;
    }
  };
  const observeRef = useRef(observeReceipt);
  observeRef.current = observeReceipt;

  const access: CozyMcpAccess | null =
    connection.phase === 'ready'
      ? connection.status.mcpAccess
      : connection.phase === 'error'
        ? (connection.mcpAccess ?? null)
        : null;
  const connectionEpoch = connection.phase === 'idle' ? 0 : connection.epoch;
  const monitorMode = cozyMonitorMode({
    visible,
    access: connection.phase === 'ready' ? connection.status.mcpAccess : null,
    status: activeLink && connectedUrl === activeLink.baseUrl ? activeLink.status : null,
    batchId: activeLink?.batchId ?? null,
    mutating: Boolean(busy),
    hydrated: Boolean(
      activeLink && hydratedRef.current === `${connectionEpoch}:${activeLink.requestId}`,
    ),
  });

  useEffect(() => {
    if (monitorMode === 'idle' || !activeLink?.requestId) return undefined;
    const requestId = activeLink.requestId;
    if (monitorMode === 'hydrate' && hydratedRef.current === `${connectionEpoch}:${requestId}`)
      return undefined;
    const controller = new AbortController();
    pollAbort.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
      if (pollAbort.current === controller) pollAbort.current = null;
    };
    const run = async () => {
      const status = await observeRef.current(controller.signal, true);
      if (stopped || status === null) return;
      if (monitorMode === 'poll' && (status === 'queued' || status === 'running')) {
        timer = setTimeout(() => void run(), COZY_MONITOR_DELAY_MS);
      }
    };
    void run();
    return stop;
  }, [monitorMode, connectionEpoch, activeLink?.requestId]);

  const startConnect = (address: string) => {
    if (disabled || busy || connection.phase === 'connecting') return;
    let normalized: string;
    try {
      normalized = normalizeCozyBaseUrl(address);
    } catch {
      setError(INVALID_URL);
      setConnectionOpen(true);
      return;
    }
    setError(null);
    if (useCozyStore.getState().draftUrl !== normalized)
      useCozyStore.getState().setDraftUrl(normalized);
    void useCozyStore.getState().connect(normalized);
  };

  const acceptBatch = async (captured: CozyGenerationLink, signal: AbortSignal) => {
    const client = requireClient(captured);
    try {
      const batch = await client.generate(captured.request, signal);
      await commit((latest) =>
        latest?.requestId === captured.requestId
          ? updateCozyGenerationLink(latest, {
              batchId: batch.id,
              cozyWorkspaceId: batch.workspaceId,
              jobIds: batch.jobs.map((job) => job.id),
              status: batch.status,
              lastError: undefined,
            })
          : null,
      );
    } catch (failure) {
      if (failure instanceof CozyStudioClientError) {
        const definitelyRejected =
          failure.code === 'access_denied' || failure.code === 'invalid_request';
        await commit((latest) =>
          latest?.requestId === captured.requestId
            ? updateCozyGenerationLink(latest, {
                status: definitelyRejected ? 'rejected' : 'unknown',
                lastError: { code: failure.code, message: failure.message },
              })
            : null,
        );
      }
      throw failure;
    }
  };

  const generate = () =>
    runAction('generate', async (signal) => {
      const client = requireClient();
      if (invalidLink || (activeLinkRef.current && !isCozyLinkSettled(activeLinkRef.current)))
        return;
      const knownCatalogIds = [
        ...new Set([
          ...images.map((image) => image.id),
          ...(activeLinkRef.current?.catalogImageIds ?? []),
        ]),
      ];
      const selectedReferences = [...referenceIds];
      if (useSourceImage && referenceImage) {
        const imported = await client.importReference(
          {
            mimeType: referenceImage.mimeType,
            base64: await ensureBase64Data(referenceImage),
          },
          signal,
        );
        signal.throwIfAborted();
        knownCatalogIds.push(imported.catalogImageId);
        if (!selectedReferences.includes(imported.catalogImageId))
          selectedReferences.push(imported.catalogImageId);
      }
      const request = createCozyGenerateRequest({
        prompt,
        providerId,
        aspectRatio,
        imageSize,
        ...(selectedReferences.length ? { referenceIds: selectedReferences, knownCatalogIds } : {}),
      });
      rememberProvider(providerId);
      const captured = createCozyGenerationLink({
        promptId,
        analysisId,
        baseUrl: client.baseUrl,
        request,
      });
      await commit(() => captured);
      setImages([]);
      setHasMoreImages(false);
      hydratedRef.current = null;
      await acceptBatch(captured, signal);
    });

  const retry = () =>
    runAction('retry', async (signal) => {
      const captured = activeLinkRef.current;
      if (!captured || captured.batchId) return;
      requireClient(captured);
      await commit((latest) =>
        latest?.requestId === captured.requestId ? updateCozyGenerationLink(latest, {}) : null,
      );
      const latest = activeLinkRef.current;
      if (latest?.requestId === captured.requestId) await acceptBatch(latest, signal);
    });

  const refresh = () =>
    runAction('refresh', async (signal) => {
      if (activeLinkRef.current) await observeReceipt(signal, false);
    });

  const cancel = () =>
    runAction('cancel', async (signal) => {
      const captured = activeLinkRef.current;
      if (!captured) return;
      const client = requireClient(captured);
      for (const jobId of captured.jobIds) await client.cancel(jobId, signal);
      await observeReceipt(signal, false);
    });

  const currentProvider =
    connection.phase === 'ready'
      ? connection.providers.find(
          (provider) => provider.providerId === providerId && provider.providerId !== 'dry_run',
        )
      : undefined;
  const readyToWrite = connection.phase === 'ready' && access === 'write';
  const linkConnected = Boolean(activeLink && connectedUrl === activeLink.baseUrl);
  const unsettled = Boolean(activeLink && !isCozyLinkSettled(activeLink));
  const canRetry = Boolean(
    activeLink && !activeLink.batchId && activeLink.lastError?.code !== 'conflict',
  );
  const canCancel = Boolean(
    activeLink && ['queued', 'running'].includes(activeLink.status) && activeLink.jobIds.length > 0,
  );
  const blocked = Boolean(busy) || disabled;
  const connectionError = connection.phase === 'error' ? connection.message : null;
  const visibleError = error ?? connectionError ?? activeLink?.lastError?.message;
  const resultIds = [
    ...new Set([...(activeLink?.catalogImageIds ?? []), ...images.map((image) => image.id)]),
  ];
  let draftTarget: string | null = null;
  try {
    draftTarget = normalizeCozyBaseUrl(draftUrl);
  } catch {
    draftTarget = null;
  }
  const activeTarget =
    connection.phase === 'ready' || connection.phase === 'connecting'
      ? connection.baseUrl
      : draftTarget;
  const showReceiptConnect = Boolean(activeLink && activeTarget !== activeLink.baseUrl);
  const showComposer =
    connection.phase === 'ready' && (!activeLink || linkConnected || isCozyLinkSettled(activeLink));
  const reconnecting = connection.phase === 'ready' && draftTarget === connection.baseUrl;

  return (
    <section
      aria-label="Generación con Cozy Studio"
      className="min-w-0 space-y-3 rounded-xl border border-app-line bg-black/25 p-3"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <Coffee aria-hidden="true" className="h-4 w-4 shrink-0 text-app-accent" />
        <span className="font-semibold text-app-text">Cozy Studio</span>
        <span role="status" className="ml-auto shrink-0 text-xs text-app-muted">
          {connectionLabel(connection)}
        </span>
      </div>
      <details
        open={connectionOpen}
        className="min-w-0 rounded-lg border border-app-line bg-app-inset"
      >
        <summary
          className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-2.5 text-xs font-medium text-app-text [&::-webkit-details-marker]:hidden"
          onClick={(event) => {
            event.preventDefault();
            setConnectionOpen((open) => !open);
          }}
        >
          <ChevronRight
            aria-hidden="true"
            className={`h-3.5 w-3.5 shrink-0 text-app-muted transition-transform ${connectionOpen ? 'rotate-90' : ''}`}
          />
          <span>Conexión</span>
          {connection.phase === 'ready' && (
            <span className="min-w-0 flex-1 truncate text-xs font-normal text-app-muted">
              {connection.baseUrl}
            </span>
          )}
        </summary>
        <div className="space-y-2 px-2.5 pb-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              aria-label="Dirección local de Cozy Studio"
              value={draftUrl}
              onChange={(event) => useCozyStore.getState().setDraftUrl(event.target.value)}
              disabled={blocked || connection.phase === 'connecting'}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              className="min-h-11 w-full min-w-0 flex-1 rounded-lg border border-app-line bg-app-inset px-2.5 py-2 text-xs text-app-text outline-none focus:border-brand-500/60"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11 w-full sm:w-auto"
              onClick={() => startConnect(draftUrl)}
              disabled={blocked || connection.phase === 'connecting'}
              isLoading={connection.phase === 'connecting'}
              icon={<Link className="h-3.5 w-3.5" />}
            >
              {reconnecting ? 'Reconectar' : 'Conectar'}
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-app-muted">
            Conectar consulta el estado de Studio y los proveedores disponibles.
          </p>
          <p className="text-xs leading-relaxed text-app-muted">
            Se envía la prompt actual. Las referencias se guardan en el catálogo de Cozy antes de
            generar.
          </p>
        </div>
      </details>
      {(access === 'read' || access === 'organize' || access === 'off') && (
        <p role="status" className="text-xs leading-relaxed text-app-warning/90">
          En los ajustes de Cozy, cambiá Agent access (MCP) a Generate and cancel para generar desde
          aquí. Después reconectá.
        </p>
      )}
      {showComposer && connection.phase === 'ready' && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 text-xs text-app-muted">
            Proveedor en Cozy
            <select
              aria-label="Proveedor de imágenes en Cozy"
              value={providerId}
              onChange={(event) => {
                setProviderOverride(event.target.value);
                rememberProvider(event.target.value);
              }}
              disabled={blocked || unsettled}
              className="mt-1 block min-h-11 w-full rounded-lg border border-app-line bg-app-surface px-2 py-2 text-xs text-app-text"
            >
              {!connection.providers.some(
                (provider) =>
                  provider.providerId === providerId && provider.providerId !== 'dry_run',
              ) && <option value={providerId}>{providerId} — no disponible</option>}
              {connection.providers
                .filter((provider) => provider.providerId !== 'dry_run')
                .map((provider: CozyProvider) => (
                  <option
                    key={provider.providerId}
                    value={provider.providerId}
                    disabled={!provider.hasAdapter || !provider.canExecute}
                  >
                    {provider.label}
                    {provider.canExecute ? '' : ' — sin configurar'}
                  </option>
                ))}
            </select>
          </label>
          <span className="shrink-0 text-xs text-app-muted sm:pb-3">
            {aspectRatio} · {imageSize} · 1 imagen
          </span>
        </div>
      )}
      {referenceImage?.mimeType.startsWith('image/') && (
        <label className="flex min-w-0 items-center gap-2 text-xs text-app-text">
          <input
            type="checkbox"
            checked={useSourceImage}
            disabled={blocked || unsettled}
            onChange={(event) => setUseSourceImage(event.target.checked)}
          />
          Usar la imagen analizada como referencia
        </label>
      )}
      {activeLink && (
        <div className="min-w-0 space-y-2 rounded-lg border border-app-line bg-app-text/5 p-2.5">
          <div
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-app-text"
            aria-live="polite"
          >
            <span>{STATUS_LABELS[activeLink.status]}</span>
            <span className="text-app-muted">
              {activeLink.request.providerId} · {activeLink.catalogImageIds.length} resultados
            </span>
          </div>
          {showReceiptConnect && (
            <div className="space-y-2">
              <p className="break-all text-xs leading-relaxed text-app-text">
                Esta solicitud está en {activeLink.baseUrl}. Conectá esa dirección para consultarla.
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11 w-full sm:w-auto"
                onClick={() => startConnect(activeLink.baseUrl)}
                disabled={blocked || connection.phase === 'connecting'}
                isLoading={connection.phase === 'connecting'}
                icon={<Link className="h-3.5 w-3.5" />}
              >
                Conectar a esta solicitud
              </Button>
            </div>
          )}
          {activeLink.request.prompt !== prompt && unsettled && (
            <p className="text-xs text-app-warning/80">
              La prompt cambió. Esta solicitud conserva la versión enviada.
            </p>
          )}
          {(canRetry || canCancel) && (
            <div className="flex flex-wrap gap-2">
              {canRetry && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="max-w-full"
                  onClick={() => void retry()}
                  disabled={blocked || !linkConnected || !readyToWrite}
                  isLoading={busy === 'retry'}
                >
                  Reintentar misma solicitud
                </Button>
              )}
              {canCancel && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-w-full"
                  onClick={() => void cancel()}
                  disabled={blocked || !linkConnected || !readyToWrite}
                  isLoading={busy === 'cancel'}
                  icon={<Square className="h-3 w-3" />}
                >
                  Cancelar
                </Button>
              )}
            </div>
          )}
          {activeLink.status === 'needs_review' && (
            <p className="text-xs text-app-warning/80">
              Abrí el trabajo en Cozy y resolvé la revisión antes de continuar.
            </p>
          )}
          <details className="rounded-lg border border-app-line">
            <summary className="min-h-11 cursor-pointer px-1 py-2 text-xs text-app-muted">
              Detalles de la solicitud
            </summary>
            <div className="space-y-1 px-1 pb-2 text-xs text-app-muted">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="max-w-full"
                onClick={() => void refresh()}
                disabled={blocked || !linkConnected}
                isLoading={busy === 'refresh'}
                icon={<RefreshCw className="h-3 w-3" />}
              >
                Actualizar estado
              </Button>
              <p className="break-all font-mono">{activeLink.requestId}</p>
              <p className="break-all">{activeLink.baseUrl}</p>
              {activeLink.jobIds.length > 0 && (
                <p className="break-all font-mono">{activeLink.jobIds.join(', ')}</p>
              )}
            </div>
          </details>
        </div>
      )}
      {visibleError && (
        <p role="alert" className="text-xs leading-relaxed text-app-danger">
          {visibleError}
        </p>
      )}
      {resultIds.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {resultIds.map((id) => {
            const image = images.find((item) => item.id === id);
            const copy = activeLink?.localCopies?.find((item) => item.catalogImageId === id);
            return (
              <div key={id} className="min-w-0 space-y-1">
                <CozyResultImage id={id} image={image} digest={copy?.sha256} />
                <label className="flex min-w-0 items-center gap-1 text-xs text-app-muted">
                  <input
                    type="checkbox"
                    checked={referenceIds.includes(id)}
                    disabled={blocked || unsettled}
                    onChange={() =>
                      setReferenceIds((current) =>
                        current.includes(id)
                          ? current.filter((item) => item !== id)
                          : [...current, id],
                      )
                    }
                  />
                  Referencia
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full max-w-full"
                  disabled={blocked || !activeLink || !image || Boolean(copy)}
                  onClick={() =>
                    void runAction(`copy-${id}`, async (signal) => {
                      const captured = activeLinkRef.current;
                      if (!captured || !image) return;
                      const client = requireClient(captured);
                      const existing = await listCozyAssetIndex();
                      const saved = await client.copyCatalogImage(
                        image,
                        captured.requestId,
                        existing,
                        { signal },
                      );
                      await saveCozyAsset(saved.record);
                      await commit((latest) =>
                        latest?.requestId === captured.requestId
                          ? updateCozyGenerationLink(latest, {
                              localCopies: [
                                ...(latest.localCopies ?? []).filter(
                                  (item) => item.catalogImageId !== id,
                                ),
                                { catalogImageId: id, sha256: saved.record.sha256 },
                              ],
                            })
                          : null,
                      );
                    })
                  }
                >
                  {copy ? 'Copia guardada' : 'Conservar copia'}
                </Button>
              </div>
            );
          })}
        </div>
      )}
      {hasMoreImages && (
        <p className="text-xs text-app-muted">
          Hay más resultados disponibles en el catálogo de Cozy.
        </p>
      )}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11 w-full"
        onClick={() => void generate()}
        isLoading={busy === 'generate'}
        icon={<WandSparkles className="h-3.5 w-3.5" />}
        disabled={
          blocked ||
          invalidLink ||
          unsettled ||
          !readyToWrite ||
          !currentProvider?.hasAdapter ||
          !currentProvider.canExecute ||
          !prompt.trim()
        }
      >
        {activeLink && isCozyLinkSettled(activeLink)
          ? 'Generar otra imagen en Cozy'
          : 'Generar en Cozy'}
      </Button>
    </section>
  );
}
