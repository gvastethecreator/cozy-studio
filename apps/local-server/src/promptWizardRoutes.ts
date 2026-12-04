import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { visualTransportIsAutomatic } from '../../../packages/prompt-wizard/domain/analysis/contracts';
import { normalizeVisualAnalysisOutput } from '../../../packages/prompt-wizard/domain/analysis/validation';
import { parseStrictJson } from '../../../packages/prompt-wizard/server/companion/strictJson';
import {
  LibraryError,
  libraryHttpStatus,
} from '../../../packages/prompt-wizard/server/local/errors';
import type { LocalLibrary } from '../../../packages/prompt-wizard/server/local/library';
import { runLibraryOperation } from '../../../packages/prompt-wizard/server/local/operations';
import { resolveLibraryFile } from '../../../packages/prompt-wizard/server/local/paths';
import { MAX_LIBRARY_HTTP_BYTES } from '../../../packages/prompt-wizard/server/local/validate';
import type { VisualAnalysisRuntime } from '../../../packages/prompt-wizard/server/visual/analysisRuntime';
import { VisualProviderError } from '../../../packages/prompt-wizard/server/visual/claudeCode';
import {
  MAX_VISUAL_REQUEST_BYTES,
  validateVisualRequest,
} from '../../../packages/prompt-wizard/server/visual/requestValidation';

export const PROMPT_WIZARD_API_ROOT = '/api/prompt-wizard/v1';
const PROVIDER_INSPECTION_MS = 25_000;
const VISUAL_ANALYSIS_MS = 190_000;

export function getPromptWizardRequestIdleTimeout(method: string, pathname: string) {
  if (method === 'GET' && pathname === `${PROMPT_WIZARD_API_ROOT}/visual/providers`) {
    return PROVIDER_INSPECTION_MS / 1000 + 5;
  }
  if (method === 'POST' && pathname === `${PROMPT_WIZARD_API_ROOT}/visual/analyze`) {
    return VISUAL_ANALYSIS_MS / 1000 + 10;
  }
  if (method === 'POST' && pathname === `${PROMPT_WIZARD_API_ROOT}/library`) return 65;
  return undefined;
}

