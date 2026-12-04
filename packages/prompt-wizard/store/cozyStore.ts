import { getStudioApiBase } from '../../../services/studio-api/http';
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import {
  COZY_DEFAULT_BASE_URL,
  normalizeCozyBaseUrl,
  updateCozyGenerationLink,
  type CozyBatchStatus,
  type CozyGenerationLink,
  type CozyMcpAccess,
  type CozyProvider,
  type CozyStatus,
} from '../domain/integrations/cozy';
import { CozyStudioClient, CozyStudioClientError } from '../services/cozyStudioClient';

/** Wait until the previous status read finishes, then pause before the next one. */
export const COZY_MONITOR_DELAY_MS = 3_000;

export type CozyClientFactory = (baseUrl: string) => CozyStudioClient;

export type CozyConnectionState =
  | { phase: 'idle' }
  | { phase: 'connecting'; baseUrl: string; epoch: number }
  | {
      phase: 'ready';
      baseUrl: string;
      epoch: number;
      client: CozyStudioClient;
      status: CozyStatus;
      providers: readonly CozyProvider[];
    }
  | { phase: 'error'; baseUrl: string; epoch: number; message: string; mcpAccess?: CozyMcpAccess };

export interface CozyObservation {
  readonly baseUrl: string;
  readonly requestId: string;
  readonly batchId: string;
  readonly cozyWorkspaceId?: string;
  readonly jobIds: readonly string[];
  readonly status: CozyBatchStatus;
  readonly catalogImageIds?: readonly string[];
}

export type CozyMonitorMode = 'poll' | 'hydrate' | 'idle';

interface CozyStoreState {
  draftUrl: string;
  connection: CozyConnectionState;
  setDraftUrl: (value: string) => void;
  connect: (address: string) => Promise<void>;
  reportFailure: (client: CozyStudioClient, failure: CozyStudioClientError) => void;
}

const INVALID_URL = 'Usá una URL local como http://127.0.0.1:17223.';

function sameIdSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const seen = new Set(right);
  return left.every((id) => seen.has(id));
}

