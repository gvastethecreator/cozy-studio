import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { StoreConnecting, StoreErrorCode } from '../../../../packages/shared/src/store';
import type { StoreClient } from './client';
import { StoreError } from './errors';
import { parseTokens, returnTokens, type StoreTokens } from './session';

/** The email link lasts ten minutes; leave time to find the message. */
const CONNECT_MS = 15 * 60_000;
const CALLBACK = '/callback';

const PAGES = {
  en: {
    done: ['Cozy Studio is connected', 'You can close this tab.'],
    failed: ['Cozy Studio did not connect', 'Go back to Studio and sign in again.'],
  },
  es: {
    done: ['Cozy Studio está conectado', 'Ya puedes cerrar esta pestaña.'],
    failed: ['Cozy Studio no se conectó', 'Vuelve a Studio e inicia sesión de nuevo.'],
  },
} as const;
export type ConnectLanguage = keyof typeof PAGES;

function answer(
  response: ServerResponse,
  status: number,
  language: ConnectLanguage,
  result: 'done' | 'failed',
) {
  const [title, text] = PAGES[language][result];
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    'Content-Type': 'text/html; charset=utf-8',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    Connection: 'close',
  });
  response.end(
    `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>:root{color-scheme:light dark}body{min-height:90vh;margin:0;display:grid;place-content:center;gap:.5rem;text-align:center;font:1rem/1.5 system-ui,sans-serif}h1{font-size:1.5rem;margin:0}p{margin:0;opacity:.75}</style><h1>${title}</h1><p>${text}</p></html>`,
  );
}

const same = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** The short code both screens show for one request. */
export function visualCode(method: string, challenge: string, redirect: string, state: string) {
  const digest = createHash('sha256')
    .update(JSON.stringify([method, challenge, redirect, state]))
    .digest('hex');
  return `S-${digest.slice(0, 6).toUpperCase()}`;
}

/**
 * Connects this Studio through the browser: a one-use code comes back to a loopback address that
 * only this computer reaches, and only the verifier kept here turns it into tokens.
 */
export function createStoreConnector(
  client: StoreClient,
  onConnected: (tokens: StoreTokens) => Promise<void>,
) {
  let current: {
    info: StoreConnecting | null;
    ready: Promise<StoreConnecting>;
    close: () => void;
  } | null = null;
  let error: StoreErrorCode | null = null;

  // Keep a local ending when the shop cannot serve the return page.
  const finish = async (
    response: ServerResponse,
    language: ConnectLanguage,
    result: 'done' | 'failed',
  ) => {
    const page = new URL('/connect', client.origin);
    const available = await fetch(page, {
      method: 'HEAD',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(2500),
    }).then(
      (reply) => reply.ok,
      () => false,
    );
    if (!available) return answer(response, result === 'done' ? 200 : 502, language, result);
    page.hash = result;
    response.writeHead(303, {
      Location: page.href,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      Connection: 'close',
    });
    response.end();
  };

  const cancel = () => {
    current?.close();
    current = null;
    error = null;
  };

  return {
    state: () => ({ connecting: current?.info ?? null, connectError: error }),
    cancel,
    start(language: ConnectLanguage): Promise<StoreConnecting> {
      cancel();
      const verifier = randomBytes(32).toString('base64url');
      const state = randomBytes(32).toString('base64url');
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      let redirect = '';
      let used = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const server = createServer((request, response) => {
        // A wrong visit is refused and the wait goes on, so another page cannot end a sign-in.
        const refuse = () => answer(response, 400, language, 'failed');
        let url: URL;
        try {
          url = new URL(request.url ?? '', redirect);
        } catch {
          return refuse();
        }
        const code = url.searchParams.get('code') ?? '';
        if (
          request.method !== 'GET' ||
          used ||
          current !== attempt ||
          request.headers.host !== new URL(redirect).host ||
          url.origin + url.pathname !== redirect ||
          !same(url.searchParams.get('state') ?? '', state) ||
          !/^[\w-]{20,200}$/.test(code)
        )
          return refuse();
        used = true;
        void (async () => {
          try {
            const tokens = parseTokens(
              await client.json('/devices/redeem', {
                method: 'POST',
                body: { code, verifier, redirect },
              }),
            );
            if (current !== attempt) {
              await returnTokens(client, tokens);
              throw new StoreError('cancelled', 'Cancelled.');
            }
            await onConnected(tokens);
            await finish(response, language, 'done');
            if (current === attempt) error = null;
          } catch (reason) {
            await finish(response, language, 'failed');
            if (current === attempt) {
              error = reason instanceof StoreError ? reason.code : 'failed';
              // The code was refused, not the account: "sign in again" would be the wrong advice.
              if (error === 'expired') error = 'changed';
            }
          } finally {
            attempt.close();
            if (current === attempt) current = null;
          }
        })();
      });
      const attempt: NonNullable<typeof current> = {
        info: null,
        ready: null as unknown as Promise<StoreConnecting>,
        close: () => {
          clearTimeout(timer);
          server.close();
        },
      };
      // The last request wins from here on, also while the address is not open yet.
      current = attempt;
      const listen = async (): Promise<StoreConnecting> => {
        try {
          await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', resolve);
          });
        } catch (reason) {
          if (current === attempt) current = null;
          throw reason;
        }
        if (current !== attempt) {
          attempt.close();
          // Two pages asked at once: both follow the sign-in that goes on.
          if (current) return current.ready;
          throw new StoreError('cancelled', 'Cancelled.');
        }
        server.unref();
        redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}${CALLBACK}`;
        const url = new URL('/connect', client.origin);
        url.hash = new URLSearchParams({ method: 'S256', challenge, redirect, state }).toString();
        attempt.info = {
          url: url.href,
          visual: visualCode('S256', challenge, redirect, state),
          expiresAt: Date.now() + CONNECT_MS,
        };
        timer = setTimeout(() => {
          attempt.close();
          if (current !== attempt) return;
          current = null;
          error = 'changed';
        }, CONNECT_MS);
        timer.unref?.();
        return attempt.info;
      };
      attempt.ready = listen();
      return attempt.ready;
    },
  };
}
