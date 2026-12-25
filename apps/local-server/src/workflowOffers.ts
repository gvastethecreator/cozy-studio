import {
  withServerText,
  serverText,
  errorServerText,
} from '../../../packages/shared/src/serverMessages';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rename, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type {
  ExtensionReleaseEntry,
  WorkflowOffer,
  WorkflowOffersResponse,
  WorkflowUpgradeReview,
} from '../../../packages/shared/src/extensions';
import {
  extensionPublisher,
  isBareWorkflowRecipeId,
} from '../../../packages/shared/src/extensionApi/manifest';
import {
  ExtensionInstallError,
  installCodeExtensionArchive,
  localWorkflowEntry,
} from './extensionInstaller';
import {
  isOfficialCodeSource,
  OFFICIAL_CODE_EXTENSIONS,
  type ExtensionSourceClient,
  type RemoteExtensionSource,
} from './extensionSources';
import type { ExtensionStore } from './extensionStore';
import type { CodeExtensionInstallHooks } from './localExtensionInstall';
import { REMOVED_WORKFLOWS_KEY } from './removedWorkflows';
import type { StudioSettingsStorage } from './studioSettingsStore';

const PENDING = '.default-workflows-pending';
const OFFERED = '.default-workflows-offered';
const MAX_ZIP = 256 * 1024 * 1024;
const MAX_STARTER_BYTES = 32 * 1024 * 1024;

/** Called only before a new Library database is created, including a separate studio-init. */
export function markNewWorkflowInstallation(installDir: string) {
  if (existsSync(path.join(installDir, OFFERED))) return;
  try {
    mkdirSync(installDir, { recursive: true });
    writeFileSync(path.join(installDir, PENDING), new Date().toISOString(), { flag: 'wx' });
  } catch {
    // A concurrent start may already have marked it. An unwritable folder must not prevent
    // Studio from opening. In that case the user can still add workflows later.
  }
}

interface WorkflowInstallContext {
  client: ExtensionSourceClient;
  sources: RemoteExtensionSource[];
  installDir: string;
  store: ExtensionStore;
  code: CodeExtensionInstallHooks;
  settingsStorage: StudioSettingsStorage;
  start: boolean;
}

