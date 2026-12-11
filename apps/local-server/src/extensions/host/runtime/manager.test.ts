import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createExtensionRuntimeManager, recommendedModelId } from './manager';

const sha = 'a'.repeat(64);
const file = (fileName: string) => ({
  url: `https://huggingface.co/example/model/resolve/${'0'.repeat(40)}/${fileName}`,
  fileName,
  size: 1024,
  sha256: sha,
});
const catalog = {
  schemaVersion: 1,
  engines: {
    'win32-x64': [
      {
        id: 'engine-a',
        build: 'b1',
        accelerator: 'cpu',
        archive: 'zip',
        executable: 'llama-server.exe',
        license: 'MIT',
        url: 'https://github.com/example/engine/releases/download/b1/engine.zip',
        fileName: 'engine.zip',
        size: 1024,
        sha256: sha,
      },
    ],
  },
  models: [
    {
      id: 'model-a',
      label: 'Model A',
      license: 'Apache-2.0',
      model: file('model-a.gguf'),
      mmproj: file('mmproj-a.gguf'),
      recommended: true,
    },
  ],
};

let root = '';
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

async function setup() {
  root = await mkdtemp(path.join(os.tmpdir(), 'runtime-manager-'));
  const extRoot = path.join(root, 'ext');
  await mkdir(path.join(extRoot, 'runtime'), { recursive: true });
  await writeFile(path.join(extRoot, 'runtime', 'catalog.json'), JSON.stringify(catalog));
  const library = path.join(root, 'Library');
  await mkdir(library, { recursive: true });
  const fetchImpl = vi.fn(async () => new Response('missing', { status: 404 }));
  const manager = createExtensionRuntimeManager({
    defaultFolder: path.join(root, 'ExtensionRuntime'),
    stateDir: path.join(root, 'state'),
    protectedRoots: () => [library],
    gpuJobs: () => 0,
    publishEvent: () => undefined,
    log: () => undefined,
    platform: 'win32-x64',
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  const ext = {
    id: 'example.ext',
    version: '1.0.0',
    root: extRoot,
    catalog: 'runtime/catalog.json',
  };
  return { manager, ext, library, fetchImpl };
}

describe('extension runtime manager', () => {
  it('keeps an agent request waiting until the user confirms it', async () => {
    const { manager, ext, library, fetchImpl } = await setup();

    await expect(
      manager.request(ext, {
        action: 'download',
        modelId: 'model-a',
        folder: path.join(library, 'models'),
      }),
    ).rejects.toMatchObject({ code: 'folder_in_library' });

    const pending = await manager.request(ext, { action: 'download', modelId: 'model-a' });
    expect(pending.request).toMatchObject({ action: 'download', modelId: 'model-a' });
    expect(fetchImpl).not.toHaveBeenCalled();

    await manager.confirmRequest(ext, pending.request!.id);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
    await manager.shutdown();
  });

  it('recommends a lighter model when the graphics memory is too small', () => {
    const models = [
      { id: 'large', recommended: true, vramMiB: 3900 },
      { id: 'small', vramMiB: 3000 },
    ];
    // No reading yet (engine not downloaded, or a CPU build): the catalog's pick.
    expect(recommendedModelId(models, null)).toBe('large');
    // 3900 MiB plus 2 GB fits a 6 GB card.
    expect(recommendedModelId(models, 6144)).toBe('large');
    expect(recommendedModelId(models, 4096)).toBe('small');
  });
});
