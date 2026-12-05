import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { PromptWizardEvent } from '../../shared/src/types';
import {
  visualTransportIsAutomatic,
  type AnalysisPhase,
  type AnalysisRouteErrorBody,
  type AnalysisRouteErrorCode,
} from '../domain/analysis/contracts';
import {
  analysisDeadlines,
  MAX_ANALYSIS_REPORT_CHARS,
  MAX_ANALYSIS_REQUEST_BYTES,
  PROVIDER_INSPECTION_MS,
} from '../domain/analysis/limits';
import { normalizeVisualAnalysisOutput } from '../domain/analysis/validation';
import { LibraryError, libraryHttpStatus } from './local/errors';
import type { LibraryHolder } from './local/libraryHolder';
import { runLibraryOperation } from './local/operations';
import { MAX_LIBRARY_HTTP_BYTES } from './local/validate';
import { parseStrictJson } from './strictJson';
import type { VisualAnalysisRuntime } from './visual/analysisRuntime';
import { VisualProviderError } from './visual/claudeCode';
import { VisualProcessError } from './visual/processRunner';
import { AnalysisRequestError, validateVisualRequest } from './visual/requestValidation';

export { PROMPT_WIZARD_API_ROOT } from '../domain/analysis/limits';

export interface PromptWizardRouteOptions {
  /** Cozy's event channel. */
  publishEvent?: (event: PromptWizardEvent) => void;
  /** Cozy's server log. Entries carry codes and times, never image or report content. */
  log?: (level: 'info' | 'warn', message: string) => void;
}

type ErrorStatus = 400 | 403 | 404 | 408 | 409 | 413 | 429 | 500 | 502 | 503;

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
  image_too_large: 'The image exceeds the allowed size.',
  scope_unsupported: 'This analysis scope is not available yet.',
  manual_transport: 'This client uses the manual exchange.',
  analysis_timeout: 'The analysis reached its deadline.',
  analysis_cancelled: 'The analysis was cancelled.',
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

/** Maps a failed run to its route code and status. */
function runFailure(error: unknown): { status: ErrorStatus; code: AnalysisRouteErrorCode } {
  if (error instanceof VisualProcessError) {
    switch (error.code) {
      case 'PROCESS_TIMEOUT':
        return { status: 408, code: 'analysis_timeout' };
      case 'PROCESS_CANCELLED':
        return { status: 408, code: 'analysis_cancelled' };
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
          // The library's own text stays until its errors get codes.
          return fail(
            context,
            libraryHttpStatus(error) as ErrorStatus,
            `library_${error.code}` as AnalysisRouteErrorCode,
            { message: error.message.slice(0, 500) },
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
        ? fail(context, 408, 'provider_inspection_timeout')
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
        let input: ReturnType<typeof validateVisualRequest>;
        try {
          input = validateVisualRequest(parseStrictJson(await context.req.text()));
        } catch (error) {
          if (error instanceof AnalysisRequestError) {
            log('warn', `analysis rejected (${error.code}: ${error.reason})`);
            return fail(context, 400, error.code, { reason: error.reason });
          }
          return fail(context, 400, 'invalid_json');
        }
        if (!visualTransportIsAutomatic(input.providerId)) {
          return fail(context, 400, 'manual_transport');
        }

        const deadlines = analysisDeadlines(input.providerId, input.timeoutMs);
        const deadline = AbortSignal.timeout(deadlines.routeMs);
        const signal = AbortSignal.any([context.req.raw.signal, shutdown.signal, deadline]);
        const startedAt = performance.now();
        const phaseStarts: Partial<Record<AnalysisPhase, number>> = {};
        const enterPhase = (phase: AnalysisPhase) => {
          if (phaseStarts[phase] !== undefined) return;
          const elapsedMs = Math.round(performance.now() - startedAt);
          phaseStarts[phase] = elapsedMs;
          if (input.sessionId) {
            publish({
              type: 'prompt_wizard.analysis_progress',
              payload: { sessionId: input.sessionId, phase, elapsedMs },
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
          const agent = [input.providerId, input.model, input.effort].filter(Boolean).join(' ');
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
          normalizeVisualAnalysisOutput(report, {
            providerId: input.providerId,
            ...input.options,
          });
          log('info', summary('finished'));
          return context.json({ schemaVersion: 1, providerId: input.providerId, report });
        } catch (error) {
          let failure = runFailure(error);
          if (deadline.aborted) failure = { status: 408, code: 'analysis_timeout' };
          else if (signal.aborted) failure = { status: 408, code: 'analysis_cancelled' };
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

  return {
    routes,
    async close() {
      shutdown.abort();
      await runtime.close();
    },
  };
}