/** First run stages only official workflow releases. No route here can enable code. */
export function createWorkflowOfferRoutes({
  client,
  sources,
  installDir,
  store,
  code,
  settingsStorage,
  start,
}: WorkflowInstallContext) {
  const app = new Hono();
  const source = sources.find((candidate) => isOfficialCodeSource(client, candidate));
  const pending = path.join(installDir, PENDING);
  const offered = path.join(installDir, OFFERED);
  let state: WorkflowOffersResponse['state'] = 'idle';

  function pendingRecipeIds(): string[] {
    const raw = settingsStorage.getSetting(REMOVED_WORKFLOWS_KEY);
    if (!raw) return [];
    try {
      const record = JSON.parse(raw);
      if (record?.reviewed === false && Array.isArray(record.pendingRecipeIds))
        return record.pendingRecipeIds.filter((id: unknown) => typeof id === 'string');
    } catch {
      // A damaged decision must never recreate an offer from the current index.
    }
    return [];
  }

  async function releases() {
    if (!source) return [];
    const index = await client.fetchIndex(source);
    return index.extensions.flatMap((entry) => {
      if (
        entry.kind !== 'code' ||
        !entry.workflowOffer ||
        extensionPublisher(entry.id) !== OFFICIAL_CODE_EXTENSIONS.publisher
      )
        return [];
      const offer: WorkflowOffer = {
        id: entry.id,
        default: entry.default === true,
        title: entry.title,
        ...(entry.labels && { labels: entry.labels }),
        version: entry.version,
        sha256: entry.sha256,
        publisher: OFFICIAL_CODE_EXTENSIONS.publisher,
        source: source.repo,
        recipeIds: entry.workflowOffer.recipeIds,
        permissions: entry.workflowOffer.permissions,
      };
      return [{ entry, offer }];
    });
  }

  async function installedIds() {
    const listing = await store.list({ refresh: true });
    return new Set(
      [...listing.extensions, ...listing.codeExtensions].map(({ manifest }) => manifest.id),
    );
  }

  async function install(
    entry: ExtensionReleaseEntry,
    archive: Uint8Array,
    origin: RemoteExtensionSource | null,
    target = installDir,
  ) {
    if (target === installDir && (await installedIds()).has(entry.id))
      throw withServerText(
        new ExtensionInstallError('Already installed'),
        serverText('extension.installed'),
      );
    const manifest = await installCodeExtensionArchive({
      archive,
      entry,
      installDir: target,
      replaceExisting: false,
      isCompatible: (manifest) => {
        const workflows = manifest.code.contributes?.workflows;
        if (!workflows?.length)
          return { reason: 'has no workflow', reasonText: serverText('extension.noWorkflow') };
        if (!origin && workflows.some(({ recipeId }) => isBareWorkflowRecipeId(recipeId)))
          return {
            reason: 'uses a reserved workflow id and requires a verified official source',
            reasonText: serverText('extension.reservedSource'),
          };
        return code.isCompatible(manifest);
      },
    });
    if (target === installDir) await recordInstall(entry, origin);
    return manifest;
  }

  async function recordInstall(entry: ExtensionReleaseEntry, origin: RemoteExtensionSource | null) {
    await store.list({ refresh: true });
    await code.afterInstall(
      entry.id,
      {
        source: origin?.repo ?? 'local',
        archiveSha256: entry.sha256,
        verifiedWorkflowOffer: origin !== null,
      },
      true,
    );
  }

  async function download(entry: ExtensionReleaseEntry, from: RemoteExtensionSource) {
    if (entry.bytes > MAX_ZIP)
      throw withServerText(
        new ExtensionInstallError('Workflow exceeds the archive size limit'),
        serverText('extension.workflowLimit'),
      );
    const bytes = await client.downloadAsset(from, entry.tag, entry.archive, entry.bytes);
    if (
      entry.bytes !== bytes.length ||
      entry.sha256 !== createHash('sha256').update(bytes).digest('hex')
    )
      throw withServerText(
        new ExtensionInstallError('The workflow archive does not match the index'),
        serverText('extension.workflowMismatch'),
      );
    return bytes;
  }

  async function firstRun(from: RemoteExtensionSource) {
    state = 'installing';
    const installed = await installedIds();
    const starters = (await releases()).filter(({ offer }) => offer.default);
    if (!starters.length) throw new ExtensionInstallError('No starter workflows available');
    const entries = starters.filter(({ entry }) => !installed.has(entry.id));
    if (
      entries.length > 32 ||
      entries.reduce((sum, { entry }) => sum + entry.bytes, 0) > MAX_STARTER_BYTES
    )
      throw new ExtensionInstallError('The starter workflow set exceeds the first-run limit');
    // The store ignores staging folders. Verify the entire batch with the regular installer
    // before spending the ticket or exposing any copy, including when a later entry fails.
    const stage = await mkdtemp(path.join(installDir, 'workflows.stage-'));
    try {
      for (const { entry } of entries)
        await install(entry, await download(entry, from), from, stage);
      if (!(await claimFirstRun())) {
        state = 'idle';
        return;
      }
      for (const { entry } of entries) {
        const destination = path.join(installDir, entry.id);
        if (existsSync(destination) || (await installedIds()).has(entry.id)) continue;
        await rename(path.join(stage, entry.id), destination);
        await recordInstall(entry, from);
      }
      state = 'ready';
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  }

  async function claimFirstRun() {
    // Exclusive creation elects one installer even on concurrent Windows starts.
    try {
      await writeFile(offered, new Date().toISOString(), { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      return false;
    }
    // The offered marker takes precedence even if a locked ticket cannot be removed.
    await unlink(pending).catch(() => undefined);
    return true;
  }

  if (start && source && existsSync(pending) && !existsSync(offered)) {
    void firstRun(source).catch((error) => {
      state = error instanceof ExtensionInstallError ? 'failed' : 'offline';
    });
  }

  app.get('/', async (c) => {
    const respond = (status: WorkflowOffersResponse['state'], available: WorkflowOffer[] = []) =>
      c.json<WorkflowOffersResponse>({
        state: status,
        available,
        pendingRecipeIds: pendingRecipeIds(),
      });
    if (c.req.query('available') !== '1') return respond(state);
    try {
      const installed = await installedIds();
      const available = (await releases())
        .filter(({ entry }) => !entry.unlisted || installed.has(entry.id))
        .map(({ offer }) => offer);
      return respond(source ? 'ready' : 'offline', available);
    } catch {
      return respond('offline');
    }
  });

  // Only record the user's decision. Installing a ZIP alone never completes a review.
  app.post('/review', async (c) => {
    const body = await c.req.json<WorkflowUpgradeReview>().catch(() => null);
    if (
      body?.action !== 'dismiss' &&
      (body?.action !== 'complete' ||
        !Array.isArray(body.recipeIds) ||
        !body.recipeIds.length ||
        !body.recipeIds.every((id) => typeof id === 'string' && id.length))
    )
      return c.json({ error: 'A workflow upgrade decision is required' }, 400);
    const current = pendingRecipeIds();
    const remaining =
      body.action === 'dismiss' ? [] : current.filter((id) => !body.recipeIds.includes(id));
    if (remaining.length !== current.length)
      settingsStorage.setSetting(
        REMOVED_WORKFLOWS_KEY,
        JSON.stringify({ pendingRecipeIds: remaining, reviewed: remaining.length === 0 }),
        new Date().toISOString(),
      );
    return c.body(null, 204);
  });

  app.post('/install', async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (
      !source ||
      typeof body?.id !== 'string' ||
      typeof body.version !== 'string' ||
      typeof body.sha256 !== 'string'
    )
      return c.json(
        {
          error: 'A reviewed official workflow is required',
          errorText: serverText('extension.review'),
        },
        400,
      );
    try {
      const release = (await releases()).find(
        ({ entry }) =>
          entry.id === body.id && entry.version === body.version && entry.sha256 === body.sha256,
      );
      if (!release)
        return c.json(
          {
            error: 'The offer changed. Review it again.',
            errorText: serverText('extension.changed'),
          },
          409,
        );
      const archive = await download(release.entry, source);
      await install(release.entry, archive, source);
      return c.body(null, 204);
    } catch (error) {
      return c.json(
        {
          error:
            error instanceof ExtensionInstallError ? error.message : 'Workflow download failed',
          errorText:
            error instanceof ExtensionInstallError
              ? errorServerText(error)
              : serverText('extension.workflowDownload'),
        },
        422,
      );
    }
  });

  app.post('/zip', bodyLimit({ maxSize: MAX_ZIP }), async (c) => {
    try {
      const archive = new Uint8Array(await c.req.arrayBuffer());
      const entry = await localWorkflowEntry(archive);
      const manifest = await install(entry, archive, null);
      return c.json({ id: manifest.id });
    } catch (error) {
      return c.json(
        {
          error: error instanceof ExtensionInstallError ? error.message : 'Invalid workflow ZIP',
          errorText:
            error instanceof ExtensionInstallError
              ? errorServerText(error)
              : serverText('extension.workflowZip'),
        },
        422,
      );
    }
  });
  return app;
}
