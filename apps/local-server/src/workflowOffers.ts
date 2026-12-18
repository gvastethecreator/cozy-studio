import {
  withServerText,
  serverText,
  errorServerText,
} from '../../../packages/shared/src/serverMessages';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type {
  ExtensionReleaseEntry,
  WorkflowOffer,
  WorkflowOffersResponse,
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
  start: boolean;
}

/** First run stages only official workflow releases. No route here can enable code. */
export function createWorkflowOfferRoutes({
  client,
  sources,
  installDir,
  store,
  code,
  start,
}: WorkflowInstallContext) {
  const app = new Hono();
  const source = sources.find((candidate) => isOfficialCodeSource(client, candidate));
  const pending = path.join(installDir, PENDING);
  const offered = path.join(installDir, OFFERED);
  let state: WorkflowOffersResponse['state'] = 'idle';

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
  ) {
    if ((await installedIds()).has(entry.id))
      throw withServerText(
        new ExtensionInstallError('Already installed'),
        serverText('extension.installed'),
      );
    const manifest = await installCodeExtensionArchive({
      archive,
      entry,
      installDir,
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
    return manifest;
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
    const entries = (await releases()).filter(
      ({ entry }) => entry.default === true && !installed.has(entry.id),
    );
    // A network failure leaves the first-run ticket intact. Only one start can claim it,
    // before any writes, so retries cannot bring a removed workflow back.
    if (
      entries.length > 32 ||
      entries.reduce((sum, { entry }) => sum + entry.bytes, 0) > MAX_STARTER_BYTES
    )
      throw new ExtensionInstallError('The starter workflow set exceeds the first-run limit');
    const archives = [];
    for (const { entry } of entries) {
      // One download at a time, bounded by the total above, without writing partial installations.
      archives.push({ entry, archive: await download(entry, from) });
    }
    // Two parallel renames of the same open file can both succeed on Windows. Exclusive
    // creation elects just one installer, even for an empty published set.
    try {
      await writeFile(offered, new Date().toISOString(), { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      state = 'idle';
      return;
    }
    // The offered marker takes precedence even if a locked ticket cannot be removed.
    await unlink(pending).catch(() => undefined);
    for (const { entry, archive } of archives) await install(entry, archive, from);
    state = 'ready';
  }

  if (start && source && existsSync(pending) && !existsSync(offered)) {
    void firstRun(source).catch((error) => {
      state = error instanceof ExtensionInstallError ? 'failed' : 'offline';
    });
  }

  app.get('/', async (c) => {
    if (c.req.query('available') !== '1')
      return c.json<WorkflowOffersResponse>({ state, available: [] });
    try {
      const available = (await releases()).map(({ offer }) => offer);
      return c.json<WorkflowOffersResponse>({ state: source ? 'ready' : 'offline', available });
    } catch {
      return c.json<WorkflowOffersResponse>({ state: 'offline', available: [] });
    }
  });

  app.post('/install', async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!source || typeof body?.id !== 'string' || typeof body.sha256 !== 'string')
      return c.json(
        {
          error: 'A reviewed official workflow is required',
          errorText: serverText('extension.review'),
        },
        400,
      );
    try {
      const release = (await releases()).find(
        ({ entry }) => entry.id === body.id && entry.sha256 === body.sha256,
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
