import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { PromptWizardEvent } from '../../shared/src/types';
import {
  visualTransportIsAutomatic,
  type AnalysisPhase,
  type AnalysisPhaseListener,
  type AnalysisRouteErrorBody,
  type AnalysisRouteErrorCode,
  type VisualAnalysisRequest,
} from '../domain/analysis/contracts';
import {
  ANALYSIS_IMAGE_MAX_EDGE,
  analysisDeadlines,
  MAX_ANALYSIS_IMAGE_BYTES,
  MAX_ANALYSIS_REPORT_CHARS,
  MAX_ANALYSIS_REQUEST_BYTES,
  PROVIDER_INSPECTION_MS,
} from '../domain/analysis/limits';
import { normalizeAnalysisOutput } from '../domain/analysis/validation';
import { STUDIO_REFERENCE_IMPORT_MAX_BASE64_CHARS } from '../../shared/src/studioMcp';
import {
  CATALOG_ID_PATTERN,
  readSessionImage,
  type CatalogImageBytes,
  type CozyCatalogAccess,
} from './local/cozyCatalog';
import { LibraryError, libraryHttpStatus } from './local/errors';
import type { LibraryHolder } from './local/libraryHolder';
import { runLibraryOperation } from './local/operations';
import type { OrganizerPlan } from '../../shared/src/organizer';
import {
  applyOrganizerPlan,
  confirmOrganizerPlan,
  newInAppPlan,
  organizerScope,
  queryOrganizerScope,
  runSuggestOrganizerPlan,
  undoOrganizerRun,
} from './local/organizer';
import { organizerBatches, runOrganizerAgent } from './visual/organizerRun';
import { IMAGE_ID_PATTERN, isImageMimeType, MAX_LIBRARY_HTTP_BYTES } from './local/validate';
import { parseStrictJson } from './strictJson';
import type { VisualAnalysisRuntime } from './visual/analysisRuntime';
import {
  LocalEngineError,
  LocalModelsError,
  type LocalModelManager,
  type LocalModelsEvent,
} from './localModels';
import { VisualProviderError } from './visual/claudeCode';
import { VisualProcessError } from './visual/processRunner';
import {
  AnalysisRequestError,
  validateAnalysisImage,
  validateOrganizerAgent,
  validateVisualRequest,
} from './visual/requestValidation';

export { PROMPT_WIZARD_API_ROOT } from '../domain/analysis/limits';

export interface PromptWizardRouteOptions {
  /** Cozy's event channel. */
  publishEvent?: (event: PromptWizardEvent) => void;
  /** Cozy's server log. Entries carry codes and times, never image or report content. */
  log?: (level: 'info' | 'warn', message: string) => void;
  /** Cozy's catalog: session images are catalog ids. */
  catalog?: CozyCatalogAccess;
  /** The local model manager behind `/local-models/*` (plan 6.2). */
  localModels?: LocalModelManager;
}

/** Local-model bodies are small settings, ids and paths. */
const LOCAL_MODELS_BODY_BYTES = 8 * 1024;
/** Keeps the progress stream open through Bun's idle timeout. */
const LOCAL_MODELS_HEARTBEAT_MS = 8_000;

/** A reference name for Cozy's import: no folders, at most 200 characters. */
const referenceName = (value: unknown) =>
  (typeof value === 'string' ? value : '')
    .replace(/[\\/\0]/g, '_')
    .trim()
    .slice(0, 200) || 'prompt-wizard-reference';

type ErrorStatus = 400 | 403 | 404 | 409 | 413 | 429 | 500 | 502 | 503 | 504;

const RETRYABLE = new Set<AnalysisRouteErrorCode>([
  'analysis_busy',
  'analysis_timeout',
  'client_rate_limited',
  'client_analysis_failed',
  'local_service_unavailable',
  'provider_inspection_timeout',
  'library_conflict',
]);

