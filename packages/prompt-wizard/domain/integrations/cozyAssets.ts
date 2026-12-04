import { CozyContractError, cozyId } from './cozy';

export const COZY_ASSET_SOURCE = 'cozy-catalog' as const;
export const COZY_ASSET_QUOTA_BYTES = 256 * 1024 * 1024;
export const COZY_ASSET_MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

export interface CozyAssetProvenance {
  readonly catalogImageId: string;
  readonly requestId: string;
  readonly sha256: string;
  readonly byteLength: number;
  readonly copiedAt: string;
  readonly source: typeof COZY_ASSET_SOURCE;
}

export interface CozyAssetRecord {
  readonly sha256: string;
  readonly byteLength: number;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly provenance: CozyAssetProvenance;
}

export interface CozyAssetIndexEntry {
  readonly sha256: string;
  readonly byteLength: number;
}

export interface CozyAssetCopy {
  readonly duplicate: boolean;
  readonly record: CozyAssetRecord;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Accept catalog bytes once. The same digest does not consume quota again. */
export async function acceptCozyCatalogBytes(input: {
  catalogImageId: string;
  requestId: string;
  bytes: Uint8Array;
  mimeType: string;
  copiedAt: string;
  existing: readonly CozyAssetIndexEntry[];
  quotaBytes?: number;
}): Promise<CozyAssetCopy> {
  const catalogImageId = cozyId(input.catalogImageId);
  const requestId = cozyId(input.requestId, 128);
  if (!/^batch-[a-zA-Z0-9-]+$/.test(requestId)) throw new CozyContractError();
  if (!IMAGE_TYPES.includes(input.mimeType as (typeof IMAGE_TYPES)[number]))
    throw new CozyContractError();
  if (
    !(input.bytes instanceof Uint8Array) ||
    input.bytes.byteLength < 1 ||
    input.bytes.byteLength > COZY_ASSET_MAX_BYTES
  ) {
    throw new CozyContractError();
  }
  if (!Number.isFinite(Date.parse(input.copiedAt))) throw new CozyContractError();
  const quota = input.quotaBytes ?? COZY_ASSET_QUOTA_BYTES;
  if (!Number.isInteger(quota) || quota < 1) throw new CozyContractError();
  const sha256 = await sha256Hex(input.bytes);
  const provenance: CozyAssetProvenance = {
    catalogImageId,
    requestId,
    sha256,
    byteLength: input.bytes.byteLength,
    copiedAt: input.copiedAt,
    source: COZY_ASSET_SOURCE,
  };
  const record: CozyAssetRecord = {
    sha256,
    byteLength: input.bytes.byteLength,
    mimeType: input.mimeType,
    bytes: input.bytes,
    provenance,
  };
  if (input.existing.some((entry) => entry.sha256 === sha256)) {
    return { duplicate: true, record };
  }
  const used = input.existing.reduce((total, entry) => total + entry.byteLength, 0);
  if (used + record.byteLength > quota) {
    throw new CozyContractError('La copia supera la cuota del almacén local.');
  }
  return { duplicate: false, record };
}

/** Keep one byte copy per digest. */
export function rememberCozyAsset(
  records: readonly CozyAssetRecord[],
  copy: CozyAssetCopy,
): readonly CozyAssetRecord[] {
  if (records.some((record) => record.sha256 === copy.record.sha256)) return records;
  if (copy.duplicate) return records;
  return Object.freeze([...records, copy.record]);
}
