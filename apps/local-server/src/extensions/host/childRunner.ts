// The first code that runs in a code extension's child process (ADR 0016 → Isolation). Studio
// starts it with `bun childRunner.ts`, an IPC channel and a scrubbed environment. It loads the
// extension's server bundle, builds `ctx` over IPC, serves the extension's routes on an ephemeral
// loopback port behind a per-start bearer token, and exits when Studio goes away.
import { mkdirSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  ExtensionServerContext,
  ExtensionServerDefinition,
  ExtensionServerParts,
  WorkflowBuildInput,
} from '../../../../../packages/shared/src/extensionApi/api';
import type { CodeExtensionPermission } from '../../../../../packages/shared/src/extensionApi/manifest';
import {
  EXTENSION_CHILD_ENV,
  EXTENSION_PROVIDER_IMAGE_BYTES,
  type ChildToHostMessage,
  type ExtensionCtxMethod,
  type ExtensionError,
  type HostToChildMessage,
  type StudioEventForExtension,
} from '../../../../../packages/shared/src/extensionApi/protocol';

import { MODEL_MAX_BYTES } from '../../models/glbCheck';
import type { ExtensionProviderResult } from '../../../../../packages/shared/src/extensionApi/providers';

const env = (key: keyof typeof EXTENSION_CHILD_ENV) => process.env[EXTENSION_CHILD_ENV[key]] ?? '';
const id = env('id');
const token = env('token');
const permissions = env('permissions').split(',').filter(Boolean) as CodeExtensionPermission[];
const dataDir = env('dataDir');
const parentPid = process.ppid;

const send = (message: ChildToHostMessage) => {
  try {
    process.send?.(message);
  } catch {
    /* The parent is gone; the watchdog exits. */
  }
};

/** A failed `ctx` call. A Studio reason (`newer_change`) is its code, so a tool can rethrow it. */
class ExtensionCallError extends Error {
  readonly code: string;
  readonly status: number | undefined;
  constructor({ code, message, reason, status }: ExtensionError) {
    super(message);
    this.code = reason ?? code;
    this.status = status;
  }
}

let nextCallId = 0;
const pendingCtx = new Map<
  string,
  { resolve: (value: unknown) => void; reject: (error: Error) => void }
>();
const activeExport = new AsyncLocalStorage<string>();
const callHost = (method: ExtensionCtxMethod, ...args: unknown[]) =>
  new Promise<unknown>((resolve, reject) => {
    const callId = `c${++nextCallId}`;
    pendingCtx.set(callId, { resolve, reject });
    send({ type: 'ctx', callId, method, args, exportId: activeExport.getStore() });
  });

const subscriptions = new Map<string, Set<(event: StudioEventForExtension) => void>>();
const log = (level: 'info' | 'warn' | 'error') => (message: string) =>
  send({ type: 'log', level, message: String(message).slice(0, 2000) });

