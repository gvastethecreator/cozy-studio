import { Effect, Result } from 'effect';
import {
  checkComfyNodeMap,
  checkComfyWorkflow,
  type ComfyWorkflowProviderDescriptor,
  type CustomProviderDescriptor,
} from '../../../../../packages/shared/src/customProviders';
import type { ComfyModelCheckEntry } from '../../../../../packages/shared/src/comfyModels';
import { applyComfyModelNames, checkComfyProvider } from '../comfy/comfyModelCheck';
import { validateComfyWorkflow } from '../comfy/comfyRuntime';
import {
  isRecord,
  readResponseTextLimited,
  type ExternalProviderFetch,
} from '../externalProviderResults';
import {
  errorServerText,
  serverText,
  type ServerText,
} from '../../../../../packages/shared/src/serverMessages';

const TEST_TIMEOUT_MS = 10_000;

export interface CustomProviderConnectionTest {
  ok: boolean;
  message: string;
  messageText?: ServerText;
  code:
    | 'missing_key'
    | 'unauthorized'
    | 'no_model_list'
    | 'http_error'
    | 'connected'
    | 'timeout'
    | 'unreachable'
    | 'workflow_problem'
    | 'comfy_models_missing'
    | 'comfy_nodes_missing'
    | 'comfy_too_old'
    | 'comfy_not_running';
  status?: number;
  models?: string[];
  /** A ComfyUI provider with model files: each file, present or missing. */
  modelFiles?: ComfyModelCheckEntry[];
}

/** The fixed workflow file problems; a node map problem keeps the server text. */
function workflowProblemText(problem: string) {
  if (problem.startsWith('The workflow file is missing.'))
    return serverText('custom.workflowMissing');
  if (problem.startsWith('Choose a workflow file exported from ComfyUI'))
    return serverText('custom.workflowNotExport');
  if (problem.startsWith('This is a ComfyUI editor file.'))
    return serverText('custom.workflowEditorFile');
  if (problem.startsWith('Every node needs class_type and inputs.'))
    return serverText('custom.workflowNodes');
  return undefined;
}

/**
 * A check that spends nothing: `GET {baseUrl}/models` with the provider's key (ADR 0017). It
 * never generates.
 */
export async function testCustomProviderConnection(
  descriptor: CustomProviderDescriptor,
  apiKey: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<CustomProviderConnectionTest> {
  if (descriptor.auth.type !== 'none' && !apiKey)
    return {
      ok: false,
      message: 'Add the API key first.',
      messageText: serverText('custom.missingKey'),
      code: 'missing_key',
    };
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey && descriptor.auth.type === 'bearer') headers.Authorization = `Bearer ${apiKey}`;
  if (apiKey && descriptor.auth.type === 'header') headers[descriptor.auth.headerName] = apiKey;
  try {
    const response = await fetchFn(`${descriptor.baseUrl}/models`, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403)
      return {
        ok: false,
        status: response.status,
        message: 'The server refused the key.',
        messageText: serverText('custom.unauthorized'),
        code: 'unauthorized',
      };
    if (!response.ok)
      return response.status === 404
        ? {
            ok: true,
            status: 404,
            message: 'The server answers but has no model list. Generation may still work.',
            messageText: serverText('custom.noModelList'),
            code: 'no_model_list',
          }
        : {
            ok: false,
            status: response.status,
            message: `The server answered ${response.status}.`,
            messageText: serverText('custom.httpError', { status: String(response.status) }),
            code: 'http_error',
          };
    const text = await Effect.runPromise(
      Effect.scoped(readResponseTextLimited(response, 256 * 1024)),
    );
    let models: string[] = [];
    try {
      const json: unknown = JSON.parse(text);
      const data = isRecord(json) && Array.isArray(json.data) ? json.data : [];
      models = data
        .map((entry) => (isRecord(entry) && typeof entry.id === 'string' ? entry.id : null))
        .filter((entry): entry is string => Boolean(entry))
        .slice(0, 50);
    } catch {
      // A server without a JSON model list still answered.
    }
    const missing = models.length
      ? descriptor.models.filter((model) => !models.includes(model))
      : [];
    return {
      ok: true,
      status: response.status,
      models,
      message:
        missing.length > 0
          ? `Connected. The server does not list ${missing.join(', ')}.`
          : 'Connected.',
      messageText:
        missing.length > 0
          ? serverText('custom.connectedMissingModel', { models: missing.join(', ') })
          : serverText('custom.connected'),
      code: 'connected',
    };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return {
      ok: false,
      message: timedOut
        ? 'The server did not answer in 10 seconds.'
        : 'Studio could not reach the server.',
      messageText: serverText(timedOut ? 'custom.timeout' : 'custom.unreachable'),
      code: timedOut ? 'timeout' : 'unreachable',
    };
  }
}

