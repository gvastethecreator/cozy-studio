import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { compareExtensionVersions } from '../../../../packages/shared/src/extensions';
import type {
  StoreCodePreview,
  StoreDevice,
  StoreErrorCode,
  StoreGiftOffer,
  StoreInstall,
  StoreLayerName,
  StorePack,
  StorePacksResponse,
  StoreReleaseManifest,
  StoreState,
} from '../../../../packages/shared/src/store';
import { isRecord } from '../../../../packages/shared/src/types';
import type { ExtensionStore } from '../extensionStore';
import type { ProviderSecretStore } from '../providers/secretStore';
import { createStoreClient, readLimited } from './client';
import type { StoreConfig } from './config';
import { createStoreConnector, type ConnectLanguage } from './connect';
import { assertSpace, clearParts, downloadSigned, partPath } from './download';
import { StoreError } from './errors';
import {
  installSignedPack,
  occupied,
  packInPlace,
  type InstallGuard,
  type PackSource,
} from './install';
import { createStoreSession } from './session';
import { verifyRelease } from './signatures';

const ID = /^[\w-]{1,100}$/;
const PACK_CODE = /^[A-Z]{3}$/;
const EXTENSION_ID = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const PICTURE_BYTES = 2 * 1024 * 1024;
const PICTURE_TYPES = ['image/png', 'image/webp', 'image/jpeg', 'image/avif'];
const ALBUM_MS = 10 * 60_000;

/** One owned pack as the store lists it. */
interface OwnedPack {
  grant: string;
  id: string;
  code: string;
  slug: string;
  name: string | null;
  version: string;
  release: string;
  granted: number;
}

const unreadable = () =>
  new StoreError('unavailable', 'The store sent an answer Studio cannot read.');

const shortText = (value: unknown) =>
  typeof value === 'string' && value.trim() && value.length <= 80 ? value.trim() : null;

function parseOwned(value: unknown): OwnedPack[] {
  if (!Array.isArray(value)) throw unreadable();
  return value.map((row) => {
    if (
      !isRecord(row) ||
      typeof row.grant_id !== 'string' ||
      !ID.test(row.grant_id) ||
      typeof row.extension !== 'string' ||
      !EXTENSION_ID.test(row.extension) ||
      typeof row.code !== 'string' ||
      !PACK_CODE.test(row.code) ||
      typeof row.version !== 'string' ||
      row.version.length > 50 ||
      typeof row.release !== 'string' ||
      typeof row.granted !== 'number'
    )
      throw unreadable();
    return {
      grant: row.grant_id,
      id: row.extension,
      code: row.code,
      slug: shortText(row.slug) ?? row.code,
      name: shortText(row.name),
      version: row.version,
      release: row.release,
      granted: row.granted,
    };
  });
}