const ENGLISH: Partial<Record<AnalysisRouteErrorCode, string>> = {
  forbidden: 'Open Prompt Wizard from Cozy Studio.',
  shutting_down: 'Cozy Studio is shutting down.',
  invalid_json: 'The request must be strict JSON without duplicate keys.',
  library_request_malformed: 'The library request is malformed.',
  library_request_too_large: 'The request exceeds the library size limit.',
  library_unavailable: 'The local library could not be opened.',
  library_failed: 'The local library could not complete the operation.',
  provider_inspection_timeout: 'Client detection timed out.',
  provider_inspection_failed: 'Client detection failed.',
  analysis_busy: 'Another analysis is running.',
  image_missing: 'The session image is no longer in the Library.',
  image_too_large: 'The image exceeds the allowed size.',
  manual_transport: 'This client uses the manual exchange.',
  analysis_timeout: 'The analysis reached its deadline.',
  analysis_cancelled: 'The analysis was cancelled.',
  local_model_missing: 'The local model or its engine is not installed.',
  local_engine_failed: 'The local engine did not start or stopped unexpectedly.',
  local_engine_no_memory: 'There is not enough free memory to load the local model.',
  report_invalid: 'The client did not return a valid report.',
  analysis_failed: 'The analysis failed.',
};

function errorBody(
  code: AnalysisRouteErrorCode,
  extra: Record<string, unknown> = {},
): AnalysisRouteErrorBody & Record<string, unknown> {
  return {
    schemaVersion: 1,
    code,
    error: ENGLISH[code] ?? code.replaceAll('_', ' '),
    retryable: RETRYABLE.has(code),
    ...extra,
  };
}

const fail = (
  context: Context,
  status: ErrorStatus,
  code: AnalysisRouteErrorCode,
  extra?: Record<string, unknown>,
) => context.json(errorBody(code, extra), status);

const lower = <T extends string>(code: T) => code.toLowerCase() as Lowercase<T>;

/**
 * Maps a failed run to its route code and status. Never 408: Chromium resends a request that gets
 * 408 on a reused connection, which would start the agent again unseen.
 */
function runFailure(error: unknown): { status: ErrorStatus; code: AnalysisRouteErrorCode } {
  if (error instanceof VisualProcessError) {
    switch (error.code) {
      case 'PROCESS_TIMEOUT':
        return { status: 504, code: 'analysis_timeout' };
      case 'PROCESS_CANCELLED':
        return { status: 409, code: 'analysis_cancelled' };
      case 'INPUT_TOO_LARGE':
        return { status: 400, code: 'invalid_request' };
      case 'PROCESS_CLEANUP_FAILED':
        return { status: 502, code: 'analysis_failed' };
      default:
        return { status: 502, code: lower(error.code) };
    }
  }
  if (error instanceof VisualProviderError) {
    switch (error.code) {
      case 'CLIENT_AUTH_REQUIRED':
        // A provider sign-in problem must not look like a broken Wizard session.
        return { status: 409, code: 'client_auth_required' };
      case 'CLIENT_RATE_LIMITED':
        return { status: 429, code: 'client_rate_limited' };
      case 'INVALID_REQUEST':
        return { status: 400, code: 'invalid_request' };
      case 'UNSUPPORTED_PROVIDER':
        return { status: 400, code: 'manual_transport' };
      default:
        return { status: 502, code: lower(error.code) };
    }
  }
  if (error instanceof LocalEngineError) {
    // The local engine's own codes; there is no automatic retry or switch to another agent.
    switch (error.code) {
      case 'cancelled':
        return { status: 409, code: 'analysis_cancelled' };
      case 'no_memory':
        return { status: 503, code: 'local_engine_no_memory' };
      case 'start_failed':
      case 'crashed':
        return { status: 502, code: 'local_engine_failed' };
      default:
        return { status: 409, code: 'local_model_missing' };
    }
  }
  return { status: 502, code: 'report_invalid' };
}

