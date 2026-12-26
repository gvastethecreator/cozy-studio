import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { Effect, Exit, Result } from 'effect';
import { checkGlb, MODEL_MAX_BYTES } from '../../models/glbCheck';
import { stageModelResult } from '../../models/modelStore';
import { providerOperation, providerFetch } from '../providerEffect';
import { readFileSync } from 'node:fs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { type ProviderEffect, type ProviderSleep } from '../providerEffect';
import type { ComfyRemoteExecution } from '../../../../../packages/shared/src';
import { resolveLibraryPath } from '../../library';

import type {
  ExternalProviderExecutionContext,
  ExternalProviderExecutor,
} from '../externalProvider';
import type { ComfyWorkflowCompiledInput } from '../externalProviderInputs';
import {
  isRecord,
  storeHostedImageResult,
  readBodyBytes,
  type ExternalProviderFetch,
  type ExternalProviderFileDependencies,
} from '../externalProviderResults';
import { ProviderExecutionUncertainError, createAbortWorkerError } from '../../workerErrors';
import {
  comfyEndpoint,
  readComfyJson,
  requestComfyJson,
  resolveComfyRuntime,
  validateComfyWorkflow,
} from './comfyRuntime';

/** Comfy jobs record the template as their model. */
export const DEFAULT_COMFY_MODEL = 'workflow-template';

type ReadTemplateFile = (filePath: string) => string;

/**
 * The server and workflow one Comfy job runs: the built-in provider, or a custom provider of kind
 * `comfy-workflow` (ADR 0017). Submission, polling, cancellation and import are shared.
 */
export interface ComfyExecutionTarget {
  providerId: ComfyRemoteExecution['providerId'];
  /** File-name-safe provider name for stored results. */
  providerSlug: string;
  base: string;
  /** Hash of the server address: a checkpoint resumes only on the same server. */
  identity: string;
  /** Every request to this server goes through it, so a protected server gets its key. */
  fetch: ExternalProviderFetch;
  model: string;
  /** The node whose first image the job keeps; without it, the first image of any node. */
  outputNode?: string;
  modelOutputNode?: string;
  /** Builds the API workflow for a new submission. A resumed job never calls it. */
  prepareWorkflow: (signal?: AbortSignal) => ProviderEffect<unknown>;
  diagnostics?: Record<string, unknown>;
}

export type ResolveComfyTarget = (
  context: ExternalProviderExecutionContext,
) => ComfyExecutionTarget;

export interface CreateComfyExecutorOptions {
  fetch?: ExternalProviderFetch;
  /** Defaults to the built-in provider: env or Settings URL and the env template. */
  target?: ResolveComfyTarget;
  env?: Record<string, string | undefined>;
  readFile?: ReadTemplateFile;
  files?: ExternalProviderFileDependencies;
  sleep?: ProviderSleep;
  maxAttempts?: number;
  retryDelayMs?: number;
  pollIntervalMs?: number;
  now?: () => number;
}

interface ComfyImageRef {
  filename: string;
  subfolder?: string;
  type?: string;
}

function resolveWorkflowTemplatePath(env: Record<string, string | undefined>) {
  return env.COMFY_WORKFLOW_TEMPLATE_PATH?.trim() || null;
}

function replaceTemplateValue(value: unknown, replacements: Record<string, string>): unknown {
  if (typeof value === 'string') {
    return value.replace(/{{(prompt|negativePrompt)}}/g, (_, key: string) => replacements[key]!);
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceTemplateValue(item, replacements));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, replaceTemplateValue(item, replacements)]),
    );
  }
  return value;
}

function parseWorkflowTemplate({
  filePath,
  readFile,
  prompt,
  negativePrompt,
}: {
  filePath: string;
  readFile: ReadTemplateFile;
  prompt: string;
  negativePrompt: string | null;
}) {
  let hasPrompt = false;
  let hasNegative = false;
  const parsed: unknown = JSON.parse(readFile(filePath), (_, value: unknown) => {
    if (typeof value === 'string') {
      hasPrompt ||= value.includes('{{prompt}}');
      hasNegative ||= value.includes('{{negativePrompt}}');
    }
    return value;
  });
  if (!hasPrompt && (prompt || (negativePrompt && !hasNegative)))
    throw withServerText(
      new Error('Add {{prompt}} to a text input in the ComfyUI workflow template.'),
      serverText('job.comfyPrompt'),
    );
  return replaceTemplateValue(parsed, {
    prompt: negativePrompt && !hasNegative ? `${prompt}\n\nAvoid: ${negativePrompt}` : prompt,
    negativePrompt: negativePrompt ?? '',
  });
}

