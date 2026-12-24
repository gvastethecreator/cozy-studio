import { createPublicKey, verify } from 'node:crypto';
import {
  parseSignedGift,
  parseSignedRelease,
  type GiftManifest,
  type SignedManifest,
  type StoreReleaseManifest,
} from '../../../../packages/shared/src/store';
import { StoreError } from './errors';

type PublicKeys = Readonly<Record<string, string>>;

function assertSigned(
  { manifest, signature }: SignedManifest<{ keyId: string }>,
  publicKeys: PublicKeys,
) {
  const x = Object.hasOwn(publicKeys, manifest.keyId) ? publicKeys[manifest.keyId] : null;
  let valid = false;
  try {
    valid =
      x !== null &&
      verify(
        null,
        Buffer.from(JSON.stringify(manifest)),
        createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' }),
        Buffer.from(signature, 'base64url'),
      );
  } catch {
    // A malformed key or signature is not a valid one.
  }
  if (!valid) throw new StoreError('untrusted', 'The signature does not match a trusted key.');
}

/** A release list that a trusted key signed, for exactly the pack the person asked for. */
export function verifyRelease(
  value: unknown,
  publicKeys: PublicKeys,
  expected: { extension: string; version: string; release: string; code: string },
): StoreReleaseManifest {
  const signed = parseSignedRelease(value);
  if (!signed) throw new StoreError('untrusted', 'The release list is not valid.');
  assertSigned(signed, publicKeys);
  const { manifest } = signed;
  if (
    manifest.id !== expected.extension ||
    manifest.version !== expected.version ||
    manifest.release !== expected.release ||
    manifest.pack !== expected.code
  )
    throw new StoreError('untrusted', 'The signed release is for another pack.');
  return manifest;
}

export function verifyGift(value: unknown, publicKeys: PublicKeys): GiftManifest {
  const signed = parseSignedGift(value);
  if (!signed) throw new StoreError('untrusted', 'The gift file is not valid.');
  assertSigned(signed, publicKeys);
  return signed.manifest;
}
