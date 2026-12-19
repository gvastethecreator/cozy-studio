import { createRequire } from 'node:module';
import {
  checkComfyModelRequirements,
  describeMissingComfyModels,
  type ComfyModelCheckEntry,
} from '../../../../../packages/shared/src/comfyModels';
import {
  isComfyChoice,
  parseComfyInputRef,
  type ComfyWorkflowChoices,
  type ComfyWorkflowProviderDescriptor,
} from '../../../../../packages/shared/src/customProviders';
import { isRecord, type ExternalProviderFetch } from '../externalProviderResults';
import { comfyComboValues, comfyEndpoint } from './comfyRuntime';
import { serverText, type ServerText } from '../../../../../packages/shared/src/serverMessages';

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
  messageText?: ServerText;
  models: ComfyModelCheckEntry[];
  choices?: ComfyWorkflowChoices;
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

/** Options belong to one exact input on the saved provider's server. */
async function comboOptions(
  definitionFor: (name: string) => Promise<unknown>,
  workflow: unknown,
  ref: string,
) {
  const parsed = parseComfyInputRef(ref);
  const node = parsed && isRecord(workflow) ? workflow[parsed.nodeId] : null;
  const classType = isRecord(node) && typeof node.class_type === 'string' ? node.class_type : null;
  if (!parsed || !classType) return [];
  const body = await definitionFor(classType);
  const definition = isRecord(body) && isRecord(body[classType]) ? body[classType] : null;
  const inputs = definition && isRecord(definition.input) ? definition.input : {};
  const schema =
    (isRecord(inputs.required) ? inputs.required[parsed.input] : undefined) ??
    (isRecord(inputs.optional) ? inputs.optional[parsed.input] : undefined);
  return [...new Set(comfyComboValues(schema)?.filter(isComfyChoice) ?? [])];
}

/**
 * A choice loader's COMBO is authoritative. Other inputs use the models folder, or their own
 * COMBO when the server has no models route. A folder can serve loaders with disjoint formats.
 */
export async function checkComfyProvider(
  descriptor: Pick<
    ComfyWorkflowProviderDescriptor,
    'baseUrl' | 'modelFiles' | 'requires' | 'controls'
  >,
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

    const definitions = new Map<string, Promise<unknown>>();
    const definitionFor = (name: string) => {
      let pending = definitions.get(name);
      if (!pending) {
        pending = getJson(
          fetch,
          comfyEndpoint(base, `object_info/${encodeURIComponent(name)}`),
          signal,
        ).then(({ body }) => body);
        definitions.set(name, pending);
      }
      return pending;
    };
    const controls = descriptor.controls?.filter((entry) => entry.type === 'choice') ?? [];
    const choices = Object.fromEntries(
      await Promise.all(
        controls.map(
          async ({ key, ref }) => [key, await comboOptions(definitionFor, workflow, ref)] as const,
        ),
      ),
    );
    const listedByRef = new Map<string, string[]>();
    const folders = new Map<string, string[] | null>();
    for (const { ref, directory } of requirements) {
      const choice = controls.find((entry) => entry.ref === ref);
      if (choice) {
        listedByRef.set(ref, choices[choice.key]!);
        continue;
      }
      if (!folders.has(directory)) {
        const { status, body } = await getJson(
          fetch,
          comfyEndpoint(base, `models/${encodeURIComponent(directory)}`),
          signal,
        );
        folders.set(
          directory,
          status === 404 ? null : Array.isArray(body) ? body.filter(isComfyChoice) : [],
        );
      }
      listedByRef.set(
        ref,
        folders.get(directory) ?? (await comboOptions(definitionFor, workflow, ref)),
      );
    }
    const models = checkComfyModelRequirements(requirements, listedByRef);
    for (const model of models) {
      const choice = controls.find((entry) => entry.ref === model.ref);
      if (choice) model.choiceKey = choice.key;
    }

    // Fixed dependencies are not dropdown choices. Keep the full relative name.
    for (const path of descriptor.requires?.files ?? []) {
      const directory = path.slice(0, path.indexOf('/'));
      const name = path.slice(directory.length + 1);
      if (!folders.has(directory)) {
        const { body } = await getJson(
          fetch,
          comfyEndpoint(base, 'models/' + encodeURIComponent(directory)),
          signal,
        );
        folders.set(directory, Array.isArray(body) ? body.filter(isComfyChoice) : []);
      }
      const present = folders.get(directory)?.some((file) => file.replaceAll('\\', '/') === name);
      models.push({
        ref: path,
        directory,
        state: present ? 'present' : 'missing',
        listedName: present ? name : null,
        file: { name },
      });
    }
    const missingNodes: string[] = [];
    for (const name of descriptor.requires?.customNodes ?? []) {
      const body = await definitionFor(name);
      if (!(isRecord(body) && isRecord(body[name]))) missingNodes.push(name);
    }

    const result = { models, missingNodes, comfyVersion, ...(controls.length ? { choices } : {}) };
    if (missingNodes.length > 0)
      return {
        ...result,
        code: 'comfy_nodes_missing',
        message: `ComfyUI is missing the custom nodes ${missingNodes.join(', ')}. Install their node pack in ComfyUI.`,
        messageText: serverText('custom.comfyMissingNodes', { nodes: missingNodes.join(', ') }),
      };
    const min = descriptor.requires?.comfyMin;
    const current = comfyVersion ? semver.coerce(comfyVersion)?.version : null;
    if (min && current && semver.lt(current, min))
      return {
        ...result,
        code: 'comfy_too_old',
        message: `This workflow needs ComfyUI ${min} or newer; the server runs ${comfyVersion}.`,
        messageText: serverText('custom.comfyTooOld', {
          minimum: min,
          version: String(comfyVersion),
        }),
      };
    // A valid per-run choice can cover a missing default, never a missing node or outdated server.
    const missingModels = describeMissingComfyModels(models);
    if (missingModels)
      return {
        ...result,
        code: 'comfy_models_missing',
        message: missingModels,
        messageText: serverText('custom.comfyMissingModels', {
          files: models
            .filter((model) => model.state === 'missing')
            .map((model) => `${model.file.name} (${model.directory})`)
            .join(', '),
        }),
      };
    return {
      ...result,
      code: 'ready',
      message: 'ComfyUI has every model file and node.',
      messageText: serverText('custom.comfyReady'),
    };
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error;
    return {
      code: 'comfy_not_running',
      message: `ComfyUI does not answer at ${base}. Open ComfyUI, then try again.`,
      messageText: serverText('custom.comfyNotRunning', { url: base }),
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
