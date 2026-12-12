import { lookup } from 'node:dns/promises';
import { isIPv4, isIPv6 } from 'node:net';
import { checkServerIdentity } from 'node:tls';
import { z } from 'zod';
import type { CodeExtensionProvider } from '../../../../../packages/shared/src/extensionApi/providers';
import type { CodeExtensionPermission } from '../../../../../packages/shared/src/extensionApi/manifest';
import { maskSecretHint } from '../../auth/googleCredentials';
import type { ProviderSecretStore } from '../../providers/secretStore';

const MAX_REQUEST = 8 * 1024 * 1024;
const MAX_RESPONSE = 16 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_CALLS = 30;
const DEADLINE = 60_000;
const requestSchema = z.strictObject({
  method: z.enum(['GET', 'POST']),
  url: z.string().min(1).max(2048),
  headers: z.record(z.string().max(64), z.string().max(256)).optional(),
  body: z.union([z.string().max(MAX_REQUEST), z.instanceof(Uint8Array)]).optional(),
});
type Slot = CodeExtensionProvider['credentials'][number];
type Method = z.infer<typeof requestSchema>['method'];

export interface ProviderExecution {
  approvalId?: string;
  extensionId: string;
  provider: CodeExtensionProvider;
  permissions: readonly CodeExtensionPermission[];
  /** From the worker, never from an IPC argument. */
  job: { id: string; providerId: string; attempt: number };
  /** Aborted on cancellation, timeout, disabling or termination of this worker invocation. */
  signal: AbortSignal;
  /** Recheck owner, approved policy, child instance and the running job attempt. */
  isCurrent: (job: ProviderExecution['job']) => boolean;
  /** The worker persists a submission checkpoint before the first request leaves Studio. */
  beforeRequest?: () => void;
}

type Dependencies = {
  store: {
    read: (
      providerId: string,
      slot: string,
      approvalId?: string,
    ) => ReturnType<ProviderSecretStore['read']>;
  };
  audit: (event: {
    extensionId: string;
    slot: string;
    method: Method;
    status: number | null;
    durationMs: number;
  }) => void;
  resolve?: (host: string) => Promise<string[]>;
  send?: (url: URL, options: BunFetchRequestInit) => Promise<Response>;
};

const deny = (): never => {
  throw new Error('Provider request refused.');
};

function publicAddress(ip: string) {
  if (isIPv4(ip)) {
    const [a, b, c] = ip.split('.').map(Number);
    return (
      a > 0 &&
      a < 224 &&
      a !== 10 &&
      a !== 127 &&
      ip !== '168.63.129.16' &&
      !(a === 100 && b >= 64 && b <= 127) &&
      !(a === 169 && b === 254) &&
      !(a === 172 && b >= 16 && b <= 31) &&
      !(a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) &&
      !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
      !(a === 203 && b === 0 && c === 113)
    );
  }
  if (!isIPv6(ip) || ip.includes('%') || ip.includes('.')) return false;
  // Only global unicast, excluding reserved protocol, transition and documentation prefixes.
  const [a, b] = ip.split(':').map((part) => parseInt(part || '0', 16));
  return (
    a >= 0x2000 &&
    a <= 0x3fff &&
    a !== 0x2002 &&
    !(a === 0x2001 && (b <= 0x1ff || b === 0xdb8)) &&
    !(a === 0x3fff && b < 0x1000)
  );
}

function destination(raw: string, method: Method, slot: Slot, previous?: URL) {
  if (raw.length > 2048 || /[^\x21-\x7e]|[%\\?#@]|\x2f\.{1,2}(?:\x2f|$)/.test(raw)) return deny();
  if (!raw.startsWith('https://') && !(previous && raw.startsWith('/') && !raw.startsWith('//')))
    return deny();
  const url = new URL(raw, previous);
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    (previous && previous.origin !== url.origin) ||
    !slot.hosts.includes(url.hostname) ||
    !slot.methods.includes(method) ||
    !slot.pathPrefixes.some((p) => url.pathname.startsWith(p)) ||
    !/^\/[a-zA-Z0-9._~-]+(?:\/[a-zA-Z0-9._~-]+)*\/?$/.test(url.pathname)
  )
    return deny();
  return url;
}

function filteredHeaders(original: Record<string, string> = {}) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(original)) {
    const key = name.toLowerCase();
    if (key === 'authorization' || key === 'x-api-key') continue;
    if (!['accept', 'content-type'].includes(key) || headers.has(key) || /[^\x20-\x7e]/.test(value))
      return deny();
    headers.set(key, value);
  }
  headers.set('accept-encoding', 'identity');
  return headers;
}

async function limitedBody(
  response: Response,
  key: string,
  check: () => void,
  signal: AbortSignal,
) {
  const type = response.headers.get('content-type') ?? '';
  const encoding = response.headers.get('content-encoding');
  if (
    (encoding && encoding !== 'identity') ||
    Number(response.headers.get('content-length')) > MAX_RESPONSE ||
    type.length > 256 ||
    type.includes(key)
  )
    return deny();
  const reader = response.body?.getReader();
  let bytes = new Uint8Array(0);
  let count = 0;
  if (reader) {
    const cancel = () => {
      void reader.cancel().catch(() => {});
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      // A live check can read trust and the active job from disk. Bound that work even for
      // a stream of single-byte chunks, and recheck unconditionally before releasing bytes.
      let checkedAt = Date.now();
      for (;;) {
        const result = await reader.read();
        if (signal.aborted) deny();
        if (Date.now() - checkedAt >= 250) {
          check();
          checkedAt = Date.now();
        }
        if (result.done) break;
        const next = count + result.value.byteLength;
        if (next > MAX_RESPONSE) return deny();
        if (next > bytes.length) {
          const expanded = new Uint8Array(
            Math.min(MAX_RESPONSE, Math.max(4096, bytes.length * 2, next)),
          );
          expanded.set(bytes);
          bytes = expanded;
        }
        bytes.set(result.value, count);
        count = next;
      }
    } finally {
      signal.removeEventListener('abort', cancel);
      cancel();
    }
  }
  check();
  if (Buffer.from(bytes.buffer, 0, count).includes(key)) return deny();
  return {
    status: response.status,
    headers: type ? { 'content-type': type } : {},
    body: bytes.slice(0, count),
  };
}

