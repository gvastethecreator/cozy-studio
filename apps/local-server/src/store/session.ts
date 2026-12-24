import type { StoreAccountState } from '../../../../packages/shared/src/store';
import { isRecord } from '../../../../packages/shared/src/types';
import {
  getProviderSecretStore,
  isFileSecretStoreChosen,
  providerSecretName,
  type ProviderSecretStore,
} from '../providers/secretStore';
import { readStoreJson, storeStatusError, type StoreClient, type StoreRequest } from './client';
import { StoreError } from './errors';

const SECRET_OWNER = 'cozy-store';
const SECRET_SLOT = 'session';
/** Renew this long before the access token ends, so a slow request does not outlive it. */
const RENEW_EARLY_MS = 30_000;
const TOKEN = /^[\w-]{20,200}$/;

interface SavedSession {
  /** Tokens belong to one store: another address never receives them. */
  origin: string;
  device: string;
  /** Null after the store stopped accepting this Studio, so the page can say so after a restart. */
  refresh: string | null;
  /** The last renewal got no answer, so the store may still list this Studio. */
  lost?: boolean;
}

export interface StoreTokens {
  device: string;
  access: string;
  refresh: string;
  expiresIn: number;
}

export function parseTokens(value: unknown): StoreTokens {
  if (
    isRecord(value) &&
    typeof value.device === 'string' &&
    /^[\w-]{1,100}$/.test(value.device) &&
    typeof value.access === 'string' &&
    TOKEN.test(value.access) &&
    typeof value.refresh === 'string' &&
    TOKEN.test(value.refresh) &&
    typeof value.expires_in === 'number' &&
    value.expires_in > 0
  )
    return {
      device: value.device,
      access: value.access,
      refresh: value.refresh,
      expiresIn: value.expires_in,
    };
  throw new StoreError('unavailable', 'The store sent an answer Studio cannot read.');
}

/** Tells the store to close a connection that Studio did not keep. It may not answer. */
export async function returnTokens(client: StoreClient, { access }: StoreTokens) {
  await client
    .send('/session', { method: 'DELETE', access })
    .then((response) => response.body?.cancel())
    .catch(() => undefined);
}

/** A request in the name of the account. */
export interface SessionRequest extends Omit<StoreRequest, 'access'> {
  /** The connection this work belongs to, from `mark()`. Another one never carries it on. */
  mark?: number;
  /** Sent at most once: a code must never be used by a repetition that nobody asked for. */
  once?: boolean;
}

/**
 * The connection of this Studio with its store. The refresh token stays in the system's credential
 * store and the access token in memory; neither reaches the page, a log or an agent.
 */