function getPromptId(responseJson: unknown) {
  if (!isRecord(responseJson) || typeof responseJson.prompt_id !== 'string') {
    return null;
  }
  return responseJson.prompt_id;
}

function findFirstComfyFile(
  historyJson: unknown,
  promptId: string,
  outputNode?: string,
  field: 'images' | '3d' = 'images',
): ComfyImageRef | null {
  if (!isRecord(historyJson)) return null;
  const promptHistory = isRecord(historyJson[promptId]) ? historyJson[promptId] : historyJson;
  const outputs = isRecord(promptHistory.outputs) ? promptHistory.outputs : null;
  if (!outputs) return null;

  const candidates = outputNode ? [outputs[outputNode]] : Object.values(outputs);
  for (const output of candidates) {
    if (!isRecord(output)) continue;
    const entries = output[field];
    if (!Array.isArray(entries)) continue;
    let image: Record<string, unknown> | undefined;
    for (const candidate of entries) {
      if (isRecord(candidate)) {
        image = candidate;
        break;
      }
    }
    if (!image || typeof image.filename !== 'string') continue;
    return {
      filename: image.filename,
      ...(typeof image.subfolder === 'string' && image.subfolder
        ? { subfolder: image.subfolder }
        : {}),
      ...(typeof image.type === 'string' && image.type ? { type: image.type } : {}),
    };
  }

  return null;
}

function createComfyViewUrl(baseUrl: string, image: ComfyImageRef) {
  const url = new URL(comfyEndpoint(baseUrl, 'view'));
  url.searchParams.set('filename', image.filename);
  if (image.subfolder) url.searchParams.set('subfolder', image.subfolder);
  if (image.type) url.searchParams.set('type', image.type);
  return url.toString();
}

/** The built-in provider: the env or Settings server and the `{{prompt}}` env template. */
function builtInComfyTarget({
  fetch,
  env,
  readFile,
}: {
  fetch: ExternalProviderFetch;
  env: Record<string, string | undefined>;
  readFile: ReadTemplateFile;
}): ResolveComfyTarget {
  return ({ job, compiledInput }) => {
    const comfyInput = compiledInput as ComfyWorkflowCompiledInput;
    let runtime: ReturnType<typeof resolveComfyRuntime>;
    try {
      runtime = resolveComfyRuntime(env);
    } catch (error) {
      if (job.remoteExecution)
        throw new ProviderExecutionUncertainError(
          'Restore the original Comfy runtime configuration to resume this job.',
        );
      throw error;
    }
    const templatePath = resolveWorkflowTemplatePath(env);
    if (!job.remoteExecution && !templatePath)
      throw new Error('Comfy executor missing COMFY_WORKFLOW_TEMPLATE_PATH.');
    return {
      providerId: 'comfy',
      providerSlug: 'comfy',
      base: runtime.base,
      identity: runtime.identity,
      fetch,
      model: comfyInput.payload.model ?? DEFAULT_COMFY_MODEL,
      prepareWorkflow: () =>
        providerOperation(
          Effect.sync(() =>
            parseWorkflowTemplate({
              filePath: templatePath!,
              readFile,
              prompt: comfyInput.payload.prompt,
              negativePrompt: comfyInput.payload.negativePrompt,
            }),
          ),
        ),
    };
  };
}