/** One instance per host. Only the worker can bind a validated provider to a live job. */
export function createCredentialBroker({
  store,
  audit,
  resolve = async (host) => (await lookup(host, { all: true })).map((answer) => answer.address),
  send = (url, options) => fetch(url, options),
}: Dependencies) {
  const windows = new Map<string, { until: number; count: number }>();
  function charge(extensionId: string) {
    const now = Date.now();
    const current = windows.get(extensionId);
    if (!current || current.until <= now)
      windows.set(extensionId, { until: now + 60_000, count: 1 });
    else if (++current.count > MAX_CALLS) deny();
  }
  return function forExecution(scope: ProviderExecution) {
    const { extensionId, job, provider } = scope;
    function check() {
      if (
        scope.signal.aborted ||
        !provider.id.startsWith(extensionId + '/') ||
        job.providerId !== provider.id ||
        !scope.permissions.includes('providers.contribute') ||
        !scope.permissions.includes('credentials.broker') ||
        !scope.isCurrent(job)
      )
        deny();
    }
    function grantedSlot(name: unknown) {
      check();
      return provider.credentials.find((slot) => slot.slot === name) ?? deny();
    }
    return {
      status(name: unknown) {
        const slot = grantedSlot(name);
        const value = store.read(provider.id, slot.slot, scope.approvalId)?.value;
        return { configured: !!value, hint: maskSecretHint(value) };
      },
      async fetch(name: unknown, raw: unknown) {
        const slot = grantedSlot(name);
        const parsed = requestSchema.safeParse(raw);
        if (!parsed.success) return deny();
        const request = parsed.data;
        const started = Date.now();
        let status: number | null = null;

        const key = store.read(provider.id, slot.slot, scope.approvalId)?.value;
        if (!key || !/^[\x21-\x7e]{1,4096}$/.test(key)) return deny();
        const deadline = new AbortController();
        const timer = setTimeout(() => deadline.abort(), DEADLINE);
        const signal = AbortSignal.any([scope.signal, deadline.signal]);
        const live = () => {
          check();
          if (signal.aborted || key !== store.read(provider.id, slot.slot, scope.approvalId)?.value)
            deny();
        };
        const run = async () => {
          let { method } = request;
          if (
            request.body !== undefined &&
            (method === 'GET' || Buffer.byteLength(request.body) > MAX_REQUEST)
          )
            return deny();
          let body =
            request.body instanceof Uint8Array ? new Uint8Array(request.body) : request.body;
          let url = destination(request.url, method, slot);
          const headers = filteredHeaders(request.headers);
          live();
          charge(extensionId);
          const addresses = await resolve(url.hostname);
          live();
          if (!addresses.length || !addresses.every(publicAddress)) return deny();
          const ip = addresses[0];
          const host = url.hostname;
          headers.set('Host', host);
          headers.set(
            slot.inject.header,
            slot.inject.format.replace('{secret}', () => key),
          );
          for (let hop = 0; ; hop++) {
            live();
            const pinned = new URL(url);
            pinned.hostname = isIPv4(ip) ? ip : '[' + ip + ']';
            scope.beforeRequest?.();
            live();
            const response = await send(pinned, {
              method,
              body,
              headers,
              signal,
              redirect: 'manual',
              proxy: false,
              decompress: false,
              keepalive: false,
              verbose: false,
              tls: {
                serverName: host,
                rejectUnauthorized: true,
                checkServerIdentity: (_, certificate) => checkServerIdentity(host, certificate),
              },
            });
            try {
              live();
              status = response.status;
              if (![301, 302, 303, 307, 308].includes(status))
                return await limitedBody(response, key, live, signal);
              const location = response.headers.get('location');
              if (!location || hop >= MAX_REDIRECTS) return deny();
              if (status === 303 || (method === 'POST' && (status === 301 || status === 302))) {
                method = 'GET';
                body = undefined;
                headers.delete('content-type');
              }
              url = destination(location, method, slot, url);
              charge(extensionId);
            } finally {
              if (!response.body?.locked) void response.body?.cancel().catch(() => {});
            }
          }
        };
        let stop: () => void;
        const interrupted = new Promise<never>((_, reject) => {
          stop = () => reject(new Error('Provider request cancelled.'));
          signal.addEventListener('abort', stop, { once: true });
        });
        try {
          const result = await Promise.race([run(), interrupted]);
          live();
          return result;
        } catch {
          return deny();
        } finally {
          clearTimeout(timer);
          signal.removeEventListener('abort', stop!);
          audit({
            extensionId,
            slot: slot.slot,
            method: request.method,
            status,
            durationMs: Date.now() - started,
          });
        }
      },
    };
  };
}
