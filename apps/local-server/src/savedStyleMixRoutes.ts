import { serverText } from '../../../packages/shared/src/serverMessages';
import { Hono } from 'hono';
import {
  sanitizeCreateSavedStyleMixInput,
  sanitizeUpdateSavedStyleMixInput,
  type SavedStyleMix,
} from '../../../packages/shared/src/savedStyleMixes';
import type { SavedStyleMixStore } from './sqliteSavedStyleMixes';
import type { publishEvent } from './events';

interface SavedStyleMixRoutesDependencies {
  store: SavedStyleMixStore;
  publishEvent?: typeof publishEvent;
}

async function readJsonBody(request: { json: () => Promise<unknown> }) {
  return request.json().catch(() => ({ __invalidJson: true }) as { __invalidJson: true });
}

function isInvalidJsonMarker(value: unknown): value is { __invalidJson: true } {
  return typeof value === 'object' && value !== null && '__invalidJson' in value;
}

function invalidJson(c: { json: (payload: unknown, status: 400) => Response }) {
  return c.json(
    {
      error: 'Invalid request body',
      errorText: serverText('job.body'),
      code: 'invalid_json',
      reason: 'Request body must be valid JSON.',
    },
    400,
  );
}

function invalidPayload(
  c: { json: (payload: unknown, status: 400) => Response },
  issues: string[],
) {
  return c.json(
    {
      error: 'Invalid request body',
      errorText: serverText('job.body'),
      code: 'invalid_request_body',
      reason: issues.join(' '),
      issues,
    },
    400,
  );
}

function notFound(c: { json: (payload: unknown, status: 404) => Response }) {
  return c.json(
    { error: 'Saved style mix not found', errorText: serverText('style.mix'), code: 'not_found' },
    404,
  );
}

function publishMixEvent(
  publish: typeof publishEvent | undefined,
  type: string,
  mix: SavedStyleMix,
) {
  publish?.(type, {
    id: mix.id,
    name: mix.name,
    updatedAt: mix.updatedAt,
  });
}

export function createSavedStyleMixRoutes({
  store,
  publishEvent: publish,
}: SavedStyleMixRoutesDependencies) {
  const routes = new Hono();

  routes.get('/', (c) => {
    return c.json({
      mixes: store.listSavedStyleMixes(),
    });
  });

  routes.post('/', async (c) => {
    const body = await readJsonBody(c.req);
    if (isInvalidJsonMarker(body)) return invalidJson(c);

    const sanitized = sanitizeCreateSavedStyleMixInput(body);
    if (!sanitized.ok || !sanitized.value) return invalidPayload(c, sanitized.issues);

    const mix = store.createSavedStyleMix(sanitized.value);
    publishMixEvent(publish, 'style.mix.created', mix);
    return c.json(mix, 201);
  });

  routes.get('/:id', (c) => {
    const mix = store.getSavedStyleMix(c.req.param('id'));
    if (!mix) return notFound(c);
    return c.json(mix);
  });

  routes.patch('/:id', async (c) => {
    const body = await readJsonBody(c.req);
    if (isInvalidJsonMarker(body)) return invalidJson(c);

    const sanitized = sanitizeUpdateSavedStyleMixInput(body);
    if (!sanitized.ok || !sanitized.value) return invalidPayload(c, sanitized.issues);

    const mix = store.updateSavedStyleMix(c.req.param('id'), sanitized.value);
    if (!mix) return notFound(c);
    publishMixEvent(publish, 'style.mix.updated', mix);
    return c.json(mix);
  });

  routes.delete('/:id', (c) => {
    const mix = store.deleteSavedStyleMix(c.req.param('id'));
    if (!mix) return notFound(c);
    publishMixEvent(publish, 'style.mix.deleted', mix);
    return c.json(mix);
  });

  return routes;
}
