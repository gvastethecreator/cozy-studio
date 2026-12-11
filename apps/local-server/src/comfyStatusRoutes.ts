import path from 'node:path';
import { Hono } from 'hono';
import { readExternalOutputSourceRegistry } from './outputSources';
import { readComfyConnection } from './providers/comfy/comfyConnection';
import { checkComfyProvider, type ComfyServerFetch } from './providers/comfy/comfyModelCheck';
import { readCustomWorkflow } from './providers/custom/customComfyWorkflow';
import { listCustomProviderRecords } from './providers/custom/customProviderStore';
import type { ProviderPresetSource } from './customProviderRoutes';
import type { StudioSettingsStorage } from './studioSettingsStore';

/** Detection and, with `probe`, the running server: the same read as the ComfyUI card. */
export function readComfyConnectionFor(
  storage: StudioSettingsStorage,
  libraryDir: string,
  probe: boolean,
) {
  const registeredPaths = new Set(
    readExternalOutputSourceRegistry(storage).sources.map((source) => {
      const resolved = path.resolve(source.path);
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    }),
  );
  return readComfyConnection({ storage, libraryDir, registeredPaths, probe });
}

/**
 * `GET /api/comfy/status` (`studio_comfy`): detected installs, the running server, presets from
 * enabled extensions and, for each ComfyUI provider, its missing model files and nodes. It reads
 * only and spends nothing. API 1.4.0 has no launcher extension, so `launcher` is null.
 */
export function createComfyStatusRoutes({
  readConnection,
  presets,
  fetch: fetchFn = fetch as ComfyServerFetch,
}: {
  readConnection: () => ReturnType<typeof readComfyConnectionFor>;
  presets?: ProviderPresetSource;
  fetch?: ComfyServerFetch;
}) {
  const routes = new Hono();
  routes.get('/status', async (c) => {
    c.header('Cache-Control', 'no-store');
    const [{ comfyInstalls, comfy }, presetListings] = await Promise.all([
      readConnection(),
      presets ? presets.listProviderPresets() : Promise.resolve([]),
    ]);
    const providers = await Promise.all(
      listCustomProviderRecords()
        .filter((record) => record.descriptor.kind === 'comfy-workflow')
        .map(async ({ descriptor }) => {
          if (descriptor.kind !== 'comfy-workflow') throw new Error('unreachable');
          // Agents never get a key: a keyed server reports what it answers without one.
          const check = await checkComfyProvider(
            descriptor,
            readCustomWorkflow(descriptor.id),
            fetchFn,
          );
          return {
            id: descriptor.id,
            label: descriptor.label,
            baseUrl: descriptor.baseUrl,
            origin: descriptor.origin ?? null,
            code: check.code,
            message: check.message,
            missingModels: check.models
              .filter((entry) => entry.state === 'missing')
              .map(({ directory, file }) => ({
                name: file.name,
                directory,
                size: file.size ?? null,
                license: file.license ?? null,
                commercial: file.commercial ?? null,
              })),
            missingNodes: check.missingNodes,
          };
        }),
    );
    return c.json({
      server: {
        state: comfy.server.state,
        url: comfy.server.url,
        version: comfy.server.version,
        source: comfy.server.source,
      },
      installs: comfyInstalls.map(({ id, flavor, label, version, status, runningUrl }) => ({
        id,
        flavor,
        label,
        version,
        status,
        runningUrl: runningUrl ?? null,
      })),
      launcher: null,
      presets: presetListings.map((listing) => ({
        extensionId: listing.extensionId,
        presetId: listing.presetId,
        labels: listing.labels,
        task: listing.meta?.task ?? null,
        profile: listing.meta?.profile ?? null,
        minVramGb: listing.meta?.minVramGb ?? null,
        license: listing.meta?.license ?? null,
        commercial: listing.meta?.commercial ?? null,
        files: (listing.descriptor?.modelFiles ?? []).map((requirement) => {
          const file =
            requirement.files.find((entry) => entry.name === requirement.offer) ??
            requirement.files[0]!;
          return { name: file.name, directory: requirement.directory, size: file.size ?? null };
        }),
        issues: listing.issues,
      })),
      providers,
    });
  });
  return routes;
}
