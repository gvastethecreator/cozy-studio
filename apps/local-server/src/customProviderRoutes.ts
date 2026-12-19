import { stripComfyWorkflowSecrets } from '../../../packages/shared/src/comfyWorkflowFile';
import { Hono, type Context } from 'hono';
import {
  COMFY_WORKFLOW_MAX_BYTES,
  customProviderIdFromLabel,
  customProviderManifest,
  validateCustomProviderDescriptor,
  type CustomProviderRecord,
} from '../../../packages/shared/src/customProviders';
import { PROVIDER_API_KEY_SLOT } from '../../../packages/shared/src/providerSecrets';
import {
  customProviderExists,
  getCustomProviderRecord,
  listCustomProviderRecords,
  removeCustomProvider,
  saveCustomProvider,
} from './providers/custom/customProviderStore';
import type { ProviderSecretStore } from './providers/secretStore';
import {
  testCustomComfyWorkflow,
  testCustomProviderConnection,
} from './providers/custom/customProviderConnectionTest';
import {
  readCustomWorkflow,
  removeCustomWorkflow,
  writeCustomWorkflow,
} from './providers/custom/customComfyWorkflow';
import { checkComfyProvider, type ComfyServerFetch } from './providers/comfy/comfyModelCheck';
import type { ExtensionHost } from './extensions/host/extensionHost';
import { serverText } from '../../../packages/shared/src/serverMessages';

/** The preset side of the extension host (API 1.4.0). */
export type ProviderPresetSource = Pick<
  ExtensionHost,
  'listProviderPresets' | 'readProviderPreset'
>;

/** Fields a preset-made provider keeps when the provider page saves without a new workflow file. */
const PRESET_FIELDS = ['modelFiles', 'requires', 'origin', 'modelOutputNode'] as const;

const MAX_UNIQUE_ID_TRIES = 50;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function present(record: CustomProviderRecord) {
  return { ...record, manifest: customProviderManifest(record) };
}

async function readJsonBody(c: Context): Promise<{ ok: true; body: unknown } | { ok: false }> {
  if (!(c.req.header('content-type')?.toLowerCase() ?? '').includes('application/json'))
    return { ok: false };
  try {
    return { ok: true, body: await c.req.json() };
  } catch {
    return { ok: false };
  }
}

/**
 * A `comfy-workflow` provider travels with its workflow (`workflow` next to the descriptor
 * fields), but Studio saves the two apart: the descriptor in SQLite, the workflow as a file.
 * Values that look like keys are blanked before Studio checks or keeps the workflow.
 */
function splitWorkflow(body: Record<string, unknown>) {
  const { workflow: sent, ...descriptor } = body;
  const workflow = sent === undefined ? undefined : stripComfyWorkflowSecrets(sent).workflow;
  const tooLarge =
    workflow !== undefined && JSON.stringify(workflow).length > COMFY_WORKFLOW_MAX_BYTES;
  return { descriptor, workflow, tooLarge };
}

const workflowTooLarge = {
  error: 'The workflow file is larger than 1 MB.',
  errorText: serverText('custom.workflowTooLarge'),
  code: 'invalid_custom_provider',
  issues: [{ field: 'workflow', message: 'The workflow file is larger than 1 MB.' }],
};

const workflowMissing = {
  error: 'Choose the workflow file.',
  errorText: serverText('custom.chooseWorkflow'),
  code: 'invalid_custom_provider',
  issues: [{ field: 'workflow', message: 'Choose the workflow file.' }],
};

const notFound = {
  error: 'Custom provider not found.',
  code: 'custom_provider_not_found',
  errorText: serverText('custom.notFound'),
};

/** A free `custom.<slug>` id from the label: `custom.name`, `custom.name-2`, and so on. */
function freeIdFor(label: string) {
  const base = customProviderIdFromLabel(label);
  for (let n = 1; n <= MAX_UNIQUE_ID_TRIES; n += 1) {
    const id = n === 1 ? base : `${base.slice(0, 37)}-${n}`;
    if (!customProviderExists(id)) return id;
  }
  return null;
}