/**
 * A check that spends nothing for a `comfy-workflow` provider: it asks the server's
 * `/object_info` about each node of the saved workflow, as a job does before it submits. It
 * rejects partner nodes and never queues a prompt.
 */
export async function testCustomComfyWorkflow(
  descriptor: ComfyWorkflowProviderDescriptor,
  workflow: unknown,
  apiKey: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<CustomProviderConnectionTest> {
  if (descriptor.auth.type !== 'none' && !apiKey)
    return {
      ok: false,
      message: 'Add the API key first.',
      messageText: serverText('custom.missingKey'),
      code: 'missing_key',
    };
  const problem =
    workflow === null
      ? 'The workflow file is missing. Edit the provider and choose it again.'
      : (checkComfyWorkflow(workflow) ??
        checkComfyNodeMap(workflow, descriptor.nodeMap)[0]?.message);
  if (problem)
    return {
      ok: false,
      message: problem,
      messageText: workflowProblemText(problem),
      code: 'workflow_problem',
    };
  const signal = AbortSignal.timeout(TEST_TIMEOUT_MS);
  const serverFetch: ExternalProviderFetch = (input, init) => {
    const headers = new Headers(init?.headers);
    if (apiKey) headers.set('Authorization', `Bearer ${apiKey}`);
    return fetchFn(input, { ...init, headers, redirect: 'error' });
  };
  // Model files first: the saved workflow names each file without the server's subfolder.
  let checked = workflow;
  let modelFiles: ComfyModelCheckEntry[] | undefined;
  if (descriptor.modelFiles?.length || descriptor.requires) {
    const check = await checkComfyProvider(descriptor, workflow, serverFetch, signal);
    if (check.code !== 'ready')
      return {
        ok: false,
        message: check.message,
        messageText: check.messageText,
        code: check.code,
        ...(check.models.length ? { modelFiles: check.models } : {}),
      };
    modelFiles = check.models;
    checked = applyComfyModelNames(
      structuredClone(workflow) as Record<string, unknown>,
      check.models,
    );
  }
  const result = await Effect.runPromise(
    Effect.scoped(
      Effect.result(validateComfyWorkflow(checked, descriptor.baseUrl, serverFetch, signal)),
    ),
  );
  try {
    Result.getOrThrowWith(result, (error) => error);
    const nodes = isRecord(workflow) ? Object.keys(workflow).length : 0;
    return {
      ok: true,
      message: modelFiles
        ? `Connected. ComfyUI has every node (${nodes}) and model file (${modelFiles.length}) of the workflow.`
        : `Connected. ComfyUI has every node of the workflow (${nodes} nodes).`,
      messageText: modelFiles
        ? serverText('custom.comfyConnectedModels', {
            nodes: String(nodes),
            files: String(modelFiles.length),
          })
        : serverText('custom.comfyConnected', { nodes: String(nodes) }),
      code: 'connected',
      ...(modelFiles ? { modelFiles } : {}),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = /HTTP (\d{3})/.exec(message)?.[1];
    if (status === '401' || status === '403')
      return {
        ok: false,
        status: Number(status),
        message: 'The server refused the key.',
        messageText: serverText('custom.unauthorized'),
        code: 'unauthorized',
      };
    if (signal.aborted)
      return {
        ok: false,
        message: 'The server did not answer in 10 seconds.',
        messageText: serverText('custom.timeout'),
        code: 'timeout',
      };
    if (/^Comfy (node|partner node|input|requires|API)/.test(message))
      return { ok: false, message, messageText: errorServerText(error), code: 'workflow_problem' };
    if (status)
      return {
        ok: false,
        status: Number(status),
        message: `The server answered ${status}.`,
        messageText: serverText('custom.httpError', { status }),
        code: 'http_error',
      };
    return {
      ok: false,
      message: 'Studio could not reach the server.',
      messageText: serverText('custom.unreachable'),
      code: 'unreachable',
    };
  }
}
