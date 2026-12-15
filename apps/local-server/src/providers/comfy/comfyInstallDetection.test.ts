import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { comfyProbeUrls, detectComfyInstalls } from './comfyInstallDetection';
import { extractComfyPngMetadata } from './comfyPngMetadata';

function buildPngWithChunk(type: string, data: Buffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunk = (chunkType: string, chunkData: Buffer) => {
    const out = Buffer.alloc(12 + chunkData.length);
    out.writeUInt32BE(chunkData.length, 0);
    Buffer.from(chunkType, 'ascii').copy(out, 4);
    chunkData.copy(out, 8);
    out.writeUInt32BE(0, 8 + chunkData.length);
    return out;
  };
  return Buffer.concat([signature, chunk(type, data), chunk('IEND', Buffer.alloc(0))]);
}

function buildPngWithPromptChunk(promptGraph: unknown) {
  return buildPngWithChunk(
    'tEXt',
    Buffer.concat([
      Buffer.from('prompt\0', 'latin1'),
      Buffer.from(JSON.stringify(promptGraph), 'utf8'),
    ]),
  );
}

describe('comfyInstallDetection & PNG metadata', () => {
  it('detects Comfy Desktop via settings.json + installations.json, Portable, and Git', () => {
    // Absolute folders under one fixture root, so the paths are valid on every host system.
    const fixtureRoot = path.resolve(path.parse(process.cwd()).root, 'comfy-detection-fixture');
    const at = (...segments: string[]) => path.join(fixtureRoot, ...segments);
    const appData = at('drive-c', 'Users', 'test', 'AppData', 'Roaming');
    const localAppData = at('drive-c', 'Users', 'test', 'AppData', 'Local');
    const dirs = new Set([
      at('drive-a', 'Comfy-Desktop', 'ComfyUI-Shared', 'output'),
      at('drive-a', 'Comfy-Desktop', 'ComfyUI-Shared', 'input'),
      at('drive-a', 'Comfy-Desktop', 'ComfyUI-Shared', 'models'),
      at('drive-c', 'Tools', 'ComfyUI_windows_portable', 'python_embeded'),
      at('drive-c', 'Tools', 'ComfyUI_windows_portable', 'ComfyUI', 'output'),
      at('drive-c', 'Tools', 'ComfyUI_windows_portable', 'ComfyUI', 'models'),
      at('drive-c', 'Code', 'ComfyUI', 'custom_nodes'),
      at('drive-c', 'Code', 'ComfyUI', 'output'),
      at('drive-c', 'Code', 'ComfyUI', 'models'),
      at('drive-d', 'ComfyUI-Legacy'),
      at('drive-d', 'ComfyUI-Legacy', 'output'),
    ]);
    const files: Record<string, string> = {
      [path.join(appData, 'Comfy Desktop', 'settings.json')]: JSON.stringify({
        installDir: at('drive-a', 'Comfy-Desktop', 'Installs'),
        outputDir: at('drive-a', 'Comfy-Desktop', 'ComfyUI-Shared', 'output'),
        inputDir: at('drive-a', 'Comfy-Desktop', 'ComfyUI-Shared', 'input'),
        modelsDirs: [
          at('drive-z', 'Gone', 'models'),
          at('drive-a', 'Comfy-Desktop', 'ComfyUI-Shared', 'models'),
        ],
      }),
      [path.join(appData, 'Comfy Desktop', 'installations.json')]: JSON.stringify([
        {
          id: 'main',
          name: 'ComfyUI',
          installPath: at('drive-a', 'Comfy-Desktop', 'Installs', 'desktop-1'),
          sourceId: 'standalone',
          variant: 'nvidia',
          version: 'v0.28.0',
          comfyVersion: { baseTag: 'v0.47.4' },
          launchArgs: '--enable-manager --port 8195',
        },
        { id: 'cloud-only', sourceId: 'cloud', installPath: '' },
      ]),
      [path.join(appData, 'Comfy Desktop', 'port-locks', 'port-8190.json')]: JSON.stringify({
        pid: 1,
        installationName: 'ComfyUI',
      }),
      // The older Electron ComfyUI Desktop keeps its data folder in config.json `basePath`.
      [path.join(appData, 'ComfyUI', 'config.json')]: JSON.stringify({
        basePath: at('drive-d', 'ComfyUI-Legacy'),
      }),
      [at('drive-c', 'Tools', 'ComfyUI_windows_portable', 'ComfyUI', 'main.py')]: '# portable',
      [at('drive-c', 'Code', 'ComfyUI', 'main.py')]: '# git',
      [at('drive-c', 'Code', 'ComfyUI', 'comfy', 'cli_args.py')]: '# args',
    };

    const found = detectComfyInstalls({
      libraryDir: at('drive-c', 'StudioLibrary'),
      appDataDir: appData,
      localAppDataDir: localAppData,
      homeDir: at('drive-c', 'Users', 'test'),
      env: {
        COMFY_DIR: at('drive-c', 'Tools', 'ComfyUI_windows_portable'),
        COMFYUI_DIR: at('drive-c', 'Code', 'ComfyUI'),
      },
      pathExists: (candidate) => dirs.has(path.resolve(candidate)),
      isFile: (candidate) => Boolean(files[path.resolve(candidate)]),
      readTextFile: (candidate) => files[path.resolve(candidate)] ?? '',
      readDir: (dir) =>
        path.resolve(dir) === path.resolve(path.join(appData, 'Comfy Desktop', 'port-locks'))
          ? [{ name: 'port-8190.json', isDirectory: () => false }]
          : [],
      platform: 'win32',
    });

    expect(found.map((item) => item.flavor)).toEqual([
      'desktop',
      'desktop-legacy',
      'portable',
      'git',
    ]);
    expect(found[0]).toMatchObject({
      label: 'ComfyUI (nvidia · v0.47.4)',
      version: '0.47.4',
      outputDir: at('drive-a', 'Comfy-Desktop', 'ComfyUI-Shared', 'output'),
      inputDir: at('drive-a', 'Comfy-Desktop', 'ComfyUI-Shared', 'input'),
      // The first shared model folder that exists; a model download goes there.
      modelsDir: at('drive-a', 'Comfy-Desktop', 'ComfyUI-Shared', 'models'),
      outputIsShared: true,
      portHints: [8190, 8195, 8188],
      status: 'detected',
    });
    expect(found[1]).toMatchObject({
      outputDir: at('drive-d', 'ComfyUI-Legacy', 'output'),
      modelsDir: null,
      portHints: [8000],
    });
    expect(found[2]!.modelsDir).toBe(
      at('drive-c', 'Tools', 'ComfyUI_windows_portable', 'ComfyUI', 'models'),
    );
    expect(found[3]!.modelsDir).toBe(at('drive-c', 'Code', 'ComfyUI', 'models'));
    // Desktop's own ports are tried before the 8188 default.
    expect(comfyProbeUrls(found).slice(0, 5)).toEqual([
      'http://127.0.0.1:8190',
      'http://127.0.0.1:8195',
      'http://127.0.0.1:8188',
      'http://127.0.0.1:8000',
      'http://127.0.0.1:8189',
    ]);
  });

  it('extracts positive prompt, negative prompt, seed, and checkpoint from Comfy PNG chunks', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cozy-comfy-png-'));
    const file = path.join(dir, 'sample.png');
    writeFileSync(
      file,
      buildPngWithPromptChunk({
        '1': {
          class_type: 'CheckpointLoaderSimple',
          inputs: { ckpt_name: 'flux1-dev.safetensors' },
        },
        '2': { class_type: 'CLIPTextEncode', inputs: { text: 'sunny cozy workshop' } },
        '3': { class_type: 'CLIPTextEncode', inputs: { text: 'blurry lowres' } },
        '4': {
          class_type: 'KSampler',
          inputs: { seed: 424242, positive: ['2', 0], negative: ['3', 0] },
        },
      }),
    );

    expect(extractComfyPngMetadata(file)).toEqual({
      prompt: 'sunny cozy workshop',
      negativePrompt: 'blurry lowres',
      seed: 424242,
      model: 'flux1-dev.safetensors',
    });

    // A zTXt prompt that inflates past the limit is ignored instead of filling memory.
    const bomb = path.join(dir, 'bomb.png');
    const expanded = `{"1":{"class_type":"CLIPTextEncode","inputs":{"text":"${'a'.repeat(5 * 1024 * 1024)}"}}}`;
    writeFileSync(
      bomb,
      buildPngWithChunk(
        'zTXt',
        Buffer.concat([Buffer.from('prompt\0\0', 'latin1'), deflateSync(expanded)]),
      ),
    );
    expect(extractComfyPngMetadata(bomb)).toBeNull();
  });
});
