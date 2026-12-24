import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  GiftManifest,
  StoreErrorCode,
  StoreGift,
  StoreGiftPhase,
} from '../../../../packages/shared/src/store';
import { isRecord } from '../../../../packages/shared/src/types';
import type { ExtensionStore } from '../extensionStore';
import { readLimited, storeStatusError } from './client';
import { secureUrl, type StoreConfig } from './config';
import { assertSpace, clearParts, downloadSigned, partPath } from './download';
import { StoreError } from './errors';
import {
  installSignedPack,
  readSignedPack,
  type InstallGuard,
  type PackContents,
  type PackSource,
} from './install';
import { verifyGift } from './signatures';

const DAY = 86_400_000;
/** Studio keeps the distance itself, so a mistake in the file cannot turn gifts into advertising. */
const DAYS_BETWEEN = 60;
const GIFTS_A_YEAR = 4;
const READ_AGAIN_MS = 60 * 60_000;
const READ_TIMEOUT_MS = 5_000;
const FILE_LIMIT = 16 * 1024;
const REDIRECTS = 5;
const PICTURES = 9;

interface GiftMemory {
  /** The last valid answer, for a start without a connection. It is verified again on each use. */
  file: unknown;
  /** When Studio last asked for the file, whatever the answer was. */
  askedAt: number;
  /** Why that last attempt brought no valid answer, or null when it did. */
  failure: StoreErrorCode | null;
  /** Gifts this Studio showed, with the time of the first one. */
  shown: { id: string; at: number }[];
  /** Gifts the person closed or opened. They never come back. */
  done: string[];
}

/** One publication: a new file for the same pack and version is another one. */
const publication = (gift: GiftManifest) =>
  createHash('sha256').update(JSON.stringify(gift)).digest('hex');

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

export interface GiftServiceDependencies {
  config: StoreConfig;
  extensionStore: ExtensionStore;
  installDir: string;
  settings: () => { giftPacks?: boolean; notifyOnUpdates: boolean };
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** The write control of this Studio: it refuses while an update or maintenance runs. */
  guard?: InstallGuard;
}

/**
 * The open gift: one signed public file that names a free pack. Studio reads it, and sends nothing
 * about the person. Null when this Studio has no gift address.
 */
