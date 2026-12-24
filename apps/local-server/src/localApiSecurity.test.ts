import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLocalApiSecurityMiddleware,
  isAllowedLocalApiOrigin,
  isLocalStudioAction,
} from './localApiSecurity';
import { Hono } from 'hono';

describe('localApiSecurity', () => {
  afterEach(() => vi.unstubAllEnvs());

  const server = 'http://127.0.0.1:18000/api/test';
  const allowed = (origin?: string) => isAllowedLocalApiOrigin(origin, server);
  const acts = (origin: string) =>
    isLocalStudioAction({
      url: server,
      header: (name) => (name === 'Origin' ? origin : 'CozyStudio'),
    });

  it('takes the page of this server and the configured interface, and no other local page', () => {
    vi.stubEnv('STUDIO_UI_ORIGIN', '');
    const own = ['http://127.0.0.1:18000', 'http://localhost:18000', 'http://[::1]:18000'];
    for (const origin of own)
      expect([origin, allowed(origin), acts(origin)]).toEqual([origin, true, true]);
    const others = ['http://localhost:5173', 'http://localhost:17222', 'https://127.0.0.1:18000'];
    for (const origin of others)
      expect([origin, allowed(origin), acts(origin)]).toEqual([origin, false, false]);

    vi.stubEnv('STUDIO_UI_ORIGIN', 'http://127.0.0.1:5173');
    for (const origin of ['http://localhost:5173', own[0]])
      expect([origin, allowed(origin), acts(origin)]).toEqual([origin, true, true]);
    expect(allowed('http://localhost:17222')).toBe(false);

    // The general list lets a page read and write; it does not make it Studio's own page.
    vi.stubEnv('STUDIO_ALLOWED_ORIGINS', 'http://127.0.0.1:4000');
    expect([allowed('http://127.0.0.1:4000'), acts('http://127.0.0.1:4000')]).toEqual([
      true,
      false,
    ]);
    // Programs, such as the agent bridge, send no origin and are not a page.
    expect([allowed(undefined), acts('')]).toEqual([true, false]);
  });

  it('rejects file:// origins', () => {
    expect(allowed('file://')).toBe(false);
    expect(allowed('file:///C:/CozyStudio/index.html')).toBe(false);
  });

  it('rejects external or non-loopback origins', () => {
    expect(allowed('https://example.com')).toBe(false);
    expect(allowed('http://evil.attacker.org:17222')).toBe(false);
    expect(allowed('http://192.168.1.100:17222')).toBe(false);
    expect(allowed('invalid-url')).toBe(false);
  });

  it('rejects rebinding hosts even without Origin and preserves allowed browser clients', async () => {
    const app = new Hono();
    app.use('*', createLocalApiSecurityMiddleware({ allowedOrigins: ['https://studio.example'] }));
    app.get('/api/catalog', (c) => c.json({ ok: true }));
    for (const origin of [undefined, 'http://localhost:17222']) {
      const response = await app.request('http://rebound.attacker.test:17223/api/catalog', {
        headers: origin ? { Origin: origin } : undefined,
      });
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({
        error: 'Forbidden host',
        code: 'forbidden_host',
      });
    }
    for (const hostname of ['localhost', '127.0.0.1', '[::1]']) {
      const response = await app.request(`http://${hostname}:17223/api/catalog`, {
        headers: { Origin: 'https://studio.example' },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://studio.example');
    }
  });

  it('varies cached responses by Origin while preserving Vary and origin restrictions', async () => {
    const app = new Hono();
    app.use('*', async (c, next) => {
      c.header('Vary', 'Accept-Encoding');
      await next();
    });
    app.use('*', createLocalApiSecurityMiddleware());
    app.get('/test', (c) => c.json({ ok: true }));
    app.get('/existing-origin', (c) => {
      c.header('Vary', 'origin, Accept-Encoding');
      return c.json({ ok: true });
    });

    const noOriginResponse = await app.request('/test');
    expect(noOriginResponse.status).toBe(200);
    expect(noOriginResponse.headers.get('Vary')).toBe('Accept-Encoding, Origin');
    expect(noOriginResponse.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const allowedResponse = await app.request('/test', {
      headers: { Origin: 'http://localhost' },
    });
    expect(allowedResponse.status).toBe(200);
    expect(allowedResponse.headers.get('Vary')).toBe('Accept-Encoding, Origin');
    expect(allowedResponse.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost');

    const forbiddenResponse = await app.request('/test', {
      headers: { Origin: 'https://malicious.org' },
    });
    expect(forbiddenResponse.status).toBe(403);
    expect(forbiddenResponse.headers.get('Vary')).toBe('Accept-Encoding, Origin');
    expect(forbiddenResponse.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const fileOriginResponse = await app.request('/test', {
      headers: { Origin: 'file://' },
    });
    expect(fileOriginResponse.status).toBe(403);
    expect(fileOriginResponse.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const existingOriginResponse = await app.request('/existing-origin');
    expect(existingOriginResponse.headers.get('Vary')).toBe('origin, Accept-Encoding');

    const preflightResponse = await app.request('/test', { method: 'OPTIONS' });
    expect(preflightResponse.status).toBe(204);
    expect(preflightResponse.headers.get('Vary')).toBe('Accept-Encoding, Origin');
    expect(preflightResponse.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
