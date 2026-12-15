import { Effect } from 'effect';
import { providerOperation, providerFetch, providerBody, providerTimeout } from '../providerEffect';
import { createHash } from 'node:crypto';
import { isRecord, type ExternalProviderFetch } from '../externalProviderResults';
import { readSavedComfyServerUrl } from './comfyConnection';
import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';

/** The Comfy server: `COMFY_API_URL` or `COMFYUI_API_URL`, else the URL saved in Settings. */
export function resolveComfyRuntime(
  env: Record<string, string | undefined>,
  savedUrl: string | null = readSavedComfyServerUrl(),
) {
  const configured = env.COMFY_API_URL?.trim() || env.COMFYUI_API_URL?.trim() || savedUrl;
  if (!configured)
    throw new Error(
      'Comfy executor has no server URL: set one in Studio Settings or set COMFY_API_URL or COMFYUI_API_URL.',
    );
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error('Comfy runtime URL is invalid.');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Comfy runtime URL must use HTTP(S) without credentials, query, or fragment.');
  }
  const base = url.toString().replace(/\/$/, '');
  return { base, identity: createHash('sha256').update(base).digest('hex') };
}

export function comfyEndpoint(base: string, route: string) {
  return `${base}/api/${route}`;
}

export function readComfyJson(fetch: ExternalProviderFetch, url: string, signal?: AbortSignal) {
  return providerOperation(
    Effect.gen(function* () {
      const response = yield* requestComfyJson(fetch, url, { signal });
      if (!response.ok) throw new Error(`Comfy status request failed (HTTP ${response.status}).`);
      return response.body;
    }),
  );
}

export function requestComfyJson(
  fetch: ExternalProviderFetch,
  url: string,
  init?: RequestInit,
  timeoutMs = 10_000,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const response = yield* providerFetch(fetch, url, init);
      const body: unknown = response.ok ? yield* providerBody(() => response.json()) : null;
      return { ok: response.ok, status: response.status, body };
    }),
  ).pipe(providerTimeout(timeoutMs));
}

/** ComfyUI exposes legacy enums and newer COMBO inputs with an options list. */
export function comfyComboValues(schema: unknown): unknown[] | null {
  if (!Array.isArray(schema)) return null;
  if (Array.isArray(schema[0])) return schema[0];
  if (schema[0] === 'COMBO' && isRecord(schema[1]) && Array.isArray(schema[1].options))
    return schema[1].options;
  return null;
}

/** Query only nodes used by this workflow; partner nodes require separate spend consent. */
export function validateComfyWorkflow(
  workflow: unknown,
  base: string,
  fetch: ExternalProviderFetch,
  signal?: AbortSignal,
) {
  return providerOperation(
    Effect.gen(function* () {
      if (
        !isRecord(workflow) ||
        Array.isArray(workflow.nodes) ||
        Object.keys(workflow).length === 0
      ) {
        throw withServerText(
          new Error(
            'Comfy requires an API workflow. Convert the UI workflow with the local Comfy CLI first.',
          ),
          serverText('custom.comfyApiWorkflow'),
        );
      }
      const classes = new Set<string>();
      for (const node of Object.values(workflow)) {
        if (!isRecord(node) || typeof node.class_type !== 'string' || !isRecord(node.inputs)) {
          throw new Error('Comfy API workflow nodes must have class_type and inputs.');
        }
        classes.add(node.class_type);
      }
      for (const name of classes) {
        const info = yield* readComfyJson(
          fetch,
          comfyEndpoint(base, `object_info/${encodeURIComponent(name)}`),
          signal,
        );
        const definition = isRecord(info) && isRecord(info[name]) ? info[name] : null;
        if (!definition)
          throw withServerText(
            new Error(`Comfy node is not installed: ${name}.`),
            serverText('custom.comfyNodeMissing', { node: name }),
          );
        if (definition.api_node === true) {
          throw withServerText(
            new Error(`Comfy partner node ${name} requires a separately authorized paid workflow.`),
            serverText('custom.comfyPartnerNode', { node: name }),
          );
        }
        const inputs = isRecord(definition.input) ? definition.input : {};
        const required = isRecord(inputs.required) ? inputs.required : {};
        const optional = isRecord(inputs.optional) ? inputs.optional : {};
        for (const node of Object.values(workflow)) {
          if (!isRecord(node) || node.class_type !== name || !isRecord(node.inputs)) continue;
          for (const field of Object.keys(required)) {
            if (!(field in node.inputs))
              throw withServerText(
                new Error(`Comfy node ${name} is missing input ${field}.`),
                serverText('custom.comfyNodeInput', { node: name, input: field }),
              );
          }
          for (const [field, schema] of Object.entries({ ...required, ...optional })) {
            const value = node.inputs[field];
            // An uploaded image in ComfyUI's temp folder (`name [temp]`) is not in the input
            // folder's list; ComfyUI checks that the file exists when it takes the prompt.
            const tempUpload =
              Array.isArray(schema) &&
              isRecord(schema[1]) &&
              schema[1].image_upload === true &&
              typeof value === 'string' &&
              value.endsWith(' [temp]');
            // Linked inputs are validated by Comfy during prompt intake; scalar enums
            // include checkpoint/LoRA filenames from this exact runtime.
            if (
              value !== undefined &&
              !tempUpload &&
              !Array.isArray(value) &&
              comfyComboValues(schema)?.includes(value) === false
            ) {
              throw withServerText(
                new Error(`Comfy input ${name}.${field} is unavailable on this runtime.`),
                serverText('custom.comfyInputUnavailable', { node: name, input: field }),
              );
            }
          }
        }
      }
    }),
  );
}