export function createGiftService({
  config,
  extensionStore,
  installDir,
  settings,
  fetchImpl = fetch,
  now = Date.now,
  guard = (run) => run(),
}: GiftServiceDependencies) {
  if (!config.gift) return null;
  const address = config.gift;
  const source: PackSource = { kind: 'gift', origin: new URL(address).origin };
  const dir = path.join(path.dirname(installDir), 'store');
  const memoryFile = path.join(dir, 'gift.json');
  let memory: GiftMemory | null = null;
  let reading: Promise<void> | null = null;
  let work: {
    /** The publication these bytes belong to. */
    of: string;
    phase: StoreGiftPhase;
    received: number;
    error: StoreErrorCode | null;
    contents: PackContents | null;
    archive: Buffer | null;
    download: Promise<void> | null;
    abort: AbortController;
  } | null = null;

  const recall = async () => {
    if (memory) return memory;
    const saved: unknown = await readFile(memoryFile, 'utf8')
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => null);
    const value = isRecord(saved) ? saved : {};
    memory ??= {
      file: value.file ?? null,
      askedAt: typeof value.askedAt === 'number' ? value.askedAt : 0,
      failure: typeof value.failure === 'string' ? (value.failure as StoreErrorCode) : null,
      shown: (Array.isArray(value.shown) ? value.shown : []).filter(
        (item): item is GiftMemory['shown'][number] =>
          isRecord(item) && typeof item.id === 'string' && typeof item.at === 'number',
      ),
      done: strings(value.done),
    };
    return memory;
  };
  const save = async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(memoryFile, JSON.stringify(memory), { mode: 0o600 });
  };

  /** Public files can move to another host; the signature says whether they are the right ones. */
  const get = async (start: URL, headers: Record<string, string>, signal: AbortSignal) => {
    let url = start;
    for (let hop = 0; hop <= REDIRECTS; hop += 1) {
      let response: Response;
      try {
        response = await fetchImpl(url, {
          redirect: 'manual',
          credentials: 'omit',
          headers,
          signal,
        });
      } catch {
        throw new StoreError('offline', 'The gift did not answer.');
      }
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      await response.body?.cancel().catch(() => undefined);
      const target = response.headers.get('location');
      const next = target ? secureUrl(new URL(target, url).href) : null;
      if (!next) break;
      url = next;
    }
    throw new StoreError('unavailable', 'The gift address leads nowhere safe.');
  };

  const readNow = async (known: GiftMemory) => {
    const response = await get(
      new URL(address),
      { Accept: 'application/json' },
      AbortSignal.timeout(READ_TIMEOUT_MS),
    );
    if (response.ok) {
      const file: unknown = JSON.parse((await readLimited(response, FILE_LIMIT)).toString('utf8'));
      verifyGift(file, config.publicKeys);
      known.file = file;
    } else {
      await response.body?.cancel().catch(() => undefined);
      if (response.status !== 404) throw storeStatusError(response.status);
      // Taking the file back stops the gift here too.
      known.file = null;
    }
    known.failure = null;
  };

  /** Reads the file at most once an hour, also after a failure or a restart. It never throws. */
  const readFileOnce = async () => {
    const known = await recall();
    // A clock that went back must not stop the reading for long.
    if (!reading && Math.abs(now() - known.askedAt) >= READ_AGAIN_MS) {
      known.askedAt = now();
      // Saved before the answer: it stays true when Studio stops while it waits.
      known.failure = 'offline';
      reading = save()
        .then(() => readNow(known))
        .catch((error) => {
          known.failure = error instanceof StoreError ? error.code : 'failed';
          console.warn('[store] The gift file could not be read', (error as Error).message);
        })
        .then(save)
        .catch(() => undefined)
        .finally(() => {
          reading = null;
        });
    }
    await reading;
  };

  /** The failure of the last attempt, for a gift that this Studio never showed; else null. */
  const unconfirmed = async (gift: GiftManifest) => {
    const { failure, shown } = await recall();
    return shown.some((item) => item.id === gift.id) ? null : failure;
  };

  /** The gift in the last file, or null when a trusted key did not sign it. */
  const published = async () => {
    const { file } = await recall();
    try {
      return file ? verifyGift(file, config.publicKeys) : null;
    } catch {
      return null;
    }
  };

  /** The gift this Studio may offer now, or null. */
  const offered = async (): Promise<GiftManifest | null> => {
    if (settings().giftPacks === false) return null;
    const { shown, done } = await recall();
    const gift = await published();
    if (!gift) return null;
    const time = now();
    if (time < gift.from || time >= gift.until || done.includes(gift.id)) return null;
    const others = shown.filter((item) => item.id !== gift.id);
    if (
      others.some((item) => time - item.at < DAYS_BETWEEN * DAY) ||
      others.filter((item) => time - item.at < 365 * DAY).length >= GIFTS_A_YEAR
    )
      return null;
    const { extensions, codeExtensions } = await extensionStore.list();
    return [...extensions, ...codeExtensions].some(({ manifest }) => manifest.id === gift.id)
      ? null
      : gift;
  };

  /** The offered gift, unless only an old file knows it and nobody has seen it. */
  const confirmed = async () => {
    const gift = await offered();
    return gift && !(await unconfirmed(gift)) ? gift : null;
  };

  const required = async () => {
    const gift = await offered();
    if (!gift) throw new StoreError('missing', 'There is no gift now.');
    const failure = await unconfirmed(gift);
    if (failure) throw new StoreError(failure, 'The gift did not answer.');
    return gift;
  };

  const view = (gift: GiftManifest): StoreGift => {
    const mine = work?.of === publication(gift) ? work : null;
    return {
      id: gift.id,
      version: gift.version,
      reason: gift.reason,
      until: gift.until,
      bytes: gift.bytes,
      phase: mine?.phase ?? 'waiting',
      received: mine?.received ?? 0,
      pack: mine?.contents
        ? {
            title: mine.contents.title,
            styles: mine.contents.styles,
            styleId: mine.contents.styleId,
            pictures: mine.contents.pictures.map((_, index) => `/api/store/gift/pictures/${index}`),
          }
        : null,
      error: mine?.error ?? null,
    };
  };

  const remember = async (id: string) => {
    const known = await recall();
    if (!known.done.includes(id)) known.done.push(id);
    await save();
  };

  /** Brings the closed pack to this computer. It continues a download that stopped. */
  const prepare = async (gift: GiftManifest) => {
    const of = publication(gift);
    if (work?.of === of && (work.download || ['ready', 'opening'].includes(work.phase)))
      return work;
    const older = work?.download;
    work?.abort.abort();
    const current: NonNullable<typeof work> = {
      of,
      phase: 'downloading',
      received: 0,
      error: null,
      contents: null,
      archive: null,
      download: null,
      abort: new AbortController(),
    };
    work = current;
    const part = partPath(dir, gift.id, gift);
    current.download = (async () => {
      try {
        await older;
        await clearParts(dir, gift.id, [part]);
        await assertSpace(dir, gift.bytes);
        const archive = await downloadSigned({
          file: gift,
          part,
          signal: current.abort.signal,
          onProgress: (received) => {
            current.received = received;
          },
          open: (start, signal) =>
            get(new URL(gift.archive, address), { Range: `bytes=${start}-` }, signal),
        });
        try {
          current.contents = readSignedPack(archive, gift, PICTURES);
        } catch (error) {
          await clearParts(dir, gift.id);
          throw error;
        }
        current.archive = archive;
        current.phase = 'ready';
      } catch (error) {
        current.error = error instanceof StoreError ? error.code : 'failed';
        current.phase = 'waiting';
        if (current.error === 'failed') console.error('[store] The gift failed', error);
      } finally {
        current.download = null;
      }
    })();
    return current;
  };

  return {
    /**
     * The gift to show when a page of Studio opens. With `look`, the person opened the list of
     * packs: Studio reads the file for the next start and shows nothing now.
     */
    async current(look = false): Promise<StoreGift | null> {
      const { giftPacks, notifyOnUpdates } = settings();
      if (giftPacks === false) return null;
      if (look || notifyOnUpdates) await readFileOnce();
      if (look) return null;
      const gift = await confirmed();
      if (!gift) return null;
      const known = await recall();
      if (!known.shown.some((item) => item.id === gift.id)) {
        known.shown.push({ id: gift.id, at: now() });
        await save();
      }
      return view(gift);
    },
    /** The gift without marking it as shown, for progress and for agents. */
    async state(): Promise<StoreGift | null> {
      const gift = await confirmed();
      return gift && view(gift);
    },
    async prepare(): Promise<StoreGift> {
      const gift = await required();
      await prepare(gift);
      return view(gift);
    },
    /** Opens the pack: the styles are installed like any other pack. */
    async open(): Promise<StoreGift> {
      const before = await required();
      await readFileOnce();
      const gift = await required();
      if (gift.id !== before.id) throw new StoreError('changed', 'There is another gift now.');
      const current = await prepare(gift);
      await current.download;
      const { archive } = current;
      if (!archive) throw new StoreError(current.error ?? 'failed', 'The gift is not here yet.');
      current.phase = 'opening';
      try {
        await guard(() =>
          installSignedPack({
            id: gift.id,
            version: gift.version,
            layers: new Map([['pack', archive]]),
            installDir,
            store: extensionStore,
            source,
            // The file can change, and the gift can end, while the pack downloads or waits.
            confirm: async () => {
              await guard(async () => undefined);
              const last = await published();
              if (!last || now() < last.from || now() >= last.until)
                throw new StoreError('missing', 'There is no gift now.');
              if (publication(last) !== current.of)
                throw new StoreError('changed', 'There is another gift now.');
            },
          }),
        );
      } catch (error) {
        current.phase = 'ready';
        throw error;
      }
      current.phase = 'opened';
      current.archive = null;
      const opened = view(gift);
      await remember(gift.id);
      await clearParts(dir, gift.id);
      return opened;
    },
    async dismiss() {
      const gift = await offered();
      if (gift) await remember(gift.id);
    },
    picture(index: number) {
      const picture = work?.contents?.pictures[index];
      if (!picture) throw new StoreError('missing', 'No picture.');
      return picture;
    },
  };
}

export type GiftService = NonNullable<ReturnType<typeof createGiftService>>;
