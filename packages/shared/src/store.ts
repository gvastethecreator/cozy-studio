import { isRecord } from './types';

/**
 * Contracts of the optional pack store (ADR 0025). Studio knows no pack: every name, picture and
 * version comes from the store, the gift file or the pack itself.
 */

/** The largest archive Studio downloads for one signed layer. */
export const MAX_SIGNED_ARCHIVE_BYTES = 256 * 1024 * 1024;
/** Layers a signed release may carry; `pack` is the style pack and `cards` its large pictures. */
export const STORE_LAYERS = ['pack', 'cards'] as const;
export type StoreLayerName = (typeof STORE_LAYERS)[number];

export interface SignedArchive {
  archive: string;
  bytes: number;
  sha256: string;
}

export interface StoreReleaseLayer extends SignedArchive {
  name: StoreLayerName;
}

/** What the publisher signs for one release of a pack. */
export interface StoreReleaseManifest {
  schema: 1;
  keyId: string;
  release: string;
  pack: string;
  /** Extension id, `publisher.name`. */
  id: string;
  version: string;
  kind: 'data';
  layers: StoreReleaseLayer[];
}

/** What the publisher signs for the open gift: one free pack, a window and a short reason. */
export interface GiftManifest extends SignedArchive {
  schema: 1;
  keyId: string;
  id: string;
  version: string;
  /** Unix milliseconds: `from` is inside the window, `until` is not. */
  from: number;
  until: number;
  reason: { en: string; es: string };
}

export interface SignedManifest<T> {
  manifest: T;
  /** Unpadded base64url Ed25519 signature over the compact JSON of `manifest`. */
  signature: string;
}

const KEY_ID = /^[\w-]{1,40}$/;
const SIGNATURE = /^[\w-]{86}$/;
const EXTENSION_ID = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const ARCHIVE = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.zip$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** A gift stays at least a week and at most a season, so a typo cannot pin it for years. */
const DAY = 86_400_000;
export const GIFT_MIN_DAYS = 7;
export const GIFT_MAX_DAYS = 92;
export const GIFT_REASON_LENGTH = 40;

const matches = (value: unknown, pattern: RegExp): value is string =>
  typeof value === 'string' && pattern.test(value);

function archiveFields(value: Record<string, unknown>): SignedArchive | null {
  const { archive, bytes, sha256 } = value;
  if (
    !matches(archive, ARCHIVE) ||
    !matches(sha256, SHA256) ||
    !Number.isSafeInteger(bytes) ||
    (bytes as number) <= 0 ||
    (bytes as number) > MAX_SIGNED_ARCHIVE_BYTES
  )
    return null;
  return { archive, bytes: bytes as number, sha256 };
}

const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

function envelope(value: unknown) {
  if (!isRecord(value) || !isRecord(value.manifest) || !matches(value.signature, SIGNATURE))
    return null;
  return { manifest: value.manifest, signature: value.signature };
}

/**
 * Reads a signed release. The result is rebuilt field by field in the order the publisher signs,
 * so `JSON.stringify(manifest)` is exactly the signed text, and nothing unsigned passes through.
 */
export function parseSignedRelease(value: unknown): SignedManifest<StoreReleaseManifest> | null {
  const signed = envelope(value);
  if (!signed) return null;
  const { schema, keyId, release, pack, id, version, kind, layers } = signed.manifest;
  if (
    !hasOnly(signed.manifest, [
      'schema',
      'keyId',
      'release',
      'pack',
      'id',
      'version',
      'kind',
      'layers',
    ]) ||
    schema !== 1 ||
    kind !== 'data' ||
    !matches(keyId, KEY_ID) ||
    typeof release !== 'string' ||
    !release ||
    release.length > 200 ||
    !matches(pack, /^[A-Z]{3}$/) ||
    !matches(id, EXTENSION_ID) ||
    !matches(version, VERSION) ||
    !Array.isArray(layers) ||
    layers.length === 0 ||
    layers.length > STORE_LAYERS.length
  )
    return null;
  const read: StoreReleaseLayer[] = [];
  for (const layer of layers) {
    if (!isRecord(layer) || !hasOnly(layer, ['name', 'archive', 'bytes', 'sha256'])) return null;
    const name = STORE_LAYERS.find((item) => item === layer.name);
    const file = archiveFields(layer);
    if (!name || !file || read.some((item) => item.name === name)) return null;
    read.push({ name, ...file });
  }
  if (!read.some((layer) => layer.name === 'pack')) return null;
  read.sort((a, b) => (a.name < b.name ? -1 : 1));
  return {
    manifest: { schema: 1, keyId, release, pack, id, version, kind: 'data', layers: read },
    signature: signed.signature,
  };
}