export function createPromptWizardRoutes(runtime: VisualAnalysisRuntime) {
  const routes = new Hono<{ Variables: { wizardOrigin: string } }>();
  const secret = randomBytes(32);
  const tokenFor = (origin: string) =>
    createHmac('sha256', secret).update(origin).digest('base64url');
  let library: Promise<LocalLibrary> | undefined;
  let activeAnalysis = false;
  const shutdown = new AbortController();
  const libraryOperations = new Set<Promise<unknown>>();
  const getLibrary = () =>
    (library ??= import('../../../packages/prompt-wizard/server/local/library')
      .then(({ openLibrary }) => openLibrary(resolveLibraryFile()))
      .catch((error: unknown) => {
        library = undefined;
        throw error;
      }));

  routes.use('*', async (context, next) => {
    const host = context.req.header('Host');
    // Vite preserves the browser-facing Host while Bun's Request URL uses the listener port.
    const origin =
      host && /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(host)
        ? `http://${host}`
        : null;
    const suppliedOrigin = context.req.header('Origin');
    context.header('Cache-Control', 'no-store');

    // The browsers' fetch metadata blocks sibling loopback origins as well as remote sites.
    if (
      !origin ||
      context.req.header('Sec-Fetch-Site') !== 'same-origin' ||
      context.req.header('X-Requested-With') !== 'PromptWizard' ||
      ((suppliedOrigin !== undefined || context.req.method === 'POST') && suppliedOrigin !== origin)
    ) {
      return context.json(
        { schemaVersion: 1, message: 'Abre Prompt Wizard desde Cozy Studio.' },
        403,
      );
    }
    if (shutdown.signal.aborted) {
      return context.json({ schemaVersion: 1, message: 'Cozy Studio se está cerrando.' }, 503);
    }
    context.set('wizardOrigin', origin);
    if (context.req.path.endsWith('/session') && context.req.method === 'POST') return next();
    const received = Buffer.from(context.req.header('Authorization') ?? '');
    const expected = Buffer.from(`Bearer ${tokenFor(origin)}`);
    if (received.byteLength !== expected.byteLength || !timingSafeEqual(received, expected)) {
      return context.json(
        { schemaVersion: 1, message: 'Vuelve a abrir la biblioteca local.' },
        401,
      );
    }
    return next();
  });

  routes.post('/session', (context) => {
    const token = tokenFor(context.get('wizardOrigin'));
    return context.json({ schemaVersion: 1, tokenType: 'Bearer', token });
  });

  routes.get('/library/revision', async (context) => {
    try {
      const opened = await getLibrary();
      return context.json({ schemaVersion: 1, revision: opened.revision() });
    } catch {
      return context.json(
        { schemaVersion: 1, message: 'No se pudo abrir la biblioteca local.' },
        500,
      );
    }
  });

  routes.post(
    '/library',
    bodyLimit({
      maxSize: MAX_LIBRARY_HTTP_BYTES,
      onError: (context) =>
        context.json(
          { schemaVersion: 1, message: 'La solicitud supera el tamaño de la biblioteca.' },
          413,
        ),
    }),
    async (context) => {
      let body: unknown;
      try {
        body = parseStrictJson(await context.req.text());
      } catch {
        return context.json(
          {
            schemaVersion: 1,
            message: 'La solicitud debe ser JSON válido, sin claves duplicadas.',
          },
          400,
        );
      }
      if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        !('operation' in body) ||
        typeof body.operation !== 'string' ||
        Object.keys(body).some((key) => key !== 'operation' && key !== 'input')
      ) {
        return context.json(
          { schemaVersion: 1, message: 'La solicitud de biblioteca está malformada.' },
          400,
        );
      }
      if (shutdown.signal.aborted) {
        return context.json({ schemaVersion: 1, message: 'Cozy Studio se está cerrando.' }, 503);
      }
      let pending: Promise<unknown> | undefined;
      try {
        const { operation } = body;
        const input = 'input' in body ? body.input : {};
        const response = getLibrary().then(async (opened) => {
          const result = await runLibraryOperation(opened, operation, input);
          return { schemaVersion: 1, revision: opened.revision(), result };
        });
        pending = response;
        libraryOperations.add(pending);
        return context.json(await response);
      } catch (error) {
        if (error instanceof LibraryError) {
          return context.json(
            { schemaVersion: 1, message: error.message.slice(0, 500) },
            libraryHttpStatus(error) as 400 | 404 | 408 | 409 | 413,
          );
        }
        return context.json(
          { schemaVersion: 1, message: 'La biblioteca local no pudo completar la operación.' },
          500,
        );
      } finally {
        if (pending) libraryOperations.delete(pending);
      }
    },
  );

  routes.get('/visual/providers', async (context) => {
    const signal = AbortSignal.any([
      context.req.raw.signal,
      shutdown.signal,
      AbortSignal.timeout(PROVIDER_INSPECTION_MS),
    ]);
    try {
      const providers = await runtime.inspect(signal);
      signal.throwIfAborted();
      return context.json({ schemaVersion: 1, providers });
    } catch {
      return context.json(
        { schemaVersion: 1, message: 'No se pudo completar la detección de clientes.' },
        signal.aborted ? 408 : 502,
      );
    }
  });

  routes.post(
    '/visual/analyze',
    bodyLimit({
      maxSize: MAX_VISUAL_REQUEST_BYTES,
      onError: (context) =>
        context.json({ schemaVersion: 1, message: 'La imagen supera el tamaño permitido.' }, 413),
    }),
    async (context) => {
      if (activeAnalysis) {
        return context.json(
          { schemaVersion: 1, message: 'Ya hay un análisis activo. Espera o cancélalo.' },
          409,
        );
      }
      activeAnalysis = true;
      try {
        let input: ReturnType<typeof validateVisualRequest>;
        try {
          input = validateVisualRequest(parseStrictJson(await context.req.text()));
        } catch (error) {
          return context.json(
            {
              schemaVersion: 1,
              message: error instanceof Error ? error.message : 'Solicitud visual inválida.',
            },
            400,
          );
        }
        if (!visualTransportIsAutomatic(input.providerId) || input.providerId === 'grok') {
          return context.json(
            { schemaVersion: 1, message: 'Este cliente usa el paquete de intercambio.' },
            400,
          );
        }

        const signal = AbortSignal.any([
          context.req.raw.signal,
          shutdown.signal,
          AbortSignal.timeout(VISUAL_ANALYSIS_MS),
        ]);
        try {
          signal.throwIfAborted();
          const result = await runtime.analyze(input, signal);
          signal.throwIfAborted();
          const report = typeof result === 'string' ? parseStrictJson(result) : result;
          if (JSON.stringify(report).length > 2 * 1024 * 1024)
            throw new Error('Output exceeds the report limit.');
          const schema = input.outputSchema as {
            required?: string[];
            properties?: Record<string, { minItems?: number; maxItems?: number }>;
          };
          const prompts = schema.properties?.prompts;
          normalizeVisualAnalysisOutput(report, {
            providerId: input.providerId,
            generateTechnicalReport: schema.required?.includes('technicalAnalysis') ?? true,
            generateGeneralPrompts: schema.required?.includes('prompts') ?? true,
            expectedPromptCount:
              prompts?.minItems === prompts?.maxItems ? prompts?.minItems : undefined,
          });
          return context.json({ schemaVersion: 1, providerId: input.providerId, report });
        } catch (error) {
          if (signal.aborted) {
            return context.json(
              { schemaVersion: 1, message: 'El análisis se canceló o agotó el tiempo disponible.' },
              408,
            );
          }
          if (error instanceof VisualProviderError) {
            // A provider sign-in problem must not invalidate the browser's local Wizard session.
            const status = error.code === 'CLIENT_AUTH_REQUIRED' ? 409 : 502;
            return context.json(
              { schemaVersion: 1, code: error.code, message: error.message },
              status,
            );
          }
          return context.json(
            { schemaVersion: 1, message: 'El cliente no entregó un informe válido.' },
            502,
          );
        }
      } finally {
        activeAnalysis = false;
      }
    },
  );

  return {
    routes,
    async close() {
      shutdown.abort();
      try {
        await runtime.close();
      } finally {
        await Promise.allSettled(libraryOperations);
        (await library?.catch(() => undefined))?.close();
      }
    },
  };
}