/**
 * Settings routes for custom providers (ADR 0017, level 2). They are user-only: agents list
 * custom providers through `studio_providers` but cannot create, edit or remove them.
 */
export function createCustomProviderRoutes({
  secretStore,
  fetch: fetchFn = fetch,
  presets,
  readComfyServerUrl = async () => null,
}: {
  secretStore: () => ProviderSecretStore;
  fetch?: typeof fetch;
  /** Without it, Studio lists no presets. */
  presets?: ProviderPresetSource;
  /** The running ComfyUI Studio found, else the saved URL; a new preset provider points at it. */
  readComfyServerUrl?: () => Promise<string | null>;
}) {
  const routes = new Hono();

  /** Provider presets of enabled extensions (API 1.4.0), and the server a new one would use. */
  routes.get('/presets', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({
      presets: presets ? await presets.listProviderPresets() : [],
      serverUrl: await readComfyServerUrl(),
    });
  });

  /**
   * Add from preset: an ordinary `comfy-workflow` provider with the preset's graph copied into
   * `.studio/providers/<id>/`, its model files with their pins, and `origin`. It keeps working
   * when the extension goes away.
   */
  routes.post('/presets', async (c) => {
    const parsed = await readJsonBody(c);
    const body = parsed.ok && isPlainObject(parsed.body) ? parsed.body : null;
    if (!body || typeof body.extensionId !== 'string' || typeof body.presetId !== 'string')
      return c.json(
        {
          error: 'Send extensionId and presetId.',
          code: 'invalid_json',
          errorText: serverText('custom.presetIds'),
        },
        400,
      );
    const preset = presets
      ? await presets.readProviderPreset(body.extensionId, body.presetId)
      : null;
    if (!preset)
      return c.json(
        {
          error: 'This preset is not available. Turn its extension on, or update it.',
          errorText: serverText('custom.presetUnavailable'),
          code: 'provider_preset_unavailable',
        },
        404,
      );
    const label =
      typeof body.label === 'string' && body.label.trim()
        ? body.label.trim()
        : preset.descriptor.label;
    const baseUrl =
      typeof body.baseUrl === 'string' && body.baseUrl.trim()
        ? body.baseUrl.trim()
        : ((await readComfyServerUrl()) ?? preset.descriptor.baseUrl);
    const id = freeIdFor(label);
    if (!id)
      return c.json(
        {
          error: 'Choose another name.',
          code: 'custom_provider_exists',
          errorText: serverText('custom.chooseName'),
        },
        409,
      );
    const { workflow } = splitWorkflow({ workflow: preset.workflow });
    const result = validateCustomProviderDescriptor(
      {
        ...preset.descriptor,
        id,
        label,
        baseUrl,
        origin: {
          extensionId: preset.listing.extensionId,
          presetId: preset.listing.presetId,
          presetVersion: preset.listing.meta!.version,
        },
      },
      { workflow },
    );
    if (!result.ok)
      return c.json(
        {
          error: result.issues[0]?.message ?? 'Invalid provider.',
          code: 'invalid_custom_provider',
          issues: result.issues,
        },
        400,
      );
    writeCustomWorkflow(id, workflow);
    saveCustomProvider(result.descriptor);
    return c.json(
      { provider: present(getCustomProviderRecord(id)!), warnings: result.warnings },
      201,
    );
  });

  routes.get('/', (c) =>
    c.json({ providers: listCustomProviderRecords().map((record) => present(record)) }),
  );

  /** Checks a descriptor or an imported file without saving it. */
  routes.post('/validate', async (c) => {
    const parsed = await readJsonBody(c);
    if (!parsed.ok)
      return c.json(
        {
          error: 'Send the provider as JSON.',
          code: 'invalid_json',
          errorText: serverText('custom.sendJson'),
        },
        400,
      );
    if (!isPlainObject(parsed.body))
      return c.json({ ok: false, issues: [{ field: '', message: 'Invalid provider.' }] });
    const { descriptor: raw, workflow, tooLarge } = splitWorkflow(parsed.body);
    if (tooLarge) return c.json({ ok: false, issues: workflowTooLarge.issues });
    if (raw.id === undefined && typeof raw.label === 'string')
      raw.id = customProviderIdFromLabel(raw.label);
    const result = validateCustomProviderDescriptor(raw, { workflow });
    if (result.ok && result.descriptor.kind === 'comfy-workflow' && workflow === undefined)
      return c.json({ ok: false, issues: workflowMissing.issues });
    return c.json(
      result.ok
        ? {
            ok: true,
            descriptor: result.descriptor,
            warnings: result.warnings,
            exists: customProviderExists(result.descriptor.id),
          }
        : { ok: false, issues: result.issues },
    );
  });

  /** Adds a provider. A new one gets its id from the label; an import keeps the file's id. */
  routes.post('/', async (c) => {
    const parsed = await readJsonBody(c);
    if (!parsed.ok)
      return c.json(
        {
          error: 'Send the provider as JSON.',
          code: 'invalid_json',
          errorText: serverText('custom.sendJson'),
        },
        400,
      );
    if (!isPlainObject(parsed.body))
      return c.json(
        {
          error: 'Invalid provider.',
          code: 'invalid_custom_provider',
          errorText: serverText('custom.invalid'),
        },
        400,
      );
    const { descriptor: raw, workflow, tooLarge } = splitWorkflow(parsed.body);
    if (tooLarge) return c.json(workflowTooLarge, 400);
    if (raw.id === undefined) {
      const id = typeof raw.label === 'string' ? freeIdFor(raw.label) : null;
      if (!id)
        return c.json(
          {
            error: 'Choose another name.',
            code: 'custom_provider_exists',
            errorText: serverText('custom.chooseName'),
          },
          409,
        );
      raw.id = id;
    }
    const result = validateCustomProviderDescriptor(raw, { workflow });
    if (!result.ok)
      return c.json(
        {
          error: result.issues[0]?.message ?? 'Invalid provider.',
          code: 'invalid_custom_provider',
          issues: result.issues,
        },
        400,
      );
    const comfy = result.descriptor.kind === 'comfy-workflow';
    if (comfy && workflow === undefined) return c.json(workflowMissing, 400);
    if (customProviderExists(result.descriptor.id))
      return c.json(
        {
          error: 'A custom provider with this id already exists. Remove it or edit it instead.',
          errorText: serverText('custom.exists'),
          code: 'custom_provider_exists',
        },
        409,
      );
    if (comfy) writeCustomWorkflow(result.descriptor.id, workflow);
    saveCustomProvider(result.descriptor);
    return c.json(
      {
        provider: present(getCustomProviderRecord(result.descriptor.id)!),
        warnings: result.warnings,
      },
      201,
    );
  });

  routes.put('/:id', async (c) => {
    const id = c.req.param('id');
    if (!customProviderExists(id)) return c.json(notFound, 404);
    const parsed = await readJsonBody(c);
    if (!parsed.ok || !isPlainObject(parsed.body))
      return c.json(
        {
          error: 'Send the provider as JSON.',
          code: 'invalid_json',
          errorText: serverText('custom.sendJson'),
        },
        400,
      );
    const { descriptor: raw, workflow: sent, tooLarge } = splitWorkflow(parsed.body);
    if (tooLarge) return c.json(workflowTooLarge, 400);
    // Without a new workflow file, the saved one stays and the node map is checked against it.
    const workflow =
      sent !== undefined || raw.kind !== 'comfy-workflow'
        ? sent
        : (readCustomWorkflow(id) ?? undefined);
    // A preset-made provider keeps its model files, requirements and origin while its graph
    // stays; a new workflow file replaces the preset's graph, and they go with it.
    const saved = getCustomProviderRecord(id)?.descriptor;
    if (sent === undefined && saved?.kind === 'comfy-workflow' && raw.kind === 'comfy-workflow')
      for (const field of PRESET_FIELDS)
        if (raw[field] === undefined && saved[field] !== undefined) raw[field] = saved[field];
    // The id never changes: jobs and the Library store it.
    const result = validateCustomProviderDescriptor({ ...raw, id }, { workflow });
    if (!result.ok)
      return c.json(
        {
          error: result.issues[0]?.message ?? 'Invalid provider.',
          code: 'invalid_custom_provider',
          issues: result.issues,
        },
        400,
      );
    if (result.descriptor.kind === 'comfy-workflow') {
      if (workflow === undefined) return c.json(workflowMissing, 400);
      if (sent !== undefined) writeCustomWorkflow(id, sent);
    } else removeCustomWorkflow(id);
    saveCustomProvider(result.descriptor);
    if (result.descriptor.auth.type === 'none')
      await secretStore()
        .remove(id, PROVIDER_API_KEY_SLOT)
        .catch(() => undefined);
    return c.json({ provider: present(getCustomProviderRecord(id)!), warnings: result.warnings });
  });

  /** Removes the provider and its key. Old jobs and images keep its id and label. */
  routes.delete('/:id', async (c) => {
    const id = c.req.param('id');
    if (!removeCustomProvider(id)) return c.json(notFound, 404);
    removeCustomWorkflow(id);
    await secretStore()
      .remove(id, PROVIDER_API_KEY_SLOT)
      .catch(() => undefined);
    return c.json({ removed: id });
  });

  /**
   * The descriptor as a `.cozy-provider.json` file, with the workflow for `comfy-workflow`. It
   * never holds the key.
   */
  routes.get('/:id/export', (c) => {
    const record = getCustomProviderRecord(c.req.param('id'));
    if (!record) return c.json(notFound, 404);
    const fileName = `${record.descriptor.id.slice('custom.'.length)}.cozy-provider.json`;
    c.header('Content-Disposition', `attachment; filename="${fileName}"`);
    return c.json(
      record.descriptor.kind === 'comfy-workflow'
        ? { ...record.descriptor, workflow: readCustomWorkflow(record.descriptor.id) }
        : record.descriptor,
    );
  });

  /**
   * The model files, custom nodes and version a ComfyUI provider needs, against its server. It
   * spends nothing and never queues a prompt.
   */
  routes.get('/:id/models', async (c) => {
    c.header('Cache-Control', 'no-store');
    const record = getCustomProviderRecord(c.req.param('id'));
    if (!record || record.descriptor.kind !== 'comfy-workflow')
      return c.json(
        {
          error: 'ComfyUI provider not found.',
          code: 'custom_provider_not_found',
          errorText: serverText('custom.comfyNotFound'),
        },
        404,
      );
    const { descriptor } = record;
    const apiKey =
      descriptor.auth.type === 'none'
        ? null
        : (secretStore().read(descriptor.id, PROVIDER_API_KEY_SLOT)?.value ?? null);
    const serverFetch: ComfyServerFetch = (input, init) => {
      const headers = new Headers(init?.headers);
      if (apiKey) headers.set('Authorization', `Bearer ${apiKey}`);
      return fetchFn(input, { ...init, headers, redirect: 'error' });
    };
    return c.json(
      await checkComfyProvider(descriptor, readCustomWorkflow(descriptor.id), serverFetch),
    );
  });

  /**
   * A check that spends nothing: `GET {baseUrl}/models`, or `/object_info` for each node of a
   * ComfyUI workflow. It never generates.
   */
  routes.post('/:id/test', async (c) => {
    c.header('Cache-Control', 'no-store');
    const record = getCustomProviderRecord(c.req.param('id'));
    if (!record) return c.json(notFound, 404);
    const apiKey =
      record.descriptor.auth.type === 'none'
        ? null
        : (secretStore().read(record.descriptor.id, PROVIDER_API_KEY_SLOT)?.value ?? null);
    const { descriptor } = record;
    return c.json(
      descriptor.kind === 'comfy-workflow'
        ? await testCustomComfyWorkflow(
            descriptor,
            readCustomWorkflow(descriptor.id),
            apiKey,
            fetchFn,
          )
        : await testCustomProviderConnection(descriptor, apiKey, fetchFn),
    );
  });

  return routes;
}