function mergedIds(current: readonly string[], extra: readonly string[]): string[] {
  const seen = new Set(current);
  const next = [...current];
  for (const id of extra) {
    if (seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next;
}

/** Whether an in-flight read still belongs to the mounted card and the connected address. */
export function isCurrentCozyObservation(input: {
  mounted: boolean;
  epoch: number;
  observedEpoch: number;
  generation: number;
  observedGeneration: number;
  connectedBaseUrl: string | null;
  link: CozyGenerationLink | null;
  observation: CozyObservation;
  seq: number;
  appliedSeq: number;
}): boolean {
  return (
    input.mounted &&
    input.generation === input.observedGeneration &&
    input.seq > input.appliedSeq &&
    input.epoch === input.observedEpoch &&
    input.connectedBaseUrl !== null &&
    input.connectedBaseUrl === input.observation.baseUrl &&
    input.link !== null &&
    input.link.baseUrl === input.observation.baseUrl &&
    input.link.requestId === input.observation.requestId
  );
}

/** Apply a status read onto the latest receipt. Null means the stored receipt stays untouched. */
export function mergeCozyObservation(
  current: CozyGenerationLink,
  observation: CozyObservation,
): CozyGenerationLink | null {
  if (current.baseUrl !== observation.baseUrl || current.requestId !== observation.requestId)
    return null;
  const catalogImageIds = observation.catalogImageIds
    ? mergedIds(current.catalogImageIds, observation.catalogImageIds)
    : current.catalogImageIds;
  const unchanged =
    current.status === observation.status &&
    current.batchId === observation.batchId &&
    current.cozyWorkspaceId === (observation.cozyWorkspaceId ?? current.cozyWorkspaceId) &&
    sameIdSet(current.jobIds, observation.jobIds) &&
    sameIdSet(current.catalogImageIds, catalogImageIds) &&
    current.lastError === undefined;
  if (unchanged) return null;
  return updateCozyGenerationLink(current, {
    batchId: observation.batchId,
    ...(observation.cozyWorkspaceId ? { cozyWorkspaceId: observation.cozyWorkspaceId } : {}),
    jobIds: observation.jobIds,
    status: observation.status,
    ...(observation.catalogImageIds ? { catalogImageIds } : {}),
    lastError: undefined,
  });
}

export function cozyMonitorMode(input: {
  visible: boolean;
  access: CozyMcpAccess | null;
  status: CozyGenerationLink['status'] | null;
  batchId: string | null;
  mutating: boolean;
  hydrated: boolean;
}): CozyMonitorMode {
  if (!input.visible || input.mutating || !input.access || input.access === 'off') return 'idle';
  if (!input.batchId || !input.status) return 'idle';
  if (input.status === 'queued' || input.status === 'running') return 'poll';
  if ((input.status === 'completed' || input.status === 'partial') && !input.hydrated)
    return 'hydrate';
  return 'idle';
}

export function createCozyStore(
  createClient: CozyClientFactory = (baseUrl) => new CozyStudioClient({ baseUrl }),
): UseBoundStore<StoreApi<CozyStoreState>> {
  const studioUrl = typeof window === 'undefined' ? COZY_DEFAULT_BASE_URL : getStudioApiBase();
  let epoch = 0;
  let controller: AbortController | null = null;
  return create<CozyStoreState>((set, get) => ({
    draftUrl: studioUrl,
    connection: { phase: 'idle' },
    setDraftUrl: (value) => set({ draftUrl: value }),
    reportFailure: (client, failure) => {
      const current = get().connection;
      if (current.phase !== 'ready' || current.client !== client) return;
      if (
        failure.code === 'access_denied' &&
        (failure.mcpAccess === 'read' || failure.mcpAccess === 'organize')
      ) {
        set({
          connection: { ...current, status: { ...current.status, mcpAccess: failure.mcpAccess } },
        });
        return;
      }
      if (!['unavailable', 'timeout', 'invalid_response', 'access_denied'].includes(failure.code))
        return;
      set({
        connection: {
          phase: 'error',
          baseUrl: current.baseUrl,
          epoch: ++epoch,
          message: failure.message,
          ...(failure.mcpAccess ? { mcpAccess: failure.mcpAccess } : {}),
        },
      });
    },
    connect: async (address) => {
      let baseUrl: string;
      try {
        baseUrl = normalizeCozyBaseUrl(address);
      } catch {
        const current = get().connection;
        if (current.phase === 'ready' || current.phase === 'connecting') return;
        set({
          connection: {
            phase: 'error',
            baseUrl: studioUrl,
            epoch,
            message: INVALID_URL,
          },
        });
        return;
      }
      controller?.abort();
      const ticket = ++epoch;
      const next = new AbortController();
      controller = next;
      set({
        draftUrl: baseUrl,
        connection: { phase: 'connecting', baseUrl, epoch: ticket },
      });
      try {
        const client = createClient(baseUrl);
        const status = await client.status(next.signal);
        if (ticket !== epoch) return;
        if (!status.ok) {
          throw new CozyStudioClientError(
            'unavailable',
            'Cozy está abierto, pero su backend no está listo.',
          );
        }
        const providers = await client.providers(next.signal);
        // A slower response for the previous address must not replace this connection.
        if (ticket !== epoch) return;
        set({
          draftUrl: client.baseUrl,
          connection: {
            phase: 'ready',
            baseUrl: client.baseUrl,
            epoch: ticket,
            client,
            status,
            providers,
          },
        });
      } catch (error) {
        if (ticket !== epoch) return;
        const failure =
          error instanceof CozyStudioClientError
            ? error
            : new CozyStudioClientError(
                'unavailable',
                'No se pudo conectar con Cozy Studio. Abrilo en este equipo y revisá la dirección local.',
              );
        if (failure.code === 'cancelled') return;
        set({
          connection: {
            phase: 'error',
            baseUrl,
            epoch: ticket,
            message: failure.message,
            ...(failure.mcpAccess ? { mcpAccess: failure.mcpAccess } : {}),
          },
        });
      }
    },
  }));
}

export const useCozyStore = createCozyStore();