/** Reads the open gift file. It has no field for a price, a link or free text beyond the reason. */
export function parseSignedGift(value: unknown): SignedManifest<GiftManifest> | null {
  const signed = envelope(value);
  if (!signed) return null;
  const { schema, keyId, id, version, from, until, reason } = signed.manifest;
  const file = archiveFields(signed.manifest);
  const reasonText = (text: unknown): text is string =>
    typeof text === 'string' &&
    text.trim() === text &&
    text.length > 0 &&
    text.length <= GIFT_REASON_LENGTH &&
    !/[\u0000-\u001f\u007f<>]|:\/\//.test(text);
  if (
    !hasOnly(signed.manifest, [
      'schema',
      'keyId',
      'id',
      'version',
      'archive',
      'bytes',
      'sha256',
      'from',
      'until',
      'reason',
    ]) ||
    schema !== 1 ||
    !file ||
    !matches(keyId, KEY_ID) ||
    !matches(id, EXTENSION_ID) ||
    !matches(version, VERSION) ||
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(until) ||
    (until as number) - (from as number) < GIFT_MIN_DAYS * DAY ||
    (until as number) - (from as number) > GIFT_MAX_DAYS * DAY ||
    !isRecord(reason) ||
    !hasOnly(reason, ['en', 'es']) ||
    !reasonText(reason.en) ||
    !reasonText(reason.es)
  )
    return null;
  return {
    manifest: {
      schema: 1,
      keyId,
      id,
      version,
      ...file,
      from: from as number,
      until: until as number,
      reason: { en: reason.en, es: reason.es },
    },
    signature: signed.signature,
  };
}

/** Why a store action stopped. The page shows one text and one way out for each. */
export type StoreErrorCode =
  | 'offline'
  | 'signed_out'
  | 'expired'
  | 'denied'
  | 'missing'
  | 'sealed'
  | 'changed'
  | 'limited'
  | 'unavailable'
  | 'invalid'
  | 'untrusted'
  | 'damaged'
  | 'incompatible'
  | 'space'
  /** Something else in this Studio has the identifier of the pack. Nothing was replaced. */
  | 'occupied'
  /** The system's credential store did not keep the sign-in, and Studio keeps it nowhere else. */
  | 'credentials'
  /** An update or maintenance holds the writes. */
  | 'busy'
  | 'cancelled'
  | 'failed';

/** `expired`: the store stopped accepting this Studio, and the person has to sign in again. */
export type StoreAccountState = 'signed_out' | 'connected' | 'expired';

/* Response contracts of the `/api/store` routes. Every route needs a configured store. */

export interface StoreConnecting {
  /** The page to open in the browser. */
  url: string;
  /** The same short code appears there: a check for the eyes, never an approval. */
  visual: string;
  expiresAt: number;
}

export interface StoreState {
  /** Null while no store is configured: the page then shows nothing about one. */
  store: {
    url: string;
    account: StoreAccountState;
    connecting: StoreConnecting | null;
    /** Why the last sign-in did not finish. */
    connectError: StoreErrorCode | null;
  } | null;
}

/** `ready`: the verified pack is on this computer, still closed. */
export type StoreGiftPhase = 'waiting' | 'downloading' | 'ready' | 'opening' | 'opened';

/** The open gift: a free pack that waits for a click. No account and no answer to anybody. */
export interface StoreGift {
  /** Extension id. */
  id: string;
  version: string;
  reason: { en: string; es: string };
  until: number;
  bytes: number;
  phase: StoreGiftPhase;
  received: number;
  /** What the pack says about itself, once it is here and verified. */
  pack: { title: string; styles: number; styleId: string; pictures: string[] } | null;
  error: StoreErrorCode | null;
}

export interface StoreGiftResponse {
  gift: StoreGift | null;
}

export type StoreInstallPhase = 'waiting' | 'downloading' | 'installing';

export interface StoreInstall {
  phase: StoreInstallPhase;
  received: number;
  total: number;
}

export interface StorePack {
  grant: string;
  /** Extension id. */
  id: string;
  /** Three-letter code of the pack in the store. */
  code: string;
  title: string;
  version: string;
  /** Unix milliseconds of the purchase or the gift. */
  granted: number;
  /** Null until the signed release is read, or when it could not be. */
  bytes: number | null;
  picture: string | null;
  installedVersion: string | null;
  /** Bytes of an unfinished download that the next install continues. */
  partial: number;
  install: StoreInstall | null;
  /** Why the last install stopped; the installed version, if any, still works. */
  error: StoreErrorCode | null;
}

export interface StorePacksResponse {
  packs: StorePack[];
  /** Set when the store did not answer and the list is the last known one. */
  stale: StoreErrorCode | null;
}

export interface StoreGiftOffer {
  id: string;
  code: string;
  title: string | null;
  picture: string | null;
  /** A name the sender typed. It proves nothing. */
  sender: string;
  until: number;
}

export interface StoreCodePreview {
  code: string;
  title: string | null;
  picture: string | null;
  until: number;
  /** The email that receives the pack; shown before the code is used. */
  account: string;
}

export interface StoreDevice {
  id: string;
  created: number;
  current: boolean;
}

export interface StoreSignOutResponse {
  /** False when the store did not answer: this Studio stays in its device list. */
  told: boolean;
}