export function createStoreSession(
  client: StoreClient,
  {
    secrets = getProviderSecretStore(),
    now = Date.now,
  }: { secrets?: ProviderSecretStore; now?: () => number } = {},
) {
  // Only the system's credential store may keep the token. The private file is for tests and for a
  // Studio that somebody started with `STUDIO_SECRET_STORE=file`; Studio never chooses it alone.
  const source =
    secrets.preferredSource === 'file' && isFileSecretStoreChosen() ? 'file' : 'os_store';
  let saved: SavedSession | null = null;
  let access: { token: string; until: number } | null = null;
  let renewing: Promise<string> | null = null;
  /** Grows with every sign-in and sign-out, so nothing passes from one connection to the next. */
  let generation = 0;
  let writes: Promise<unknown> = Promise.resolve();
  /** Set while the entry in the credential store may belong to a connection that does not count. */
  const pending = secrets.pending(SECRET_OWNER, SECRET_SLOT);
  /** This start found that mark, so the person has to sign in again and should read why. */
  let interrupted = false;

  const loaded = secrets
    .load([providerSecretName(SECRET_OWNER, SECRET_SLOT)])
    .then(() => {
      // The entry stays as it is. A new sign-in replaces it and clears the mark.
      interrupted = pending.isSet();
      if (interrupted) return;
      const stored = secrets.read(SECRET_OWNER, SECRET_SLOT);
      const value: unknown = JSON.parse((stored?.source === source && stored.value) || 'null');
      if (
        isRecord(value) &&
        value.origin === client.origin &&
        typeof value.device === 'string' &&
        (value.refresh === null || typeof value.refresh === 'string')
      )
        saved = value as unknown as SavedSession;
    })
    .catch(() => undefined);

  let transition: Promise<unknown> = loaded;
  /** Waits until no connection is being replaced: until then nobody reads, uses or renews one. */
  const ready = async () => {
    let seen: Promise<unknown> | undefined;
    while (seen !== transition) {
      seen = transition;
      await seen;
    }
  };

  const assertCurrent = (mark: number) => {
    if (mark !== generation) throw new StoreError('signed_out', 'The connection changed.');
  };

  /** One write at a time, and none for a connection that is over. `begin` may still stop it. */
  const write = (next: SavedSession | null, mark: number, begin?: () => void) => {
    const result = writes.then(async () => {
      assertCurrent(mark);
      begin?.();
      try {
        if (next) await secrets.save(SECRET_OWNER, SECRET_SLOT, JSON.stringify(next), source);
        else await secrets.remove(SECRET_OWNER, SECRET_SLOT, source);
      } catch {
        // No cause: the reason of the system could repeat what Studio tried to save.
        throw new StoreError('credentials', "The system's credential store did not answer.");
      }
      try {
        pending.clear();
      } catch {
        // The next start then asks to sign in again. The next write tries to clear it once more.
      }
    });
    writes = result.catch(() => undefined);
    return result;
  };

  /**
   * The tokens count only after the system keeps them; otherwise the store hears that they do not.
   * A renewal counts only for the connection `from` that asked for it.
   */
  const adopt = async (
    tokens: StoreTokens,
    mark: number,
    from: SavedSession | null,
    change?: { begin: () => void; undo: () => Promise<void> },
  ) => {
    const next = { origin: client.origin, device: tokens.device, refresh: tokens.refresh };
    const assertMine = () => {
      assertCurrent(mark);
      if (saved !== from || (from && from.device !== tokens.device))
        throw new StoreError('signed_out', 'The renewal belongs to another connection.');
    };
    try {
      assertMine();
      await write(next, mark, change?.begin);
      assertMine();
    } catch (error) {
      await change?.undo();
      await returnTokens(client, tokens);
      throw error;
    }
    saved = next;
    access = { token: tokens.access, until: now() + tokens.expiresIn * 1000 };
  };

  /** The person has to sign in again. The device stays known, so the page can say why. */
  const expire = async (reason: StoreError, mark: number) => {
    if (mark !== generation) return new StoreError('signed_out', 'The connection changed.');
    access = null;
    if (saved) {
      saved = { ...saved, refresh: null, lost: reason.code !== 'expired' };
      // Without the write, the next start asks the store once more and learns the same.
      await write(saved, mark).catch(() => undefined);
    }
    return reason;
  };

  /** One renewal at a time: the store closes the connection when a token is used twice. */
  const renew = () => {
    if (renewing) return renewing;
    const mark = generation;
    const run = (async () => {
      const from = saved;
      if (!from?.refresh) throw new StoreError(from ? 'expired' : 'signed_out', 'Not connected.');
      try {
        const tokens = parseTokens(
          await client.json('/devices/refresh', {
            method: 'POST',
            body: { refresh: from.refresh },
          }),
        );
        await adopt(tokens, mark, from);
        return tokens.access;
      } catch (error) {
        const known = error instanceof StoreError ? error : null;
        if (known?.code === 'expired' || known?.code === 'credentials')
          throw await expire(known, mark);
        // The store may have changed the token already, and a second use looks like a theft. Only a
        // request that never left, or a plain refusal, keeps the token good.
        const refused = ['invalid', 'denied', 'missing', 'changed', 'limited'];
        if (known?.unsent || (known && refused.includes(known.code))) throw error;
        throw await expire(
          known ?? new StoreError('offline', 'The answer of the store was lost.'),
          mark,
        );
      }
    })().finally(() => {
      if (renewing === run) renewing = null;
    });
    renewing = run;
    return run;
  };

  const token = async () => {
    await ready();
    if (!saved) throw new StoreError('signed_out', 'Not connected.');
    return access && access.until - RENEW_EARLY_MS > now() ? access.token : renew();
  };

  /**
   * Sends one request for one connection. An answer 401 renews the token and asks again, except for
   * a request that may run only once. What arrives after the connection changed is thrown away.
   */
  const send = async (path: string, { mark, once, ...request }: SessionRequest = {}) => {
    await ready();
    const mine = mark ?? generation;
    const ask = async () => {
      assertCurrent(mine);
      const current = await token();
      assertCurrent(mine);
      const response = await client.send(path, { ...request, access: current });
      if (mine !== generation) await response.body?.cancel().catch(() => undefined);
      assertCurrent(mine);
      if (response.status === 401 && access?.token === current) access = null;
      return response;
    };
    const first = await ask();
    if (first.status !== 401) return first;
    await first.body?.cancel().catch(() => undefined);
    if (once) throw new StoreError('changed', 'The connection was renewed. Try again.');
    const second = await ask();
    if (second.status === 401) throw await expire(storeStatusError(401), mine);
    return second;
  };

  return {
    async state(): Promise<StoreAccountState> {
      await ready();
      return !saved ? 'signed_out' : saved.refresh ? 'connected' : 'expired';
    },
    interrupted: () => interrupted,
    /** Names this connection for work that takes several requests. */
    mark: () => generation,
    device: () => saved?.device ?? null,
    send,
    async json(path: string, request: SessionRequest = {}) {
      await ready();
      const mark = request.mark ?? generation;
      const value = await readStoreJson(await send(path, { ...request, mark }));
      assertCurrent(mark);
      return value;
    },
    /**
     * The earlier connection leaves before the write. A failed write may still have saved the new
     * one, so the earlier one returns only after the system confirms it. Without that, Studio clears
     * what it saved and stays signed out. The mark covers all of it: when not even the clearing
     * works, or Studio stops halfway, the next start does not take the entry for a sign-in.
     */
    async connect(tokens: StoreTokens) {
      await ready();
      const mark = (generation += 1);
      const before = saved;
      saved = null;
      access = null;
      renewing = null;
      interrupted = false;
      let started = false;
      const adopted = adopt(tokens, mark, null, {
        begin: () => {
          try {
            pending.set();
          } catch {
            throw new StoreError('failed', 'Studio could not prepare the sign-in.');
          }
          started = true;
        },
        undo: async () => {
          if (mark !== generation) return;
          const restored =
            before !== null &&
            // Without the mark, nothing touched the entry of the earlier connection.
            (!started ||
              (await write(before, mark).then(
                () => true,
                () => false,
              )));
          if (restored) saved = before;
          else if (started) await write(null, mark).catch(() => undefined);
        },
      });
      transition = adopted.catch(() => undefined);
      await adopted;
    },
    /**
     * Forgets the connection here even when the store cannot be told. Returns false then, because
     * this Studio stays in the store's device list until the person removes it there. Signing out
     * everywhere succeeds only when the store says so; otherwise nothing changes here either.
     */
    async disconnect(scope?: 'all') {
      await ready();
      const mark = generation;
      if (scope && !saved?.refresh)
        throw new StoreError(saved ? 'expired' : 'signed_out', 'The store was not told.');
      let told = !saved?.lost;
      if (saved?.refresh)
        try {
          const response = await send('/session', {
            mark,
            method: 'DELETE',
            body: scope ? { scope } : {},
          });
          told = response.ok;
          await response.body?.cancel().catch(() => undefined);
          if (scope && !told) throw storeStatusError(response.status);
        } catch (error) {
          if (scope) throw error;
          told = error instanceof StoreError && error.code === 'expired';
        }
      // Somebody signed in again meanwhile: that connection is not the one to forget.
      if (mark !== generation) return told;
      generation += 1;
      access = null;
      renewing = null;
      saved = null;
      await write(null, generation, () => {
        try {
          pending.set();
        } catch {
          // Signing out does not wait for the mark: the removal itself can still work.
        }
      });
      return told;
    },
  };
}

export type StoreSession = ReturnType<typeof createStoreSession>;