export function createComfyWorkflowExecutor({
  fetch: defaultFetch = globalThis.fetch as ExternalProviderFetch,
  target,
  env = process.env,
  readFile = (filePath: string) => readFileSync(filePath, 'utf8'),
  files = {
    resolveLibraryPath,
    mkdir: mkdirSync,
    writeFile: writeFileSync,
    now: () => Date.now(),
  },
  sleep = (durationMs) => Effect.sleep(durationMs),
  maxAttempts = 3,
  retryDelayMs = 250,
  pollIntervalMs = 1000,
  now = () => Date.now(),
}: CreateComfyExecutorOptions = {}): ExternalProviderExecutor {
  const resolveTarget = target ?? builtInComfyTarget({ fetch: defaultFetch, env, readFile });
  return (context) =>
    providerOperation(
      Effect.gen(function* () {
        const { job, compiledInput } = context;
        if (compiledInput.payloadKind !== 'comfy_workflow') {
          throw new Error(
            `Comfy executor received unsupported payload: ${compiledInput.payloadKind}.`,
          );
        }

        const comfyInput = compiledInput as ComfyWorkflowCompiledInput;
        const runtime = resolveTarget(context);
        if (compiledInput.providerId !== runtime.providerId) {
          throw new Error(`Comfy executor received provider "${compiledInput.providerId}".`);
        }
        const fetch = runtime.fetch;
        const apiBase = runtime.base;
        if (job.remoteExecution && job.remoteExecution.providerId !== runtime.providerId) {
          throw new ProviderExecutionUncertainError(
            'This job checkpoint belongs to another provider. Review it before continuing.',
          );
        }
        let checkpoint = (job.remoteExecution ?? null) as ComfyRemoteExecution | null;
        if (checkpoint && checkpoint.runtimeIdentity !== runtime.identity) {
          throw withServerText(
            new ProviderExecutionUncertainError(
              'This Comfy job belongs to a different runtime. Restore its original runtime configuration, then resume.',
            ),
            serverText('job.comfyRuntime'),
          );
        }
        if (!job.checkpointRemoteExecution)
          throw new Error('Comfy execution requires durable checkpoint storage.');
        const save = (value: ComfyRemoteExecution) => {
          try {
            job.checkpointRemoteExecution!(value);
          } catch (error) {
            if (checkpoint)
              throw withServerText(
                new ProviderExecutionUncertainError(
                  'Could not persist the Comfy result. Resume its existing remote ID to reconcile.',
                ),
                serverText('job.comfySave'),
              );
            throw error;
          }
          checkpoint = value;
        };
        if (!checkpoint) {
          const workflow = yield* runtime.prepareWorkflow(job.signal);
          Result.getOrThrowWith(
            yield* Effect.result(validateComfyWorkflow(workflow, apiBase, fetch, job.signal)),
            (error) => error,
          );
          if (job.signal?.aborted) throw createAbortWorkerError();
          save({
            providerId: runtime.providerId,
            runtimeIdentity: runtime.identity,
            promptId: randomUUID(),
            phase: 'submitting',
            startedAt: now(),
          });
          const submission = checkpoint! as ComfyRemoteExecution;
          let definitivelyRejected = false;
          try {
            // Never retry a POST whose acceptance is unknown. The local ID is durable
            // even when the acknowledgement is lost or Studio stops after submission.
            const response = Result.getOrThrowWith(
              yield* Effect.result(
                requestComfyJson(
                  fetch,
                  comfyEndpoint(apiBase, 'prompt'),
                  {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                      prompt: workflow,
                      client_id: job.id,
                      prompt_id: submission.promptId,
                    }),
                    signal: job.signal,
                  },
                  30_000,
                ),
              ),
              (error) => error,
            );
            if (!response.ok) {
              if (response.status === 400 || response.status === 422) {
                definitivelyRejected = true;
                save({ ...submission, phase: 'failed' });
                throw withServerText(
                  new Error(`Comfy rejected the workflow (HTTP ${response.status}).`),
                  serverText('job.comfyReject', { status: response.status }),
                );
              }
              throw withServerText(
                new ProviderExecutionUncertainError(
                  `Comfy submission has no confirmed result (HTTP ${response.status}). Resume to reconcile its ID.`,
                ),
                serverText('job.comfyUnconfirmed', { status: response.status }),
              );
            }
            const promptId = getPromptId(response.body);
            if (!promptId)
              throw withServerText(
                new ProviderExecutionUncertainError(
                  'Comfy did not confirm a prompt ID. Resume to reconcile the stored ID.',
                ),
                serverText('job.comfyId'),
              );
            save({ ...submission, promptId, phase: 'accepted' });
          } catch (error) {
            if (definitivelyRejected) throw error;
            throw withServerText(
              new ProviderExecutionUncertainError(
                'Comfy may have accepted the workflow. Resume its stored remote ID; do not submit it again.',
              ),
              serverText('job.comfyAccepted'),
            );
          }
        }

        const remote = checkpoint as ComfyRemoteExecution;
        const promptId = remote.promptId;
        const startedAt = remote.startedAt;
        const requestAttempts = 1;
        let historyJson: unknown;
        let image: ComfyImageRef | null = null;
        let lastRemoteStatus: string | null = null;
        const cancelRemote = providerOperation(
          Effect.gen(function* () {
            const response = yield* requestComfyJson(
              fetch,
              comfyEndpoint(apiBase, `jobs/${encodeURIComponent(promptId)}/cancel`),
              { method: 'POST' },
            );
            if (!response.ok || !isRecord(response.body) || response.body.cancelled !== true)
              throw new Error('Cancellation not confirmed');
            const confirmed = yield* providerOperation(
              Effect.gen(function* () {
                const status = yield* requestComfyJson(
                  fetch,
                  comfyEndpoint(apiBase, `jobs/${encodeURIComponent(promptId)}`),
                );
                if (status.status === 404 && lastRemoteStatus === 'pending') return true;
                if (!status.ok) throw new Error('Cancellation not confirmed');
                const state = status.body;
                if (isRecord(state) && state.status === 'cancelled') return true;
                if (isRecord(state) && ['completed', 'failed'].includes(String(state.status)))
                  throw new Error('Cancellation not confirmed');
                yield* sleep(pollIntervalMs);
                return false;
              }),
            ).pipe(Effect.repeat({ times: 4, while: (confirmed) => !confirmed }));
            if (!confirmed) throw new Error('Cancellation not confirmed');
            save({ ...remote, phase: 'cancelled' });
          }),
        ).pipe(
          Effect.mapError(() =>
            withServerText(
              new ProviderExecutionUncertainError(
                'Comfy cancellation was not confirmed. Resume and inspect this job; other remote work was not interrupted.',
              ),
              serverText('job.comfyCancel'),
            ),
          ),
        );
        return yield* Effect.uninterruptibleMask((restore) =>
          Effect.gen(function* () {
            const exit = yield* Effect.exit(
              restore(
                providerOperation(
                  Effect.gen(function* () {
                    try {
                      while (!image) {
                        if (job.signal?.aborted) throw createAbortWorkerError();
                        historyJson = yield* Effect.suspend(() => {
                          let failedReads = 0;
                          return readComfyJson(
                            fetch,
                            comfyEndpoint(apiBase, `jobs/${encodeURIComponent(promptId)}`),
                            job.signal,
                          ).pipe(
                            Effect.retry({
                              while: () => {
                                if (job.signal?.aborted || ++failedReads >= 5)
                                  return Effect.succeed(false);
                                return sleep(
                                  Math.min(pollIntervalMs * 2 ** failedReads, 10_000),
                                ).pipe(Effect.as(true));
                              },
                            }),
                            Effect.mapError((error) =>
                              job.signal?.aborted
                                ? error
                                : new ProviderExecutionUncertainError(
                                    'Comfy job status is unavailable. Restore the runtime and resume the stored remote ID.',
                                  ),
                            ),
                          );
                        });
                        if (!isRecord(historyJson) || typeof historyJson.status !== 'string') {
                          throw withServerText(
                            new ProviderExecutionUncertainError(
                              'Comfy returned an unrecognized job status. Inspect its runtime before resuming.',
                            ),
                            serverText('job.comfyStatus'),
                          );
                        }
                        lastRemoteStatus = historyJson.status;
                        if (historyJson.status === 'failed' || historyJson.status === 'cancelled') {
                          save({ ...remote, phase: historyJson.status });
                          if (historyJson.status === 'cancelled') throw createAbortWorkerError();
                          throw withServerText(
                            new Error(
                              'Comfy workflow failed. Inspect its node error in the provider runtime.',
                            ),
                            serverText('job.comfyFailed'),
                          );
                        }
                        if (historyJson.status === 'completed') {
                          save({ ...remote, phase: 'completed' });
                          if (runtime.modelOutputNode) {
                            historyJson = yield* readComfyJson(
                              fetch,
                              comfyEndpoint(apiBase, 'history/' + encodeURIComponent(promptId)),
                              job.signal,
                            );
                          }
                          image = findFirstComfyFile(historyJson, promptId, runtime.outputNode);
                          if (!image && runtime.outputNode)
                            throw new Error(
                              `ComfyUI finished, but output node ${runtime.outputNode} returned no image. Choose another output node in Settings.`,
                            );
                          if (!image)
                            throw withServerText(
                              new ProviderExecutionUncertainError(
                                'Comfy completed without a usable image. Inspect the provider output.',
                              ),
                              serverText('job.comfyImage'),
                            );
                        } else if (!['pending', 'in_progress'].includes(historyJson.status)) {
                          throw withServerText(
                            new ProviderExecutionUncertainError(
                              'Comfy returned an unknown execution state.',
                            ),
                            serverText('job.comfyState'),
                          );
                        }
                        if (!image) {
                          if (checkpoint?.phase === 'submitting')
                            save({ ...remote, phase: 'accepted' });
                          Result.getOrThrowWith(
                            yield* Effect.result(sleep(pollIntervalMs)),
                            (error) => error,
                          );
                        }
                      }
                    } catch (error) {
                      if (job.signal?.aborted) throw createAbortWorkerError();
                      throw error;
                    }

                    const model = runtime.modelOutputNode
                      ? findFirstComfyFile(historyJson, promptId, runtime.modelOutputNode, '3d')
                      : null;
                    if (
                      runtime.modelOutputNode &&
                      (!model ||
                        model.type !== 'output' ||
                        !/^[^/\\]+\.glb$/i.test(model.filename) ||
                        model.subfolder?.split(/[/\\]/).includes('..'))
                    )
                      throw new Error(
                        'model_missing: Choose a ComfyUI export node that saves a GLB in output.',
                      );
                    try {
                      const result = Result.getOrThrowWith(
                        yield* Effect.result(
                          storeHostedImageResult({
                            providerId: runtime.providerId,
                            providerSlug: runtime.providerSlug,
                            model: runtime.model,
                            endpointBase: apiBase,
                            job,
                            compiledInput,
                            responseJson: historyJson,
                            imageUrl: createComfyViewUrl(apiBase, image),
                            requestAttempts,
                            startedAt,
                            diagnostics: {
                              workflowPreset: comfyInput.payload.workflowPreset,
                              assetCount: comfyInput.payload.assets.length,
                              requestFieldNames: ['prompt', 'client_id'],
                              ...runtime.diagnostics,
                            },
                            fetch,
                            files,
                            fileTimestamp: startedAt,
                            maxAttempts,
                            retryDelayMs,
                            sleep,
                          }),
                        ),
                        (error) => error,
                      );
                      if (model) {
                        const response = yield* providerFetch(
                          fetch,
                          createComfyViewUrl(apiBase, model),
                          { signal: job.signal, redirect: 'error' },
                        );
                        if (!response.ok || !response.body) throw new Error('GLB download failed.');
                        const limit = new Error('GLB exceeds 256 MiB');
                        const bytes = yield* readBodyBytes(
                          response.body,
                          MODEL_MAX_BYTES,
                          () => limit,
                        ).pipe(
                          Effect.catch((error) =>
                            error.cause === limit ? Effect.succeed(null) : Effect.fail(error),
                          ),
                        );
                        if (!bytes) result.modelRejection = 'too_large';
                        else {
                          const checked = checkGlb(bytes);
                          if (checked.ok)
                            result.models = [
                              stageModelResult(files.resolveLibraryPath(), job.id, bytes),
                            ];
                          else result.modelRejection = checked.reason;
                        }
                      }
                      return result;
                    } catch {
                      throw withServerText(
                        new ProviderExecutionUncertainError(
                          'Comfy completed, but its output could not be imported. Resume to import the existing result.',
                        ),
                        serverText('job.comfyImport'),
                      );
                    }
                  }),
                ),
              ),
            );
            if (
              Exit.isFailure(exit) &&
              job.signal?.aborted &&
              job.signal.reason !== 'studio_shutdown' &&
              checkpoint?.phase !== 'cancelled' &&
              checkpoint?.phase !== 'completed'
            ) {
              yield* Effect.scoped(cancelRemote);
            }
            return yield* exit;
          }),
        );
      }),
    );
}
