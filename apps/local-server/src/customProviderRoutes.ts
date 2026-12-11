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
  code: 'invalid_custom_provider',
  issues: [{ field: 'workflow', message: 'The workflow file is larger than 1 MB.' }],
};

const workflowMissing = {
  error: 'Choose the workflow file.',
  code: 'invalid_custom_provider',
  issues: [{ field: 'workflow', message: 'Choose the workflow file.' }],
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
}: {
  secretStore: () => ProviderSecretStore;
  fetch?: typeof fetch;
}) {
  const routes = new Hono();

  routes.get('/', (c) =>
    c.json({ providers: listCustomProviderRecords().map((record) => present(record)) }),
  );

  /** Checks a descriptor or an imported file without saving it. */
  routes.post('/validate', async (c) => {
    const parsed = await readJsonBody(c);
    if (!parsed.ok)
      return c.json({ error: 'Send the provider as JSON.', code: 'invalid_json' }, 400);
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
      return c.json({ error: 'Send the provider as JSON.', code: 'invalid_json' }, 400);
    if (!isPlainObject(parsed.body))
      return c.json({ error: 'Invalid provider.', code: 'invalid_custom_provider' }, 400);
    const { descriptor: raw, workflow, tooLarge } = splitWorkflow(parsed.body);
    if (tooLarge) return c.json(workflowTooLarge, 400);
    if (raw.id === undefined) {
      const id = typeof raw.label === 'string' ? freeIdFor(raw.label) : null;
      if (!id)
        return c.json({ error: 'Choose another name.', code: 'custom_provider_exists' }, 409);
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
    if (!customProviderExists(id))
      return c.json(
        { error: 'Custom provider not found.', code: 'custom_provider_not_found' },
        404,
      );
    const parsed = await readJsonBody(c);
    if (!parsed.ok || !isPlainObject(parsed.body))
      return c.json({ error: 'Send the provider as JSON.', code: 'invalid_json' }, 400);
    const { descriptor: raw, workflow: sent, tooLarge } = splitWorkflow(parsed.body);
    if (tooLarge) return c.json(workflowTooLarge, 400);
    // Without a new workflow file, the saved one stays and the node map is checked against it.
    const workflow =
      sent !== undefined || raw.kind !== 'comfy-workflow'
        ? sent
        : (readCustomWorkflow(id) ?? undefined);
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
    if (!removeCustomProvider(id))
      return c.json(
        { error: 'Custom provider not found.', code: 'custom_provider_not_found' },
        404,
      );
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
    if (!record)
      return c.json(
        { error: 'Custom provider not found.', code: 'custom_provider_not_found' },
        404,
      );
    const fileName = `${record.descriptor.id.slice('custom.'.length)}.cozy-provider.json`;
    c.header('Content-Disposition', `attachment; filename="${fileName}"`);
    return c.json(
      record.descriptor.kind === 'comfy-workflow'
        ? { ...record.descriptor, workflow: readCustomWorkflow(record.descriptor.id) }
        : record.descriptor,
    );
  });

  /**
   * A check that spends nothing: `GET {baseUrl}/models`, or `/object_info` for each node of a
   * ComfyUI workflow. It never generates.
   */
  routes.post('/:id/test', async (c) => {
    c.header('Cache-Control', 'no-store');
    const record = getCustomProviderRecord(c.req.param('id'));
    if (!record)
      return c.json(
        { error: 'Custom provider not found.', code: 'custom_provider_not_found' },
        404,
      );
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
