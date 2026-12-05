import { create } from 'zustand';
import {
  updateCozyGenerationLink,
  type CozyBatchStatus,
  type CozyErrorCode,
  type CozyGenerationLink,
  type CozyProvider,
} from '../domain/integrations/cozy';
import { cozyGeneration, toCozyGenerationError } from '../services/cozyGeneration';
import { BatchNotReadyError, type BatchGenerationApi } from '../domain/generation/batch';

/** Wait until the previous status read finishes, then pause before the next one. */
export const COZY_MONITOR_DELAY_MS = 3_000;

export type CozyStudioState =
  | { phase: 'checking' }
  | { phase: 'ready'; providers: readonly CozyProvider[]; defaultProviderId: string }
  | { phase: 'error'; code: CozyErrorCode };

export interface CozyObservation {
  readonly requestId: string;
  readonly batchId: string;
  readonly cozyWorkspaceId: string;
  readonly jobIds: readonly string[];
  readonly status: CozyBatchStatus;
  readonly catalogImageIds?: readonly string[];
}

export type CozyMonitorMode = 'poll' | 'hydrate' | 'idle';

interface CozyStoreState extends BatchGenerationApi {
  studio: CozyStudioState;
  /** Whether the analyzed image goes as reference, per Prompt Wizard session. On by default. */
  sourceReference: Readonly<Record<string, boolean>>;
  loadStudio: () => Promise<void>;
  setSourceReference: (sessionId: string, value: boolean) => void;
}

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

/** Apply a status read onto the latest receipt. Null means the stored receipt stays untouched. */
export function mergeCozyObservation(
  current: CozyGenerationLink,
  observation: CozyObservation,
): CozyGenerationLink | null {
  if (current.requestId !== observation.requestId) return null;
  const catalogImageIds = observation.catalogImageIds
    ? mergedIds(current.catalogImageIds, observation.catalogImageIds)
    : current.catalogImageIds;
  const unchanged =
    current.status === observation.status &&
    current.batchId === observation.batchId &&
    current.cozyWorkspaceId === observation.cozyWorkspaceId &&
    sameIdSet(current.jobIds, observation.jobIds) &&
    sameIdSet(current.catalogImageIds, catalogImageIds) &&
    current.lastError === undefined;
  if (unchanged) return null;
  return updateCozyGenerationLink(current, {
    batchId: observation.batchId,
    cozyWorkspaceId: observation.cozyWorkspaceId,
    jobIds: observation.jobIds,
    status: observation.status,
    catalogImageIds,
    lastError: undefined,
  });
}

export function cozyMonitorMode(input: {
  visible: boolean;
  status: CozyGenerationLink['status'] | null;
  batchId: string | null;
  mutating: boolean;
  hydrated: boolean;
}): CozyMonitorMode {
  if (!input.visible || input.mutating || !input.batchId || !input.status) return 'idle';
  if (input.status === 'queued' || input.status === 'running') return 'poll';
  if ((input.status === 'completed' || input.status === 'partial') && !input.hydrated)
    return 'hydrate';
  return 'idle';
}

let loading: Promise<void> | null = null;

export const useCozyStore = create<CozyStoreState>((set) => ({
  studio: { phase: 'checking' },
  sourceReference: {},
  loadStudio: () => {
    loading ??= (async () => {
      set({ studio: { phase: 'checking' } });
      try {
        const { providers, defaultProviderId } = await cozyGeneration.providers();
        set({ studio: { phase: 'ready', providers, defaultProviderId } });
      } catch (error) {
        set({ studio: { phase: 'error', code: toCozyGenerationError(error).code } });
      } finally {
        loading = null;
      }
    })();
    return loading;
  },
  setSourceReference: (sessionId, value) =>
    set((state) => ({ sourceReference: { ...state.sourceReference, [sessionId]: value } })),
  // Contract slots; the batch module implements both.
  planBatch: () => Promise.reject(new BatchNotReadyError()),
  generateBatch: () => Promise.reject(new BatchNotReadyError()),
}));