export function createPromptWizardRoutes(
  runtime: VisualAnalysisRuntime,
  library: LibraryHolder,
  options: PromptWizardRouteOptions = {},
) {
  const routes = new Hono();
  let activeAnalysis = false;
  const shutdown = new AbortController();
  const publish = (event: PromptWizardEvent) => {
    try {
      options.publishEvent?.(event);
    } catch {
      /* Events are a hint; a failed publish never fails the request. */
    }
  };
  const log = (level: 'info' | 'warn', message: string) => {
    try {
      options.log?.(level, `Prompt Wizard: ${message}`);
    } catch {
      /* Logging never fails the request. */
    }
  };

  // A session image by its id: a Cozy catalog id, or the SHA-256 of the bytes a v3 session
  // kept. Registered before the header check because `<img>` cannot send headers; it only reads.
  // Cozy's own guard (loopback host, allowed origins) still runs first. 404 means the image is gone.
  routes.get('/images/:imageId', async (context) => {
    if (shutdown.signal.aborted) return fail(context, 503, 'shutting_down');
    const imageId = context.req.param('imageId');
    const kept = IMAGE_ID_PATTERN.test(imageId);
    let image: { mimeType: string; bytes: Uint8Array } | null;
    try {
      if (kept) image = await library.run((opened) => opened.readImage(imageId));
      else if (options.catalog && CATALOG_ID_PATTERN.test(imageId))
        image = await options.catalog.readImage(imageId);
      else image = null;
    } catch {
      return fail(context, 500, 'library_unavailable');
    }
    if (!image) return fail(context, 404, 'library_not_found');
    return context.body(image.bytes as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': image.mimeType,
      // A kept id is its content and never changes; a Library file can be converted in place.
      'Cache-Control': kept ? 'private, max-age=31536000, immutable' : 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  // Local model progress (SSE). Before the header check because `EventSource` cannot send headers;
  // it only reads. Cozy's own guard (loopback host, allowed origins) still runs first.
  routes.get('/local-models/events', (context) => {
    const manager = options.localModels;
    if (!manager) return localModelsFail(context, 'unavailable');
    if (shutdown.signal.aborted) return fail(context, 503, 'shutting_down');
    const encoder = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (text: string) => {
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            cleanup();
          }
        };
        const onEvent = (event: LocalModelsEvent) =>
          send(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        const unsubscribe = manager.subscribe(onEvent);
        const heartbeat = setInterval(() => send(': keep-alive\n\n'), LOCAL_MODELS_HEARTBEAT_MS);
        const stop = () => cleanup();
        cleanup = () => {
          clearInterval(heartbeat);
          unsubscribe();
          shutdown.signal.removeEventListener('abort', stop);
          context.req.raw.signal.removeEventListener('abort', stop);
          try {
            controller.close();
          } catch {
            /* Already closed. */
          }
        };
        shutdown.signal.addEventListener('abort', stop, { once: true });
        context.req.raw.signal.addEventListener('abort', stop, { once: true });
        onEvent({ type: 'engine', engine: manager.engineStatus() });
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  // Cozy's own guard (loopback host, allowed origins, CORS) runs before this one. The custom header
  // keeps cross-site form posts out: a browser cannot send it without a CORS preflight.
  routes.use('*', async (context, next) => {
    context.header('Cache-Control', 'no-store');
    if (context.req.header('X-Requested-With') !== 'PromptWizard') {
      return fail(context, 403, 'forbidden');
    }
    if (shutdown.signal.aborted) return fail(context, 503, 'shutting_down');
    return next();
  });

  // An uploaded or pasted image enters Cozy's catalog once (Cozy's reference import, which
  // stores optimized WebP) and the session keeps the catalog id.
  routes.post(
    '/references',
    bodyLimit({
      maxSize: STUDIO_REFERENCE_IMPORT_MAX_BASE64_CHARS + 64 * 1024,
      onError: (context) => fail(context, 413, 'library_request_too_large'),
    }),
    async (context) => {
      if (!options.catalog) return fail(context, 503, 'library_unavailable');
      let body: unknown;
      try {
        body = parseStrictJson(await context.req.text());
      } catch {
        return fail(context, 400, 'invalid_json');
      }
      const record = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
      if (!isImageMimeType(record.mimeType) || typeof record.data !== 'string' || !record.data)
        return fail(context, 400, 'library_request_malformed');
      try {
        const imported = await options.catalog.importImage({
          name: referenceName(record.name),
          mimeType: record.mimeType,
          base64: record.data,
        });
        return context.json({ schemaVersion: 1, result: imported });
      } catch (error) {
        log('warn', `reference import failed (${error instanceof Error ? error.name : 'error'})`);
        // Cozy's import errors are public texts that never carry a path.
        return fail(context, 400, 'library_invalid', {
          message: error instanceof Error ? error.message.slice(0, 300) : 'Import failed.',
        });
      }
    },
  );

  routes.get('/library/revision', async (context) => {
    try {
      return context.json({
        schemaVersion: 1,
        revision: await library.run((opened) => opened.revision()),
      });
    } catch {
      return fail(context, 500, 'library_unavailable');
    }
  });

  routes.get('/library/analyzed-catalog-ids', async (context) => {
    try {
      return context.json({
        schemaVersion: 1,
        catalogImageIds: await library.run((opened) => opened.listAnalyzedCatalogIds()),
      });
    } catch {
      return fail(context, 500, 'library_unavailable');
    }
  });

  routes.post(
    '/library',
    bodyLimit({
      maxSize: MAX_LIBRARY_HTTP_BYTES,
      onError: (context) => fail(context, 413, 'library_request_too_large'),
    }),
    async (context) => {
      let body: unknown;
      try {
        body = parseStrictJson(await context.req.text());
      } catch {
        return fail(context, 400, 'invalid_json');
      }
      if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        !('operation' in body) ||
        typeof body.operation !== 'string' ||
        Object.keys(body).some((key) => key !== 'operation' && key !== 'input')
      ) {
        return fail(context, 400, 'library_request_malformed');
      }
      if (shutdown.signal.aborted) return fail(context, 503, 'shutting_down');
      try {
        const { operation } = body;
        const input = 'input' in body ? body.input : {};
        const answer = await library.run(async (opened) => {
          const before = opened.revision();
          const result = await runLibraryOperation(opened, operation, input);
          const revision = opened.revision();
          return { revision, changed: revision !== before, result };
        });
        if (answer.changed) {
          publish({
            type: 'prompt_wizard.library_changed',
            payload: { revision: answer.revision },
          });
        }
        return context.json({ schemaVersion: 1, revision: answer.revision, result: answer.result });
      } catch (error) {
        if (error instanceof LibraryError) {
          // The English text is for logs and agents; the browser translates by `reason`.
          return fail(
            context,
            libraryHttpStatus(error) as ErrorStatus,
            `library_${error.code}` as AnalysisRouteErrorCode,
            { message: error.message.slice(0, 500), reason: error.reason, params: error.params },
          );
        }
        return fail(context, 500, 'library_failed');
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
      return signal.aborted
        ? fail(context, 504, 'provider_inspection_timeout')
        : fail(context, 502, 'provider_inspection_failed');
    }
  });

  routes.post(
    '/visual/analyze',
    bodyLimit({
      maxSize: MAX_ANALYSIS_REQUEST_BYTES,
      onError: (context) => fail(context, 413, 'image_too_large'),
    }),
    async (context) => {
      if (activeAnalysis) return fail(context, 409, 'analysis_busy');
      activeAnalysis = true;
      try {
        let call: ReturnType<typeof validateVisualRequest>;
        try {
          call = validateVisualRequest(parseStrictJson(await context.req.text()));
        } catch (error) {
          if (error instanceof AnalysisRequestError) {
            log('warn', `analysis rejected (${error.code}: ${error.reason})`);
            return fail(context, 400, error.code, { reason: error.reason });
          }
          return fail(context, 400, 'invalid_json');
        }
        if (!visualTransportIsAutomatic(call.providerId)) {
          return fail(context, 400, 'manual_transport');
        }

        // The image goes by id, as in `wizard_compose_request`. The agent gets a copy of
        // at most 1568 px; the Library image is not touched. A comparison names two
        // images: the result in `image` and the reference in `referenceImage`.
        const readCopy = async (ref: typeof call.image) => {
          const found = await library.run((opened) =>
            readSessionImage(opened, options.catalog, ref),
          );
          if (!found) return null;
          const copy = options.catalog
            ? await options.catalog.analysisCopy(found, ANALYSIS_IMAGE_MAX_EDGE).catch(() => found)
            : found;
          return { original: found, sent: copy };
        };
        let read: Awaited<ReturnType<typeof readCopy>>;
        let readReference: Awaited<ReturnType<typeof readCopy>> = null;
        try {
          read = await readCopy(call.image);
          if (read && call.referenceImage) readReference = await readCopy(call.referenceImage);
        } catch {
          return fail(context, 503, 'library_unavailable');
        }
        if (!read || (call.referenceImage && !readReference))
          return fail(context, 404, 'image_missing');
        const originalBytes = read.original.bytes.length;
        const sent = read.sent;
        if (
          sent.bytes.length > MAX_ANALYSIS_IMAGE_BYTES ||
          (readReference && readReference.sent.bytes.length > MAX_ANALYSIS_IMAGE_BYTES)
        )
          return fail(context, 413, 'image_too_large');
        let input: VisualAnalysisRequest;
        try {
          const { referenceImage: _reference, ...rest } = call;
          input = {
            ...rest,
            image: validateAnalysisImage({
              mimeType: sent.mimeType,
              base64: Buffer.from(sent.bytes).toString('base64'),
            }),
            ...(readReference
              ? {
                  referenceImage: validateAnalysisImage({
                    mimeType: readReference.sent.mimeType,
                    base64: Buffer.from(readReference.sent.bytes).toString('base64'),
                  }),
                }
              : {}),
          };
        } catch (error) {
          const reason = error instanceof AnalysisRequestError ? error.reason : 'image';
          log('warn', `analysis rejected (invalid_request: ${reason})`);
          return fail(context, 400, 'invalid_request', { reason });
        }
        const imageNote = {
          sentBytes: sent.bytes.length,
          originalBytes,
          ...(sent.width && sent.height ? { width: sent.width, height: sent.height } : {}),
        };

        const deadlines = analysisDeadlines(input.providerId, input.timeoutMs);
        const deadline = AbortSignal.timeout(deadlines.routeMs);
        const signal = AbortSignal.any([context.req.raw.signal, shutdown.signal, deadline]);
        const startedAt = performance.now();
        const phaseStarts: Partial<Record<AnalysisPhase, number>> = {};
        // The model the agent says it runs, for the log when the request left it to the account.
        let reportedModel: string | undefined;
        const enterPhase: AnalysisPhaseListener = (phase, detail) => {
          reportedModel ??= detail?.model;
          // The local engine's wait and load: progress inside `starting`, not a new phase.
          if (detail?.engine && phase === 'starting' && input.sessionId) {
            publish({
              type: 'prompt_wizard.analysis_progress',
              payload: {
                sessionId: input.sessionId,
                phase,
                elapsedMs: Math.round(performance.now() - startedAt),
                engine: detail.engine,
              },
            });
            return;
          }
          if (phaseStarts[phase] !== undefined) return;
          const elapsedMs = Math.round(performance.now() - startedAt);
          phaseStarts[phase] = elapsedMs;
          if (input.sessionId) {
            publish({
              type: 'prompt_wizard.analysis_progress',
              payload: {
                sessionId: input.sessionId,
                phase,
                elapsedMs,
                // The first phase says what the agent receives, for the progress log.
                ...(phase === 'starting' ? { image: imageNote } : {}),
              },
            });
          }
        };
        // Time per phase, with codes only; never image or report content.
        const summary = (outcome: string) => {
          const total = Math.round(performance.now() - startedAt);
          const seen = (['starting', 'thinking', 'writing'] as const).filter(
            (phase) => phaseStarts[phase] !== undefined,
          );
          const phases = seen
            .map((phase, index) => {
              const next = seen[index + 1];
              const end = next === undefined ? total : phaseStarts[next]!;
              return `${phase} ${((end - phaseStarts[phase]!) / 1000).toFixed(1)}s`;
            })
            .join(', ');
          const agent = [input.providerId, input.model ?? reportedModel, input.effort]
            .filter(Boolean)
            .join(' ');
          return `analysis ${outcome} · ${agent} · ${(total / 1000).toFixed(1)}s (${phases})`;
        };
        enterPhase('starting');
        try {
          signal.throwIfAborted();
          const result = await runtime.analyze(input, signal, enterPhase);
          signal.throwIfAborted();
          const report = typeof result === 'string' ? parseStrictJson(result) : result;
          if (JSON.stringify(report).length > MAX_ANALYSIS_REPORT_CHARS)
            throw new Error('Output exceeds the report limit.');
          normalizeAnalysisOutput(report, input.scope, {
            providerId: input.providerId,
            ...input.options,
          });
          log('info', summary('finished'));
          return context.json({ schemaVersion: 1, providerId: input.providerId, report });
        } catch (error) {
          let failure = runFailure(error);
          if (deadline.aborted) failure = { status: 504, code: 'analysis_timeout' };
          else if (signal.aborted) failure = { status: 409, code: 'analysis_cancelled' };
          log(
            failure.code === 'analysis_cancelled' ? 'info' : 'warn',
            summary(`stopped (${failure.code})`),
          );
          return fail(
            context,
            failure.status,
            failure.code,
            failure.code === 'analysis_timeout' ? { timeoutMs: deadlines.agentMs } : {},
          );
        }
      } finally {
        activeAnalysis = false;
      }
    },
  );

  // Local model manager (plan 6.2). Downloads start only here, from the manager's screen.
  const localBody = bodyLimit({
    maxSize: LOCAL_MODELS_BODY_BYTES,
    onError: (context) => localModelsFail(context, 'invalid_request'),
  });
  const withManager =
    (handler: (manager: LocalModelManager, context: Context) => Promise<Response> | Response) =>
    async (context: Context) => {
      const manager = options.localModels;
      if (!manager) return localModelsFail(context, 'unavailable');
      try {
        return await handler(manager, context);
      } catch (error) {
        if (error instanceof LocalModelsError)
          return localModelsFail(context, error.code, error.status);
        log(
          'warn',
          `local models request failed (${error instanceof Error ? error.name : 'error'})`,
        );
        return localModelsFail(context, 'failed', 500);
      }
    };
  const readBody = async (context: Context): Promise<Record<string, unknown>> => {
    let body: unknown;
    try {
      body = parseStrictJson(await context.req.text());
    } catch {
      throw new LocalModelsError('invalid_request');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new LocalModelsError('invalid_request');
    return body as Record<string, unknown>;
  };

  routes.get(
    '/local-models',
    withManager(async (manager, context) => context.json(await manager.status())),
  );
  routes.patch(
    '/local-models/settings',
    localBody,
    withManager(async (manager, context) =>
      context.json({
        schemaVersion: 1,
        settings: await manager.updateSettings(await readBody(context)),
      }),
    ),
  );
  routes.post(
    '/local-models/downloads',
    localBody,
    withManager(async (manager, context) => {
      const body = await readBody(context);
      if (Object.keys(body).some((key) => key !== 'entryId'))
        throw new LocalModelsError('invalid_request');
      return context.json({ schemaVersion: 1, job: manager.startDownload(body.entryId) }, 202);
    }),
  );
  routes.post(
    '/local-models/register',
    localBody,
    withManager(async (manager, context) => {
      const body = await readBody(context);
      if (Object.keys(body).some((key) => key !== 'path'))
        throw new LocalModelsError('invalid_request');
      return context.json({ schemaVersion: 1, job: manager.startRegister(body.path) }, 202);
    }),
  );
  routes.delete(
    '/local-models/job',
    withManager((manager, context) => {
      manager.cancelJob();
      return context.json({ schemaVersion: 1 });
    }),
  );
  routes.delete(
    '/local-models/partials/:entryId',
    withManager(async (manager, context) => {
      await manager.deletePartial(context.req.param('entryId'));
      return context.json({ schemaVersion: 1 });
    }),
  );
  routes.delete(
    '/local-models/entries/:entryId',
    withManager(async (manager, context) => {
      await manager.remove(context.req.param('entryId'));
      return context.json({ schemaVersion: 1 });
    }),
  );
  routes.post(
    '/local-models/engine/release',
    withManager(async (manager, context) => {
      await manager.releaseGpu();
      return context.json({ schemaVersion: 1, engine: manager.engineStatus() });
    }),
  );

  // --- Cozy Organizer routes --------------------------------------------------------------

  const handleOrganizerError = (context: Context, error: unknown) => {
    if (error instanceof LibraryError) {
      return fail(
        context,
        libraryHttpStatus(error) as ErrorStatus,
        `library_${error.code}` as AnalysisRouteErrorCode,
        {
          message: error.message.slice(0, 500),
          reason: error.reason,
          params: error.params,
        },
      );
    }
    log('warn', `organizer request failed (${error instanceof Error ? error.name : 'error'})`);
    return fail(context, 500, 'library_failed');
  };
  const readOrganizerBody = async (
    context: Context,
  ): Promise<Record<string, unknown> | Response> => {
    const raw = await context.req.text();
    if (!raw.trim()) return {};
    try {
      const parsed = parseStrictJson(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return fail(context, 400, 'library_request_malformed');
      }
      return parsed as Record<string, unknown>;
    } catch {
      return fail(context, 400, 'invalid_json');
    }
  };
  /** Running in-app Organizer agent runs, by plan id, for Cancel. */
  const organizerRuns = new Map<string, AbortController>();

  routes.get('/organizer/plans', async (context) => {
    try {
      const plans = await library.run((opened) => opened.listOrganizerPlans(20));
      return context.json({ schemaVersion: 1, plans });
    } catch (error) {
      return handleOrganizerError(context, error);
    }
  });

  routes.get('/organizer/plans/:id', async (context) => {
    try {
      const plan = await library.run((opened) => opened.readOrganizerPlan(context.req.param('id')));
      if (!plan) return fail(context, 404, 'library_not_found');
      return context.json({ schemaVersion: 1, plan });
    } catch (error) {
      return handleOrganizerError(context, error);
    }
  });

  /**
   * Starts an in-app Organizer plan. `engine: 'suggest'` runs the free heuristic and answers the
   * finished plan. `engine: 'agent'` answers at once with an `analyzing` plan and runs the
   * agent in the background, one batch at a time, on the analysis slot (one agent at a time);
   * progress arrives as `prompt_wizard.organizer_progress`, the result as a library change.
   */
  routes.post('/organizer/plans/run', async (context) => {
    if (shutdown.signal.aborted) return fail(context, 503, 'shutting_down');
    const body = await readOrganizerBody(context);
    if (body instanceof Response) return body;
    try {
      if (body.engine !== 'agent') {
        const result = await library.run((opened) => {
          const plan = runSuggestOrganizerPlan(opened, options.catalog, body);
          return { plan, revision: opened.revision() };
        });
        publish({ type: 'prompt_wizard.library_changed', payload: { revision: result.revision } });
        return context.json({ schemaVersion: 1, revision: result.revision, plan: result.plan });
      }
      const catalog = options.catalog;
      if (!catalog?.organizerContactSheet)
        throw new LibraryError('invalid', 'cozyLibraryUnavailable');
      let agent: ReturnType<typeof validateOrganizerAgent>;
      try {
        agent = validateOrganizerAgent(body.agent);
      } catch (error) {
        const reason = error instanceof AnalysisRequestError ? error.reason : 'agent';
        return fail(context, 400, 'invalid_request', { reason });
      }
      if (!visualTransportIsAutomatic(agent.providerId)) {
        return fail(context, 400, 'manual_transport');
      }
      const scope = organizerScope(body);
      const queried = queryOrganizerScope(catalog, scope);
      if (queried.images.length === 0) throw new LibraryError('invalid', 'organizerNoImages');
      if (activeAnalysis) return fail(context, 409, 'analysis_busy');
      activeAnalysis = true;
      let started: OrganizerPlan;
      try {
        started = await library.run((opened) =>
          opened.saveOrganizerPlan(
            newInAppPlan({
              engine: 'agent',
              agentLabel: [agent.providerId, agent.model].filter(Boolean).join(' · '),
              status: 'analyzing',
              workspaceIds: scope.workspaceIds.length
                ? scope.workspaceIds
                : [...new Set(queried.images.map((image) => image.workspaceId))],
              mode: scope.mode,
              guidance: scope.guidance,
              totalImages: queried.images.length,
              truncated: queried.truncated,
            }),
          ),
        );
      } catch (error) {
        activeAnalysis = false;
        throw error;
      }
      const controller = new AbortController();
      organizerRuns.set(started.id, controller);
      void runOrganizerAgent(
        {
          library,
          catalog,
          runtime,
          publish,
          log,
          failureCode: (error) => runFailure(error).code,
        },
        {
          plan: started,
          images: queried.images,
          vocabulary: queried,
          agent,
          signal: AbortSignal.any([controller.signal, shutdown.signal]),
        },
      )
        .catch((error: unknown) => {
          log('warn', `organizer run crashed (${error instanceof Error ? error.name : 'error'})`);
        })
        .finally(() => {
          organizerRuns.delete(started.id);
          activeAnalysis = false;
        });
      const revision = await library.run((opened) => opened.revision());
      publish({ type: 'prompt_wizard.library_changed', payload: { revision } });
      return context.json({ schemaVersion: 1, revision, plan: started });
    } catch (error) {
      return handleOrganizerError(context, error);
    }
  });

  /** What a run would cover, for the confirm step: images, batches, and whether the scope is cut. */
  routes.post('/organizer/scope', async (context) => {
    const body = await readOrganizerBody(context);
    if (body instanceof Response) return body;
    try {
      const queried = queryOrganizerScope(options.catalog, organizerScope(body));
      return context.json({
        schemaVersion: 1,
        images: queried.images.length,
        batches: organizerBatches(queried.images).length,
        truncated: queried.truncated,
      });
    } catch (error) {
      return handleOrganizerError(context, error);
    }
  });

  routes.post('/organizer/plans/:id/cancel', async (context) => {
    const controller = organizerRuns.get(context.req.param('id'));
    if (!controller) return fail(context, 404, 'library_not_found');
    controller.abort();
    return context.json({ schemaVersion: 1, cancelled: true });
  });

  routes.post('/organizer/plans/:id/confirm', async (context) => {
    if (shutdown.signal.aborted) return fail(context, 503, 'shutting_down');
    const body = await readOrganizerBody(context);
    if (body instanceof Response) return body;
    try {
      const result = await library.run((opened) => {
        const id = context.req.param('id');
        let plan = confirmOrganizerPlan(opened, options.catalog, id, {
          groups: 'groups' in body ? body.groups : undefined,
        });
        if (body.apply === true) {
          plan = applyOrganizerPlan(opened, options.catalog, id, 'ui');
        }
        return { plan, revision: opened.revision() };
      });
      publish({ type: 'prompt_wizard.library_changed', payload: { revision: result.revision } });
      return context.json({ schemaVersion: 1, revision: result.revision, plan: result.plan });
    } catch (error) {
      return handleOrganizerError(context, error);
    }
  });

  routes.post('/organizer/plans/:id/apply', async (context) => {
    if (shutdown.signal.aborted) return fail(context, 503, 'shutting_down');
    try {
      const result = await library.run((opened) => {
        const plan = applyOrganizerPlan(opened, options.catalog, context.req.param('id'));
        return { plan, revision: opened.revision() };
      });
      publish({ type: 'prompt_wizard.library_changed', payload: { revision: result.revision } });
      return context.json({ schemaVersion: 1, revision: result.revision, plan: result.plan });
    } catch (error) {
      return handleOrganizerError(context, error);
    }
  });

  routes.post('/organizer/plans/:id/undo', async (context) => {
    if (shutdown.signal.aborted) return fail(context, 503, 'shutting_down');
    try {
      const result = await library.run((opened) => {
        const plan = undoOrganizerRun(opened, options.catalog, context.req.param('id'));
        return { plan, revision: opened.revision() };
      });
      publish({ type: 'prompt_wizard.library_changed', payload: { revision: result.revision } });
      return context.json({ schemaVersion: 1, revision: result.revision, plan: result.plan });
    } catch (error) {
      return handleOrganizerError(context, error);
    }
  });

  return {
    routes,
    async close() {
      shutdown.abort();
      await runtime.close();
    },
  };
}

type LocalModelsRouteCode = LocalModelsError['code'] | 'unavailable' | 'failed';

const LOCAL_MODELS_TEXT: Partial<Record<LocalModelsRouteCode, string>> = {
  unavailable: 'The local model manager is not available.',
  failed: 'The local model manager could not complete the request.',
};

/** `/local-models/*` errors: `{ code: 'local_models_<code>', error }`; the UI translates the code. */
function localModelsFail(context: Context, code: LocalModelsRouteCode, status = 400) {
  const known = code === 'unavailable' || code === 'failed' ? null : new LocalModelsError(code);
  return context.json(
    {
      schemaVersion: 1,
      code: `local_models_${code}`,
      error: known?.message ?? LOCAL_MODELS_TEXT[code] ?? code,
      retryable: code === 'job_running',
    },
    (code === 'unavailable' ? 503 : status) as 400 | 404 | 409 | 500 | 503,
  );
}