/** `small-hours` reads as "Small hours" until the pack itself says its title. */
function titleFromSlug(slug: string) {
  const words = slug.replaceAll(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface StoreServiceDependencies {
  config: StoreConfig;
  extensionStore: ExtensionStore;
  installDir: string;
  secrets?: ProviderSecretStore;
  fetchImpl?: typeof fetch;
  /** The write control of this Studio: it refuses while an update or maintenance runs. */
  guard?: InstallGuard;
}

/** The person's packs in the configured store. Null when this Studio has no store. */
export function createStoreService({
  config,
  extensionStore,
  installDir,
  secrets,
  fetchImpl,
  guard = (run) => run(),
}: StoreServiceDependencies) {
  if (!config.store) return null;
  const client = createStoreClient(config.store, fetchImpl);
  const session = createStoreSession(client, secrets ? { secrets } : {});
  const connector = createStoreConnector(client, async (tokens) => {
    await session.connect(tokens);
    await forget();
  });
  const source: PackSource = { kind: 'store', origin: config.store };
  const dir = path.join(path.dirname(installDir), 'store');
  const listFile = path.join(dir, 'packs.json');
  const releases = new Map<string, StoreReleaseManifest>();
  const jobs = new Map<
    string,
    { state: StoreInstall; abort: AbortController; done: Promise<{ version: string }> }
  >();
  const failures = new Map<string, StoreErrorCode>();
  /** Codes whose offer the person saw in this connection. Only those can be redeemed. */
  const previewed = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();
  let listWrites: Promise<unknown> = Promise.resolve();
  let owned: { mark: number; packs: OwnedPack[] } | null = null;
  let album: { until: number; pictures: Promise<Map<string, string>> } | null = null;

  const readOwned = async () => {
    await session.state();
    const mark = session.mark();
    // The newest first: it is what the person comes for.
    const packs = parseOwned(await session.json('/index', { mark })).sort(
      (a, b) => b.granted - a.granted,
    );
    owned = { mark, packs };
    // Names only: a later start without a connection can still show the list. The device says whose
    // list it is, and a list that arrives after a sign-out is not written.
    listWrites = listWrites
      .then(async () => {
        if (mark !== session.mark()) return;
        await mkdir(dir, { recursive: true });
        const text = JSON.stringify({ origin: client.origin, device: session.device(), packs });
        await writeFile(listFile, text, { mode: 0o600 });
      })
      .catch(() => undefined);
    await listWrites;
    return packs;
  };

  const lastOwned = async () => {
    if ((await session.state()) === 'signed_out')
      throw new StoreError('signed_out', 'Not connected.');
    const mark = session.mark();
    if (owned?.mark === mark) return owned.packs;
    const device = session.device();
    const packs = await readFile(listFile, 'utf8')
      .then((text) => {
        const list: unknown = JSON.parse(text);
        return isRecord(list) &&
          list.origin === client.origin &&
          list.device === device &&
          Array.isArray(list.packs)
          ? (list.packs as OwnedPack[]).filter((row) => ID.test(row.grant))
          : [];
      })
      .catch(() => []);
    if (mark !== session.mark()) throw new StoreError('signed_out', 'The connection changed.');
    owned = { mark, packs };
    return packs;
  };

  /** Drops everything that belongs to the connection that ended. Installed packs stay. */
  const forget = async () => {
    for (const { abort } of jobs.values()) abort.abort();
    await queue;
    failures.clear();
    releases.clear();
    previewed.clear();
    owned = null;
    listWrites = listWrites.then(() => rm(listFile, { force: true })).catch(() => undefined);
    await listWrites;
    await clearParts(dir);
  };

  /** Public sample pictures by pack code. A missing picture is never an error. */
  const pictures = () => {
    if (!album || album.until < Date.now())
      album = {
        until: Date.now() + ALBUM_MS,
        pictures: client
          .json('/album')
          .then(
            (value) =>
              new Map(
                (Array.isArray(value) ? value : []).flatMap((item): [string, string][] => {
                  const sample: unknown =
                    isRecord(item) && Array.isArray(item.samples) && item.samples[0];
                  return isRecord(item) &&
                    typeof item.pack === 'string' &&
                    isRecord(sample) &&
                    typeof sample.style === 'string' &&
                    ID.test(sample.style)
                    ? [[item.pack, `/api/store/pictures/${sample.style}`]]
                    : [];
                }),
              ),
          )
          .catch(() => {
            album = null;
            return new Map<string, string>();
          }),
      };
    return album.pictures;
  };

  const release = async (pack: OwnedPack, mark?: number) => {
    const known = releases.get(pack.release);
    if (known) return known;
    const manifest = verifyRelease(
      await session.json(`/releases/${pack.grant}`, { mark }),
      config.publicKeys,
      { extension: pack.id, version: pack.version, release: pack.release, code: pack.code },
    );
    releases.set(pack.release, manifest);
    return manifest;
  };

  const partialBytes = async (id: string) => {
    if (!existsSync(dir)) return 0;
    const parts = (await readdir(dir)).filter(
      (name) => name.startsWith(`${id}.`) && name.endsWith('.part'),
    );
    const sizes = await Promise.all(
      parts.map((name) => stat(path.join(dir, name)).catch(() => null)),
    );
    return sizes.reduce((total, info) => total + (info?.size ?? 0), 0);
  };

  const inPlace = (id: string, refresh = true) =>
    packInPlace({ id, installDir, store: extensionStore, source, refresh });

  const describe = async (packs: OwnedPack[], online: boolean): Promise<StorePack[]> => {
    // Progress keeps the pictures it already has and asks for nothing.
    const art = await (online ? pictures() : (album?.pictures ?? new Map<string, string>()));
    return Promise.all(
      packs.map(async (pack) => {
        const local = await inPlace(pack.id, false);
        // Only the pack of this store counts as installed; another one with its identifier does not.
        const version = local.replaceable ? local.version : null;
        const pending = !version || compareExtensionVersions(pack.version, version) > 0;
        const manifest =
          online && pending
            ? await release(pack).catch(() => null)
            : (releases.get(pack.release) ?? null);
        return {
          grant: pack.grant,
          id: pack.id,
          code: pack.code,
          title: pack.name ?? (version ? local.title : null) ?? titleFromSlug(pack.slug),
          version: pack.version,
          granted: pack.granted,
          bytes: manifest?.layers.reduce((total, layer) => total + layer.bytes, 0) ?? null,
          picture: art.get(pack.code) ?? null,
          installedVersion: version,
          partial: pending ? await partialBytes(pack.id) : 0,
          install: jobs.get(pack.id)?.state ?? null,
          error: failures.get(pack.id) ?? (local.replaceable ? null : 'occupied'),
        };
      }),
    );
  };

  const download = (
    pack: OwnedPack,
    layer: StoreReleaseManifest['layers'][number],
    mark: number,
    signal: AbortSignal,
    onProgress: (received: number) => void,
  ) =>
    downloadSigned({
      file: layer,
      part: partPath(dir, pack.id, layer),
      signal,
      onProgress,
      async open(start, openSignal) {
        const permission = await session.json('/downloads', {
          method: 'POST',
          body: { grant: pack.grant, release: pack.release, layer: layer.name },
          mark,
          signal: openSignal,
        });
        if (
          !isRecord(permission) ||
          typeof permission.ticket !== 'string' ||
          permission.sha256 !== layer.sha256 ||
          permission.bytes !== layer.bytes
        )
          throw new StoreError('changed', 'The store has another file now.');
        return session.send('/downloads/file', {
          mark,
          signal: openSignal,
          headers: { 'X-Transfer': permission.ticket, Range: `bytes=${start}-` },
        });
      },
    });

  const runInstall = async (
    pack: OwnedPack,
    state: StoreInstall,
    mark: number,
    signal: AbortSignal,
  ) => {
    const manifest = await release(pack, mark);
    state.total = manifest.layers.reduce((total, layer) => total + layer.bytes, 0);
    const parts = manifest.layers.map((layer) => partPath(dir, pack.id, layer));
    await clearParts(dir, pack.id, parts);
    await assertSpace(dir, state.total);
    state.phase = 'downloading';
    const layers = new Map<StoreLayerName, Buffer>();
    let before = 0;
    for (const layer of manifest.layers) {
      const bytes = await download(pack, layer, mark, signal, (received) => {
        state.received = before + received;
      });
      layers.set(layer.name, bytes);
      before += layer.bytes;
    }
    if (signal.aborted) throw new StoreError('cancelled', 'Cancelled.');
    state.phase = 'installing';
    try {
      const active = await guard(() =>
        installSignedPack({
          id: pack.id,
          version: pack.version,
          layers,
          installDir,
          store: extensionStore,
          source,
          // The install may wait behind another one, and what allowed it can end meanwhile.
          confirm: async () => {
            await guard(async () => undefined);
            if (signal.aborted || mark !== session.mark())
              throw new StoreError('cancelled', 'Cancelled.');
          },
        }),
      );
      await clearParts(dir, pack.id);
      return active;
    } catch (error) {
      // The signed bytes are right, so a pack this Studio cannot use will not improve on a retry.
      if (
        error instanceof StoreError &&
        !['space', 'busy', 'occupied', 'cancelled'].includes(error.code)
      )
        await clearParts(dir, pack.id);
      throw error;
    }
  };

  const find = async (grant: string) => {
    const pack =
      (await lastOwned()).find((item) => item.grant === grant) ??
      (await readOwned()).find((item) => item.grant === grant);
    if (!pack) throw new StoreError('missing', 'This pack is not in your list.');
    return pack;
  };

  /** An answer about one connection never reaches a page that already has another one. */
  const forThisConnection = async <T>(read: () => Promise<T>) => {
    const mark = session.mark();
    const value = await read();
    if (mark !== session.mark()) throw new StoreError('signed_out', 'The connection changed.');
    return value;
  };

  const offerDetails = async (code: unknown, name: unknown) => {
    if (typeof code !== 'string' || !PACK_CODE.test(code)) throw unreadable();
    return { code, title: shortText(name), picture: (await pictures()).get(code) ?? null };
  };

  const accountEmail = async (mark = session.mark()) => {
    const profile = await session.json('/me', { mark });
    if (!isRecord(profile) || typeof profile.email !== 'string' || !profile.email)
      throw unreadable();
    return profile.email;
  };

  const parseOffer = async (row: unknown): Promise<StoreGiftOffer> => {
    if (
      !isRecord(row) ||
      typeof row.id !== 'string' ||
      !ID.test(row.id) ||
      typeof row.sender !== 'string' ||
      typeof row.until !== 'number'
    )
      throw unreadable();
    return {
      id: row.id,
      ...(await offerDetails(row.pack, row.name)),
      sender: row.sender.slice(0, 40),
      until: row.until,
    };
  };

  return {
    async state(): Promise<NonNullable<StoreState['store']>> {
      const account = await session.state();
      const { connecting, connectError } = connector.state();
      const unfinished = !connecting && session.interrupted() ? 'expired' : null;
      return {
        url: client.origin,
        account,
        connecting,
        connectError: connectError ?? unfinished,
      };
    },
    connect: (language: ConnectLanguage) => connector.start(language),
    cancelConnect: () => connector.cancel(),

    async packs(): Promise<StorePacksResponse> {
      const account = await session.state();
      if (account === 'signed_out') throw new StoreError('signed_out', 'Not connected.');
      return forThisConnection(async () => {
        try {
          return { packs: await describe(await readOwned(), true), stale: null };
        } catch (error) {
          if (!(error instanceof StoreError) || error.code === 'signed_out') throw error;
          return { packs: await describe(await lastOwned(), false), stale: error.code };
        }
      });
    },
    /** Progress without asking the store again. */
    async progress(): Promise<StorePacksResponse> {
      return forThisConnection(async () => ({
        packs: await describe(await lastOwned(), false),
        stale: null,
      }));
    },
    /** Starts, or continues, one install. It goes on when the page closes. */
    async install(grant: string) {
      if ((await session.state()) !== 'connected')
        throw new StoreError(
          (await session.state()) === 'expired' ? 'expired' : 'signed_out',
          'Not connected.',
        );
      const mark = session.mark();
      const pack = await find(grant);
      await guard(async () => undefined);
      const local = await inPlace(pack.id);
      const running = jobs.get(pack.id);
      if (running && !running.abort.signal.aborted) return { pack, done: running.done };
      // The same questions come again right before the swap; here they save a useless download. Whose
      // pack it is comes first: the version of another one says nothing about this one.
      if (!local.replaceable) throw occupied();
      if (local.version && compareExtensionVersions(pack.version, local.version) <= 0)
        return { pack, done: Promise.resolve({ version: local.version }) };
      const abort = new AbortController();
      const state: StoreInstall = { phase: 'waiting', received: 0, total: 0 };
      failures.delete(pack.id);
      const done = queue.then(async () => {
        try {
          if (abort.signal.aborted) throw new StoreError('cancelled', 'Cancelled.');
          return await runInstall(pack, state, mark, abort.signal);
        } catch (error) {
          const reason = error instanceof StoreError ? error.code : 'failed';
          if (reason !== 'cancelled') failures.set(pack.id, reason);
          if (reason === 'failed') console.error('[store] The install failed', error);
          throw error;
        } finally {
          if (jobs.get(pack.id)?.state === state) jobs.delete(pack.id);
        }
      });
      jobs.set(pack.id, { state, abort, done });
      queue = done.catch(() => undefined);
      done.catch(() => undefined);
      return { pack, done };
    },
    async cancelInstall(grant: string) {
      const pack = (await lastOwned()).find((item) => item.grant === grant);
      if (pack) jobs.get(pack.id)?.abort.abort();
    },

    accountEmail,
    async previewCode(code: string): Promise<StoreCodePreview> {
      const mark = session.mark();
      const value = await session.json('/codes/preview', {
        method: 'POST',
        body: { code },
        mark,
        once: true,
      });
      if (!isRecord(value) || typeof value.until !== 'number') throw unreadable();
      const account = await accountEmail(mark);
      const details = await offerDetails(value.pack, value.name);
      if (mark !== session.mark()) throw new StoreError('signed_out', 'The connection changed.');
      previewed.add(code);
      return { ...details, until: value.until, account };
    },
    async redeemCode(code: string) {
      if (!previewed.has(code)) throw new StoreError('changed', 'See what the code gives first.');
      const mark = session.mark();
      await session.json('/codes/redeem', { method: 'POST', body: { code }, mark, once: true });
      previewed.delete(code);
    },
    async gifts(): Promise<StoreGiftOffer[]> {
      return forThisConnection(async () => {
        const value = await session.json('/gifts');
        if (!Array.isArray(value)) throw unreadable();
        return Promise.all(value.map(parseOffer));
      });
    },
    async answerGift(id: string, answer: 'accept' | 'refuse') {
      await session.json(`/gifts/${answer}`, { method: 'POST', body: { id } });
    },
    async devices(): Promise<StoreDevice[]> {
      const value = await session.json('/me/devices');
      if (!Array.isArray(value)) throw unreadable();
      return value.map((row) => {
        if (!isRecord(row) || typeof row.id !== 'string' || typeof row.created !== 'number')
          throw unreadable();
        return { id: row.id, created: row.created, current: row.id === session.device() };
      });
    },
    async removeDevice(id: string) {
      await session.json(`/me/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    /** Stops downloads and forgets the account here. Installed packs stay. */
    async signOut(scope?: 'all') {
      const mark = session.mark();
      try {
        return await session.disconnect(scope);
      } finally {
        if (mark !== session.mark()) await forget();
      }
    },
    async picture(style: string) {
      const response = await client.send(`/samples/${style}`);
      const type = response.headers.get('content-type')?.split(';')[0] ?? '';
      if (!response.ok || !PICTURE_TYPES.includes(type)) {
        await response.body?.cancel().catch(() => undefined);
        throw new StoreError('missing', 'No picture.');
      }
      return { type, bytes: await readLimited(response, PICTURE_BYTES) };
    },
  };
}

export type StoreService = NonNullable<ReturnType<typeof createStoreService>>;
