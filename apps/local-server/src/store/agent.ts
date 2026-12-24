import { compareExtensionVersions } from '../../../../packages/shared/src/extensions';
import type { StoreErrorCode } from '../../../../packages/shared/src/store';
import { StoreError } from './errors';
import type { GiftService } from './gift';
import type { StoreService } from './service';

/** The bridge waits 120 seconds for an install; the download goes on after this answer. */
const INSTALL_WAIT_MS = 100_000;

interface AgentPack {
  id: string;
  kind: 'style-pack';
  title: string;
  version: string;
  bytes: number | null;
  installedVersion: string | null;
  updateAvailable: boolean;
}

export interface AgentStoreSource {
  id: 'store' | 'gift';
  label: string;
  note: string;
  extensions: AgentPack[];
  error: string | null;
}

const REASONS: Partial<Record<StoreErrorCode, string>> = {
  signed_out:
    'Nobody signed in to the pack store. Only the person can sign in: Settings > Styles > Discover > Sign in.',
  expired:
    'The connection with the pack store ended. Only the person can sign in again: Settings > Styles > My packs.',
};
const reasonOf = (error: unknown) =>
  error instanceof StoreError ? (REASONS[error.code] ?? error.message) : 'The store failed.';

/**
 * What agents may do with the store and the open gift: read the lists and install what the person
 * already has. Sign-in, codes, received gifts and devices belong to the person.
 */
export function createStoreAgentDoor({
  store,
  gift,
}: {
  store: Pick<StoreService, 'packs' | 'install' | 'state'> | null;
  gift: Pick<GiftService, 'state' | 'open'> | null;
}) {
  if (!store && !gift) return null;

  const storeSource = async (): Promise<AgentStoreSource> => {
    const source: AgentStoreSource = {
      id: 'store',
      label: 'My packs in the pack store',
      note: 'The packs this person already has. Install one with sourceId store, only when they ask. layers do not apply. An answer with installing means that the download goes on. When error says that only the person can sign in, tell them where.',
      extensions: [],
      error: null,
    };
    try {
      const { packs, stale } = await store!.packs();
      source.extensions = packs.map((pack) => ({
        id: pack.id,
        kind: 'style-pack',
        title: pack.title,
        version: pack.version,
        bytes: pack.bytes,
        installedVersion: pack.installedVersion,
        updateAvailable:
          pack.installedVersion !== null &&
          compareExtensionVersions(pack.version, pack.installedVersion) > 0,
      }));
      if (stale) source.error = reasonOf(new StoreError(stale, 'The store did not answer.'));
    } catch (error) {
      source.error = reasonOf(error);
    }
    return source;
  };

  const giftState = async () => {
    const found = await gift?.state();
    if (!found) return null;
    const { id, version, reason, until, bytes, phase, pack } = found;
    return {
      sourceId: 'gift' as const,
      extensionId: id,
      version,
      reason,
      until: new Date(until).toISOString(),
      bytes,
      phase,
      title: pack?.title ?? null,
      styles: pack?.styles ?? null,
    };
  };

  return {
    /** Which optional tools and settings the agent bridge announces. */
    features: [...(gift ? (['gift'] as const) : []), ...(store ? (['store'] as const) : [])],
    /** The open gift that waits in the status bar, or null. It does not ask the network. */
    gift: giftState,
    sources: async () => (store ? [await storeSource()] : []),
    async install(sourceId: string, extensionId: string) {
      if (sourceId === 'gift') {
        if (!gift || (await gift.state())?.id !== extensionId)
          throw new StoreError('missing', 'This gift is not available now. Read studio_gift.');
        const { version } = await gift.open();
        return { installed: { id: extensionId, version } };
      }
      if (!store) throw new StoreError('missing', 'This Studio has no pack store.');
      const { packs } = await store.packs().catch((error: unknown) => {
        const code = error instanceof StoreError ? error.code : 'failed';
        throw new StoreError(code, reasonOf(error));
      });
      const owned = packs.find((pack) => pack.id === extensionId);
      if (!owned)
        throw new StoreError('missing', 'This pack is not in the My packs list of this person.');
      const { done } = await store.install(owned.grant);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finished = await Promise.race([
        done,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), INSTALL_WAIT_MS);
        }),
      ]).finally(() => clearTimeout(timer));
      return finished
        ? { installed: { id: extensionId, version: finished.version } }
        : { installing: { id: extensionId, version: owned.version } };
    },
  };
}

export type StoreAgentDoor = NonNullable<ReturnType<typeof createStoreAgentDoor>>;