const toolAction = new AsyncLocalStorage<string>();
const providerAction = new AsyncLocalStorage<string>();
const executions = new Map<string, AbortController>();
function credentialCall(method: 'credentials.status' | 'credentials.fetch', ...args: unknown[]) {
  const callId = providerAction.getStore();
  if (!callId || !executions.has(callId))
    return Promise.reject(new Error('No active provider execution.'));
  return callHost(method, callId, ...args);
}
const ctx: ExtensionServerContext = {
  id,
  version: env('version'),
  apiVersion: env('apiVersion'),
  permissions,
  credentials: {
    status: (slot) => credentialCall('credentials.status', slot) as never,
    fetch: (slot, request) => credentialCall('credentials.fetch', slot, request) as never,
  },
  storage: {
    searchStore: () => callHost('storage.searchStore') as never,
    get dir() {
      if (!dataDir) throw new Error('This extension does not have the storage permission.');
      return dataDir;
    },
    file(name: string) {
      if (!dataDir) throw new Error('This extension does not have the storage permission.');
      const resolved = path.resolve(dataDir, name);
      const relative = path.relative(dataDir, resolved);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative))
        throw new Error(`${name} is outside the extension's data folder.`);
      return resolved;
    },
  },
  images: {
    process: (input) => callHost('images.process', input) as never,
  },
  analysis: {
    requestText: (input) => callHost('analysis.requestText', toolAction.getStore(), input) as never,
    list: () => callHost('analysis.list') as never,
    run: (id) => callHost('analysis.run', id) as never,
    cancel: async (id) => {
      await callHost('analysis.cancel', id);
    },
  },
  jobs: {
    list: (query) => callHost('jobs.list', query) as never,
    submit: () => callHost('jobs.submit', toolAction.getStore()) as never,
  },
  outputs: {
    capture: (input) => callHost('outputs.capture', toolAction.getStore(), input) as never,
  },
  settings: {
    get: () => callHost('settings.get') as never,
    set: async (value) => {
      await callHost('settings.set', value);
    },
  },
  catalog: {
    indexPage: (workspace, cursor) => callHost('catalog.indexPage', workspace, cursor) as never,
    rgb: (workspace, id, edge) => callHost('catalog.rgb', workspace, id, edge) as never,
    workspaces: () => callHost('catalog.workspaces') as never,
    page: (query) => callHost('catalog.page', query) as never,
    image: (imageId) => callHost('catalog.image', imageId) as never,
    source: (imageId) => callHost('catalog.source', imageId) as never,
    imageBytes: (imageId, options) =>
      callHost('catalog.imageBytes', imageId, ...(options ? [options] : [])) as never,
    tags: (workspaceId) => callHost('catalog.tags', workspaceId) as never,
    collections: (workspaceId) => callHost('catalog.collections', workspaceId) as never,
    contactSheet: (imageIds, layout) => callHost('catalog.contactSheet', imageIds, layout) as never,
    organize: (input) => callHost('catalog.organize', input) as never,
    undo: (operationId) => callHost('catalog.undo', operationId) as never,
    checkUndo: (operationIds) => callHost('catalog.checkUndo', operationIds) as never,
  },
  events: {
    emit: (name, payload) => void callHost('events.emit', name, payload).catch(() => undefined),
    subscribe(pattern, listener) {
      let listeners = subscriptions.get(pattern);
      if (!listeners) {
        listeners = new Set();
        subscriptions.set(pattern, listeners);
        send({ type: 'subscribe', pattern });
      }
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  },
  runtime: {
    file: (name) => callHost('runtime.file', name) as never,
    status: () => callHost('runtime.status') as never,
    start: (modelId, options) =>
      callHost('runtime.start', modelId ?? null, options?.cpuExperts ?? false) as never,
    stop: async () => {
      await callHost('runtime.stop');
    },
  },
  wildcards: {
    search: (query) => callHost('wildcards.search', query ?? {}) as never,
    get: (listId, page) => callHost('wildcards.get', listId, page ?? {}) as never,
    resolve: (prompt, options) => callHost('wildcards.resolve', prompt, options ?? {}) as never,
  },
  helpers: {
    match: (context) => callHost('helpers.match', context ?? {}) as never,
    get: (helperId, options) => callHost('helpers.get', helperId, options ?? {}) as never,
    context: (request) => callHost('helpers.context', request) as never,
  },
  comfy: {
    installs: () => callHost('comfy.installs') as never,
    start: (installId, options) => callHost('comfy.start', installId, options ?? {}) as never,
    openDesktop: (installId) => callHost('comfy.openDesktop', installId) as never,
    status: (handle) => callHost('comfy.status', handle) as never,
    stop: async (handle) => {
      await callHost('comfy.stop', handle);
    },
  },
  log: { info: log('info'), warn: log('warn'), error: log('error') },
};

let parts: ExtensionServerParts = {};
let stopping = false;

