import { Hono, type Context } from 'hono';
import type {
  StoreGift,
  StoreGiftResponse,
  StoreSignOutResponse,
  StoreState,
} from '../../../packages/shared/src/store';
import { isRecord } from '../../../packages/shared/src/types';
import { isStudioInterfaceOrigin } from './localApiSecurity';
import { StoreError, STORE_ERROR_STATUS } from './store/errors';
import type { GiftService } from './store/gift';
import type { StoreService } from './store/service';

/** The pack store and the open gift of this Studio (ADR 0025). Without them, only the empty state answers. */
export function createStoreRoutes(store: StoreService | null, gift: GiftService | null = null) {
  const app = new Hono();

  app.onError((error, c) => {
    const known = error instanceof StoreError ? error : null;
    if (!known) console.error('[store] The request failed', error);
    const code = known?.code ?? 'failed';
    return c.json(
      { error: known?.message ?? 'The store request failed.', code },
      STORE_ERROR_STATUS[code],
    );
  });
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    // What a person owns is private, so a page of another local program cannot even read it. A
    // request without an origin is the interface's own read or a program, which has no page.
    const origin = c.req.header('Origin');
    if (origin && !isStudioInterfaceOrigin(origin, c.req.url))
      throw new StoreError('denied', 'Only the Studio page can use this.');
    await next();
  });

  app.get('/', async (c) => c.json<StoreState>({ store: store ? await store.state() : null }));

  /**
   * The account belongs to the person: only Studio's own page may act on it. The check above already
   * decided about the origin; an action also has to have one, and the header of Studio's requests.
   */
  const personOnly = (c: Context) => {
    if (!c.req.header('Origin') || c.req.header('X-Requested-With') !== 'CozyStudio')
      throw new StoreError('denied', 'Only the person can do this, in the Studio page.');
  };
  const json = async (c: Context) => {
    const type = c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase();
    const body: unknown = type === 'application/json' ? await c.req.json().catch(() => null) : null;
    if (!isRecord(body)) throw new StoreError('invalid', 'Send a JSON object.');
    return body;
  };
  const text = async (c: Context, field: string, pattern: RegExp) => {
    const value = (await json(c))[field];
    if (typeof value !== 'string' || !pattern.test(value.trim()))
      throw new StoreError('invalid', `Send a valid ${field}.`);
    return value.trim();
  };
  const CODE = /^[\w-]{4,80}$/;
  const ID = /^[\w-]{1,100}$/;
  const param = (c: Context, name: string) => {
    const value = c.req.param(name) ?? '';
    if (!ID.test(value)) throw new StoreError('invalid', `Send a valid ${name}.`);
    return value;
  };

  if (gift) {
    const answer = (c: Context, value: StoreGift | null) =>
      c.json<StoreGiftResponse>({ gift: value });
    app.get('/gift', async (c) => {
      const mode = c.req.query('mode');
      return answer(c, await (mode === 'state' ? gift.state() : gift.current(mode === 'look')));
    });
    app.post('/gift/prepare', async (c) => {
      personOnly(c);
      return answer(c, await gift.prepare());
    });
    app.post('/gift/open', async (c) => {
      personOnly(c);
      return answer(c, await gift.open());
    });
    app.post('/gift/dismiss', async (c) => {
      personOnly(c);
      await gift.dismiss();
      return c.body(null, 204);
    });
    app.get('/gift/pictures/:index', (c) => {
      const { type, bytes } = gift.picture(Number(param(c, 'index')));
      c.header('X-Content-Type-Options', 'nosniff');
      return c.body(new Uint8Array(bytes), 200, { 'Content-Type': type });
    });
  }
  if (!store) return app;

  app.post('/me', async (c) => {
    personOnly(c);
    return c.json({ email: await store.accountEmail() });
  });
  app.post('/connect', async (c) => {
    personOnly(c);
    return c.json(await store.connect((await json(c)).language === 'es' ? 'es' : 'en'));
  });
  app.delete('/connect', (c) => {
    personOnly(c);
    store.cancelConnect();
    return c.body(null, 204);
  });
  app.delete('/session', async (c) => {
    personOnly(c);
    const told = await store.signOut(c.req.query('scope') === 'all' ? 'all' : undefined);
    return c.json<StoreSignOutResponse>({ told });
  });

  app.get('/packs', async (c) =>
    c.json(await (c.req.query('progress') === '1' ? store.progress() : store.packs())),
  );
  app.post('/packs/:grant/install', async (c) => {
    personOnly(c);
    await store.install(param(c, 'grant'));
    return c.json(await store.progress(), 202);
  });
  app.delete('/packs/:grant/install', async (c) => {
    personOnly(c);
    await store.cancelInstall(param(c, 'grant'));
    return c.body(null, 204);
  });

  app.post('/codes/preview', async (c) => {
    personOnly(c);
    return c.json(await store.previewCode(await text(c, 'code', CODE)));
  });
  app.post('/codes/redeem', async (c) => {
    personOnly(c);
    await store.redeemCode(await text(c, 'code', CODE));
    return c.body(null, 204);
  });

  app.get('/gifts', async (c) => c.json(await store.gifts()));
  for (const answer of ['accept', 'refuse'] as const)
    app.post(`/gifts/:id/${answer}`, async (c) => {
      personOnly(c);
      await store.answerGift(param(c, 'id'), answer);
      return c.body(null, 204);
    });

  app.get('/devices', async (c) => c.json(await store.devices()));
  app.delete('/devices/:id', async (c) => {
    personOnly(c);
    await store.removeDevice(param(c, 'id'));
    return c.body(null, 204);
  });

  app.get('/pictures/:style', async (c) => {
    const { type, bytes } = await store.picture(param(c, 'style'));
    c.header('Cache-Control', 'private, max-age=3600');
    c.header('X-Content-Type-Options', 'nosniff');
    return c.body(new Uint8Array(bytes), 200, { 'Content-Type': type });
  });

  return app;
}
