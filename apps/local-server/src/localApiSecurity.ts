import type { MiddlewareHandler } from 'hono';

const CORS_METHODS = 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS';
const CORS_HEADERS = 'Content-Type, Authorization, X-Requested-With, If-Match';

export interface LocalApiSecurityOptions {
  allowedOrigins?: Iterable<string>;
}

function normalizeOrigin(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

function readEnvAllowedOrigins() {
  const raw = process.env.STUDIO_ALLOWED_ORIGINS;
  if (!raw) return [];
  return raw.split(/[;,]/).flatMap((origin) => {
    const trimmed = origin.trim();
    return trimmed ? [trimmed] : [];
  });
}

function createAllowedOriginSet(extraOrigins: Iterable<string> = []) {
  const origins = new Set<string>();
  for (const origin of [...readEnvAllowedOrigins(), ...extraOrigins]) {
    const normalized = normalizeOrigin(origin);
    if (normalized) origins.add(normalized);
  }
  return origins;
}

function applyCorsHeaders(headers: Headers, origin: string | null) {
  const vary = headers.get('Vary')?.split(',') ?? [];
  if (!vary.some((value) => ['origin', '*'].includes(value.trim().toLowerCase()))) {
    headers.append('Vary', 'Origin');
  }
  if (!origin) return;
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Methods', CORS_METHODS);
  headers.set('Access-Control-Allow-Headers', CORS_HEADERS);
}

export function isLoopbackHostname(hostname: string) {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '::1'
  );
}

/** `localhost`, `127.0.0.1` and `[::1]` name the same page; the scheme and the port have to match. */
function pageOf(value: string) {
  const origin = normalizeOrigin(value);
  if (!origin) return null;
  const url = new URL(origin);
  return isLoopbackHostname(url.hostname) ? `${url.protocol}//loopback:${url.port}` : origin;
}

/**
 * Whether an origin is the interface of this Studio: the page that this server itself serves, or the
 * page that `STUDIO_UI_ORIGIN` names. The page of another program on this computer has another port
 * and does not pass, also on the port of the development UI.
 */
export function isStudioInterfaceOrigin(origin: string, requestUrl: string) {
  const page = pageOf(origin);
  const configured = process.env.STUDIO_UI_ORIGIN?.trim() ?? '';
  return page !== null && [requestUrl, configured].some((value) => pageOf(value) === page);
}

/** An action that puts a window on this computer: only Studio's own page on a loopback host. */
export function isLocalStudioAction(request: {
  url: string;
  header(name: string): string | undefined;
}) {
  try {
    const origin = request.header('Origin') ?? '';
    return (
      request.header('X-Requested-With') === 'CozyStudio' &&
      isStudioInterfaceOrigin(origin, request.url) &&
      isLoopbackHostname(new URL(origin).hostname) &&
      isLoopbackHostname(new URL(request.url).hostname)
    );
  } catch {
    return false;
  }
}

/**
 * A request without an origin comes from a program, such as the agent bridge, and not from a page. A
 * page has to be the interface of this Studio or an origin that the configuration names.
 */
export function isAllowedLocalApiOrigin(
  origin: string | undefined,
  requestUrl: string,
  allowedOrigins: Iterable<string> = [],
) {
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  return (
    normalized !== null &&
    (isStudioInterfaceOrigin(normalized, requestUrl) ||
      createAllowedOriginSet(allowedOrigins).has(normalized))
  );
}

export function createLocalApiSecurityMiddleware(
  options: LocalApiSecurityOptions = {},
): MiddlewareHandler {
  const allowedOrigins = createAllowedOriginSet(options.allowedOrigins);

  return async (c, next) => {
    if (!isLoopbackHostname(new URL(c.req.url).hostname)) {
      return c.json({ error: 'Forbidden host', code: 'forbidden_host' }, 403);
    }
    const origin = c.req.header('Origin');
    const normalizedOrigin = origin ? normalizeOrigin(origin) : null;

    if (
      origin &&
      (!normalizedOrigin || !isAllowedLocalApiOrigin(normalizedOrigin, c.req.url, allowedOrigins))
    ) {
      applyCorsHeaders(c.res.headers, null);
      return c.json(
        {
          error: 'Forbidden origin',
          code: 'forbidden_origin',
        },
        403,
      );
    }

    if (c.req.method === 'OPTIONS') {
      const headers = c.res.headers;
      applyCorsHeaders(headers, normalizedOrigin);
      headers.set('Access-Control-Max-Age', '600');
      return new Response(null, { status: 204, headers });
    }

    await next();

    applyCorsHeaders(c.res.headers, normalizedOrigin);
  };
}