/** Stops the extension (and the helpers it started), then exits. Runs once. */
async function shutdown(code: number) {
  if (stopping) return;
  stopping = true;
  for (const controller of executions.values()) controller.abort();
  executions.clear();
  const deadline = setTimeout(() => process.exit(code), 3000);
  try {
    await parts.stop?.();
  } catch (error) {
    log('error')(`stop failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  clearTimeout(deadline);
  process.exit(code);
}

const TOOL_ERROR_STATUSES = new Set([400, 404, 408, 409, 413]);
function toolDetails(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  try {
    const json = JSON.stringify(value);
    if (json.length <= 16384 && json.startsWith('{')) return JSON.parse(json);
  } catch {
    /* Non-JSON details must not hide the original error. */
  }
}
const errorOf = (error: unknown): ExtensionError => {
  const { code, status, details } = (error ?? {}) as {
    code?: unknown;
    status?: unknown;
    details?: unknown;
  };
  return {
    code: 'tool_failed',
    message: error instanceof Error ? error.message.slice(0, 2000) : String(error).slice(0, 2000),
    // A tool's own error (`plan_stale`, 409) reaches the agent with its code and status.
    ...(typeof code === 'string' &&
    /^[a-z][a-z0-9_]{1,63}$/.test(code) &&
    typeof status === 'number' &&
    TOOL_ERROR_STATUSES.has(status)
      ? { reason: code, status: status as ExtensionError['status'], details: toolDetails(details) }
      : {}),
  };
};

process.on('message', (raw: unknown) => {
  const message = raw as HostToChildMessage;
  switch (message.type) {
    case 'provider.cancel': {
      const execution = executions.get(message.callId);
      executions.delete(message.callId);
      execution?.abort();
      return;
    }
    case 'provider.execute': {
      const { callId, providerId, input } = message;
      if (stopping || executions.has(callId)) return;
      const controller = new AbortController();
      executions.set(callId, controller);
      void providerAction.run(callId, async () => {
        let result: ExtensionProviderResult | null = null;
        try {
          const output = await parts.providers?.[providerId]?.execute(input, controller.signal);
          // Copy only bounded views. Never serialize a handler's extra fields or backing buffers.
          if (!output) return;
          const { image, model } =
            output instanceof Uint8Array ? { image: output, model: undefined } : output;
          if (!(image instanceof Uint8Array) || image.byteLength > EXTENSION_PROVIDER_IMAGE_BYTES)
            return;
          if (model === undefined) result = { image: new Uint8Array(image) };
          else {
            const { format, bytes } = model;
            if (
              input.task !== 'model_generate' ||
              format !== 'glb' ||
              !(bytes instanceof Uint8Array) ||
              bytes.byteLength > MODEL_MAX_BYTES
            )
              return;
            result = {
              image: new Uint8Array(image),
              model: { format, bytes: new Uint8Array(bytes) },
            };
          }
        } catch {
          // Vendor errors may contain credentials, prompts or URLs. Never forward them.
        } finally {
          if (executions.delete(callId)) send({ type: 'provider.result', callId, result });
        }
      });
      return;
    }
    case 'ctx-result': {
      const pending = pendingCtx.get(message.callId);
      if (!pending) return;
      pendingCtx.delete(message.callId);
      if (message.ok) pending.resolve(message.value);
      else pending.reject(new ExtensionCallError(message.error));
      return;
    }
    case 'run': {
      const runs = parts.workflows?.[message.recipeId]?.runs;
      const { call, callId } = message;
      Promise.resolve()
        .then(async () => {
          if (
            !runs ||
            typeof runs.validateDispatch !== 'function' ||
            typeof runs.onJobsAccepted !== 'function' ||
            typeof runs.onJobSettled !== 'function'
          )
            throw new Error('This workflow has no run participant.');
          switch (call.method) {
            case 'operate':
              if (!runs.operate) throw new Error('Update the workflow to use agent runs.');
              const { operate } = runs;
              return call.input.action === 'export'
                ? activeExport.run(callId, () => operate.call(runs, call.input))
                : operate.call(runs, call.input);
            case 'validateDispatch':
              return await runs.validateDispatch(call.input);
            case 'onJobsAccepted':
              await runs.onJobsAccepted(call.input);
              return null;
            case 'onJobSettled':
              return await runs.onJobSettled(call.input);
          }
        })
        .then(
          (value) => send({ type: 'tool-result', callId, ok: true, value }),
          (error: unknown) =>
            send({ type: 'tool-result', callId, ok: false, error: errorOf(error) }),
        );
      return;
    }
    case 'tool':
    case 'workflow':
    case 'launcher': {
      const workflow = message.type === 'workflow' ? parts.workflows?.[message.recipeId] : null;
      const launcher = message.type === 'launcher' ? parts.comfyLauncher : null;
      const handler =
        message.type === 'tool'
          ? parts.tools?.[message.name]
          : message.type === 'launcher'
            ? launcher && ((input: unknown) => launcher.start(input as { installId?: string }))
            : workflow && ((input: unknown) => workflow.buildSpec(input as WorkflowBuildInput));
      if (!handler) {
        send({
          type: 'tool-result',
          callId: message.callId,
          ok: false,
          error: {
            code: 'tool_failed',
            message: `${message.type === 'tool' ? message.name : message.type === 'launcher' ? 'comfyLauncher.start' : message.recipeId} has no handler.`,
          },
        });
        return;
      }
      const argument = message.type === 'tool' ? message.args : message.input;
      Promise.resolve()
        .then(() => {
          const invoke = () => (handler as (value: unknown) => unknown)(argument ?? {});
          return message.type === 'tool' && message.action
            ? toolAction.run(message.action, invoke)
            : invoke();
        })
        .then(
          (value) => send({ type: 'tool-result', callId: message.callId, ok: true, value }),
          (error: unknown) =>
            send({ type: 'tool-result', callId: message.callId, ok: false, error: errorOf(error) }),
        );
      return;
    }
    case 'event':
      for (const [pattern, listeners] of subscriptions) {
        if (!message.event.type.startsWith(pattern.slice(0, -1))) continue;
        for (const listener of listeners) listener(message.event);
      }
      return;
    case 'stop':
      void shutdown(0);
      return;
  }
});

// Watchdog, first layer on every OS: when Studio dies, the OS closes the IPC channel. Stop the
// helpers and exit, so nothing keeps VRAM or a port after a crash or a forced kill.
process.on('disconnect', () => void shutdown(0));
const parentAlive = () => {
  try {
    process.kill(parentPid, 0);
    return true;
  } catch {
    return false;
  }
};
setInterval(() => {
  if (process.connected === false || !parentAlive()) void shutdown(0);
}, 1000).unref?.();

try {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const entry = env('entry');
  const loaded = (await import(pathToFileURL(entry).href)) as { default?: unknown };
  if (typeof loaded.default !== 'function')
    throw new Error('The server entry must export default defineServer(...).');
  parts = (await (loaded.default as ExtensionServerDefinition)(ctx)) ?? {};
  await parts.start?.();
  const routes = permissions.includes('providers.contribute') ? undefined : parts.routes;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    // Streaming and large binary bodies pass through; Studio's proxy enforces the body limit.
    maxRequestBodySize: 1024 * 1024 * 1024,
    idleTimeout: 0,
    fetch(request) {
      if (request.headers.get('authorization') !== `Bearer ${token}`)
        return new Response('Forbidden', { status: 403 });
      if (!routes)
        return Response.json({ error: 'This extension has no routes.' }, { status: 404 });
      return routes.fetch(request);
    },
  });
  send({ type: 'ready', port: server.port ?? 0 });
} catch (error) {
  send({ type: 'fatal', message: errorOf(error).message });
  await shutdown(1);
}
