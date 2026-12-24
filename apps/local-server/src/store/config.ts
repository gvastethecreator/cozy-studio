/**
 * Where the pack store and the open gift live, and the keys Studio trusts (ADR 0025).
 *
 * All three are empty in this release: with no address and no key Studio shows nothing about a
 * store or a gift and asks nothing of the network. A build that opens the store fills them in here.
 * The environment variables exist for a local store and for tests; whoever can set them already
 * controls this Studio.
 */
const SHIPPED = {
  storeUrl: '',
  giftUrl: '',
  /** Key id to raw Ed25519 public key, base64url without padding. */
  publicKeys: {} as Record<string, string>,
};

export interface StoreConfig {
  /** Origin of the store, or null while the store is not configured. */
  store: string | null;
  /** Address of the signed gift file, or null while gifts are not configured. */
  gift: string | null;
  publicKeys: Readonly<Record<string, string>>;
}

const PUBLIC_KEY = /^[\w-]{43}$/;

/** https, or plain http on this computer. No credentials in the address. */
export function secureUrl(value: string | undefined) {
  try {
    const url = new URL(value?.trim() ?? '');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || url.hash) return null;
    return url.protocol === 'https:' || (url.protocol === 'http:' && local) ? url : null;
  } catch {
    return null;
  }
}

interface StoreSettings {
  giftPacks?: boolean;
  storeLinks?: boolean;
}

/** Settings as the API shows them: each of these two exists only where the feature does. */
export function showStoreSettings<T extends StoreSettings>(
  { store, gift }: Pick<StoreConfig, 'store' | 'gift'>,
  { giftPacks, storeLinks, ...others }: T,
) {
  return {
    ...others,
    ...(gift ? { giftPacks: giftPacks ?? true } : {}),
    ...(store ? { storeLinks: storeLinks ?? true } : {}),
  };
}

/** A change of a feature that this Studio does not have leaves no trace. */
export function acceptStoreSettings<T extends StoreSettings>(
  { store, gift }: Pick<StoreConfig, 'store' | 'gift'>,
  { giftPacks, storeLinks, ...others }: T,
) {
  return {
    ...others,
    ...(gift && giftPacks !== undefined ? { giftPacks } : {}),
    ...(store && storeLinks !== undefined ? { storeLinks } : {}),
  };
}

function readKeys(value: string | undefined) {
  if (value === undefined) return SHIPPED.publicKeys;
  return Object.fromEntries(
    value.split(',').flatMap((pair) => {
      const [id, key] = pair.trim().split('=', 2);
      return /^[\w-]{1,40}$/.test(id) && PUBLIC_KEY.test(key ?? '') ? [[id, key]] : [];
    }),
  );
}

export function resolveStoreConfig(
  env: Record<string, string | undefined> = process.env,
): StoreConfig {
  const publicKeys = readKeys(env.STUDIO_STORE_PUBLIC_KEYS);
  const trusted = Object.keys(publicKeys).length > 0;
  const store = trusted ? secureUrl(env.STUDIO_STORE_URL ?? SHIPPED.storeUrl) : null;
  const gift = trusted ? secureUrl(env.STUDIO_GIFT_URL ?? SHIPPED.giftUrl) : null;
  return { store: store?.origin ?? null, gift: gift?.href ?? null, publicKeys };
}
