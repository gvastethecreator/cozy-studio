import { createRequire } from 'node:module';
import {
  checkComfyModelRequirements,
  describeMissingComfyModels,
  type ComfyModelCheckEntry,
} from '../../../../../packages/shared/src/comfyModels';
import {
  parseComfyInputRef,
  type ComfyWorkflowProviderDescriptor,
} from '../../../../../packages/shared/src/customProviders';
import { isRecord, type ExternalProviderFetch } from '../externalProviderResults';
import { comfyEndpoint } from './comfyRuntime';

const semver = createRequire(import.meta.url)('semver') as {
  lt: (a: string, b: string) => boolean;
  coerce: (version: string) => { version: string } | null;
};

const CHECK_TIMEOUT_MS = 10_000;

export type ComfyServerFetch = ExternalProviderFetch;

/** What a ComfyUI server has for one provider: its model files, custom nodes and version. */
export interface ComfyProviderCheck {
  code:
    | 'ready'
    | 'comfy_models_missing'
    | 'comfy_nodes_missing'
    | 'comfy_too_old'
    | 'comfy_not_running';
  message: string;
  models: ComfyModelCheckEntry[];
  missingNodes: string[];
  comfyVersion: string | null;
}

class Unreachable extends Error {}

async function getJson(fetch: ComfyServerFetch, url: string, signal?: AbortSignal) {
  let response: Awaited<ReturnType<ComfyServerFetch>>;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(CHECK_TIMEOUT_MS)])
        : AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Unreachable();
  }
  if (!response.ok) return { status: response.status, body: null as unknown };
  try {
    return { status: response.status, body: (await response.json()) as unknown };
  } catch {
    return { status: response.status, body: null as unknown };
  }
}

/** The file names a loader input offers, from `/object_info` (older servers without `/models`). */
async function comboOptions(
  fetch: ComfyServerFetch,
  baseUrl: string,
  workflow: unknown,
  ref: string,
  signal?: AbortSignal,
) {
  const parsed = parseComfyInputRef(ref);
  const node = parsed && isRecord(workflow) ? workflow[parsed.nodeId] : null;
  const classType = isRecord(node) && typeof node.class_type === 'string' ? node.class_type : null;
  if (!parsed || !classType) return [];
  const { body } = await getJson(
    fetch,
    comfyEndpoint(baseUrl, `object_info/${encodeURIComponent(classType)}`),
    signal,
  );
  const definition = isRecord(body) && isRecord(body[classType]) ? body[classType] : null;
  const inputs = definition && isRecord(definition.input) ? definition.input : {};
  const schema =
    (isRecord(inputs.required) ? inputs.required[parsed.input] : undefined) ??
    (isRecord(inputs.optional) ? inputs.optional[parsed.input] : undefined);
  return Array.isArray(schema) && Array.isArray(schema[0])
    ? (schema[0] as unknown[]).filter((value): value is string => typeof value === 'string')
    : [];
}

/**
 * Checks a `comfy-workflow` provider against its server, spending nothing: `GET /models/{folder}`
 * for each models folder (by file name, ignoring subfolders; `/object_info` lists when the server
 * has no `/models` route), `/object_info` for declared custom nodes, `/system_stats` for the
 * version. It never queues a prompt.
 */
export async function checkComfyProvider(
  descriptor: Pick<ComfyWorkflowProviderDescriptor, 'baseUrl' | 'modelFiles' | 'requires'>,
  workflow: unknown,
  fetch: ComfyServerFetch,
  signal?: AbortSignal,
): Promise<ComfyProviderCheck> {
  const requirements = descriptor.modelFiles ?? [];
  const base = descriptor.baseUrl;
  try {
    const stats = await getJson(fetch, comfyEndpoint(base, 'system_stats'), signal);
    const system = isRecord(stats.body) && isRecord(stats.body.system) ? stats.body.system : {};
    const comfyVersion = typeof system.comfyui_version === 'string' ? system.comfyui_version : null;

    const listed = new Map<string, string[]>();
    for (const directory of new Set(requirements.map((requirement) => requirement.directory))) {
      const { status, body } = await getJson(
        fetch,
        comfyEndpoint(base, `models/${encodeURIComponent(directory)}`),
        signal,
      );
      if (Array.isArray(body)) {
        listed.set(
          directory,
          body.filter((value): value is string => typeof value === 'string'),
        );
      } else if (status === 404) {
        const names = new Set<string>();
        for (const requirement of requirements.filter((entry) => entry.directory === directory))
          for (const name of await comboOptions(fetch, base, workflow, requirement.ref, signal))
            names.add(name);
        listed.set(directory, [...names]);
      }
    }
    const models = checkComfyModelRequirements(requirements, listed);

    const missingNodes: string[] = [];
    for (const name of descriptor.requires?.customNodes ?? []) {
      const { body } = await getJson(
        fetch,
        comfyEndpoint(base, `object_info/${encodeURIComponent(name)}`),
        signal,
      );
      if (!(isRecord(body) && isRecord(body[name]))) missingNodes.push(name);
    }

    const result = { models, missingNodes, comfyVersion };
    const missingModels = describeMissingComfyModels(models);
    if (missingModels) return { ...result, code: 'comfy_models_missing', message: missingModels };
    if (missingNodes.length > 0)
      return {
        ...result,
        code: 'comfy_nodes_missing',
        message: `ComfyUI is missing the custom nodes ${missingNodes.join(', ')}. Install their node pack in ComfyUI.`,
      };
    const min = descriptor.requires?.comfyMin;
    const current = comfyVersion ? semver.coerce(comfyVersion)?.version : null;
    if (min && current && semver.lt(current, min))
      return {
        ...result,
        code: 'comfy_too_old',
        message: `This workflow needs ComfyUI ${min} or newer; the server runs ${comfyVersion}.`,
      };
    return { ...result, code: 'ready', message: 'ComfyUI has every model file and node.' };
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error;
    return {
      code: 'comfy_not_running',
      message: `ComfyUI does not answer at ${base}. Open ComfyUI, then try again.`,
      models: [],
      missingNodes: [],
      comfyVersion: null,
    };
  }
}

/** Writes each present file's listed name, subfolder included, into its loader input. */
export function applyComfyModelNames(
  workflow: Record<string, unknown>,
  models: readonly ComfyModelCheckEntry[],
) {
  for (const entry of models) {
    const parsed = parseComfyInputRef(entry.ref);
    const node = parsed ? workflow[parsed.nodeId] : null;
    if (parsed && entry.listedName && isRecord(node) && isRecord(node.inputs))
      node.inputs[parsed.input] = entry.listedName;
  }
  return workflow;
}
