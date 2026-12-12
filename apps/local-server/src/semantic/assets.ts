import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  downloadVerifiedFile,
  isSafeArchiveEntry,
  runCommand,
} from '../extensions/host/runtime/download';
import { RuntimeError } from '../extensions/host/runtime/errors';
import { isPathInside } from '../pathContainment';

const REVISION = 'dedd1e35000301332db9d8d769b3c0f9d5af72ad';
// Changing preprocessing, weights, or the model runtime invalidates the regenerable vectors.
export const SEMANTIC_REVISION = REVISION + '-ort1.31.1-tok0.2.0-v1';
const target = process.platform + '/' + process.arch;
// Digest of the sorted, extracted runtime tree (POSIX relative path, NUL, file SHA-256, LF).
const targets: Record<string, [number, string]> = {
  'win32/x64': [68978914, 'c436259526ca9b2fc192bdfe55a132083955c4a67838c0570d13828613f2935a'],
  'win32/arm64': [74440418, 'cbe8555a790327d53eb8ba4267ae0492789481fd16ae93f6eaf11e86408d08dc'],
  'linux/arm64': [26188258, 'b57ced1075653833213ad2e5bd9c76ec48da4f9e2eed7f81d424ae3a9eb11790'],
  'linux/x64': [48442514, '28e7cb1555635f7dcbd635e080328f7c17c94c2276501ff4d39c9d6e0ca3a25f'],
  'darwin/arm64': [91356730, '7db0e07acff5fe3d96b490690d02d0e81701d634a2d4ea83e05060f6b4173c3a'],
};
const installed = targets[target];
export const supported = !!installed;
interface Asset {
  name: string;
  url: string;
  size: number;
  sha256: string;
}
function model(name: string, size: number, sha256: string): Asset {
  return {
    name,
    url:
      'https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/' +
      REVISION +
      '/' +
      name,
    size,
    sha256,
  };
}
const weights = [
  model('config.json', 435, 'e43a9f7692d3819886a82cb2097048258d444f123c67d37ec825f9345b019cf2'),
  model(
    'onnx/text_model_int8.onnx',
    283438275,
    '3a0603d3a00c05a80a6ded4743c16aaac7b1e62cdcc7e362e7ce418659b96400',
  ),
  model(
    'onnx/vision_model_int8.onnx',
    94553333,
    '0dd31785a2713f1113ef2272472165c69d580473dae38d7b47568ac587795e70',
  ),
  model(
    'preprocessor_config.json',
    394,
    '9b36b57ebaf20f09bf4c22100ccc21877ea6bfe5aead0c00c59f8af8ccefacfc',
  ),
  model(
    'tokenizer.json',
    34363039,
    'cb9140fae3ac5122c972d37adf83e1248471a38147ad76f8215c8872c6fd8322',
  ),
  model(
    'tokenizer_config.json',
    47240,
    '7c3a247599e741bceba1a3fe0285aea88d1044dc1fad2caa1e48cdd9fd25f630',
  ),
];
function npm(pkg: string, version: string, size: number, sha256: string, paths: string[]) {
  const name = path.posix.basename(pkg) + '-' + version + '.tgz';
  return {
    name,
    url: 'https://registry.npmjs.org/' + pkg + '/-/' + name,
    size,
    sha256,
    pkg,
    paths,
  };
}
// The published CPU bindings require only onnxruntime-common. Do not run npm or lifecycle scripts.
const packages = [
  npm(
    'onnxruntime-node',
    '1.31.1',
    115391311,
    'd7a3de2b1bba92614abc74af909cc0ba4f4dd5347735418794edeb58cfef2d22',
    ['dist/', 'bin/napi-v6/' + target + '/'],
  ),
  npm(
    'onnxruntime-common',
    '1.31.1',
    72322,
    '967acac0c2a22122461e526aeda07305da7289d94f276920d8a6919483f07bfc',
    ['dist/cjs/', 'package.json'],
  ),
  npm(
    '@huggingface/tokenizers',
    '0.2.0',
    87011,
    '2800014c83b8186b2e4210c20672f1fb65a12cef85d7e95e0f2003e022611b4a',
    ['dist/tokenizers.mjs', 'LICENSE'],
  ),
];
const modelBytes = weights.reduce((sum, a) => sum + a.size, 0);
const engineTransfer = packages.reduce((sum, a) => sum + a.size, 0);
export const downloadBytes = modelBytes + engineTransfer;
export const installedBytes = installed ? modelBytes + installed[0] : 0;
const mismatch = () => new RuntimeError('mismatch');

async function regular(file: string) {
  const info = await lstat(file);
  if (!info.isFile() || info.nlink !== 1) throw mismatch();
  return info.size;
}
async function digest(file: string, signal?: AbortSignal) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file, { signal, highWaterMark: 1024 * 1024 }))
    hash.update(bytes);
  return hash.digest('hex');
}

async function verifyRuntime(root: string, signal?: AbortSignal) {
  if (!installed || !(await lstat(root)).isDirectory()) throw mismatch();
  const names: string[] = [];
  let total = 0;
  async function collect(relative: string) {
    const files = await readdir(path.join(root, relative), { withFileTypes: true });
    for (const file of files) {
      const name = relative ? relative + '/' + file.name : file.name;
      if (file.isDirectory()) {
        if (name.split('/').length > 8 || name.includes('..')) throw mismatch();
        await collect(name);
      } else {
        if (!file.isFile() || names.length >= 128) throw mismatch();
        total += await regular(path.join(root, name));
        names.push(name);
      }
    }
  }
  await collect('');
  if (total !== installed[0]) throw mismatch();
  const hash = createHash('sha256');
  for (const name of names.sort())
    hash.update(name + '\0' + (await digest(path.join(root, name), signal)) + '\n');
  if (hash.digest('hex') !== installed[1]) throw mismatch();
}

export async function verifyInstallation(root: string, signal?: AbortSignal) {
  if (
    !(await lstat(path.dirname(root))).isDirectory() ||
    !(await lstat(root)).isDirectory() ||
    !(await lstat(path.join(root, 'onnx'))).isDirectory()
  )
    throw mismatch();
  await verifyRuntime(path.join(root, 'node_modules'), signal);
  for (const asset of weights) {
    const file = path.join(root, asset.name);
    if ((await regular(file)) !== asset.size || (await digest(file, signal)) !== asset.sha256)
      throw mismatch();
  }
}

async function unpack(archive: string, dest: string, asset: (typeof packages)[number]) {
  const tar =
    process.platform === 'win32'
      ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
      : '/usr/bin/tar';
  const listing = await runCommand(tar, ['-tf', archive], 30000);
  const entries = listing.stdout.split(/\r?\n/).filter(Boolean);
  if (
    listing.code !== 0 ||
    !entries.length ||
    entries.some((name) => !name.startsWith('package/') || !isSafeArchiveEntry(name))
  )
    throw mismatch();
  const selected = entries.filter((name) =>
    asset.paths.some((p) =>
      p.endsWith('/') ? name.startsWith('package/' + p) : name === 'package/' + p,
    ),
  );
  if (!selected.length) throw mismatch();
  await mkdir(dest, { recursive: true });
  const result = await runCommand(
    tar,
    ['-xf', archive, '-C', dest, '--strip-components=1', ...selected],
    90000,
  );
  if (result.code !== 0) throw new RuntimeError('archive_failed');
}

// Each attempt has its own private staging directory. Never extract into a previous installation.
export async function install(
  root: string,
  signal: AbortSignal,
  progress: (bytes: number) => void,
) {
  if (!installed) throw mismatch();
  const parent = path.dirname(root);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if (!(await lstat(parent)).isDirectory()) throw mismatch();
  const stage = await mkdtemp(path.join(parent, '.install-'));
  let bytes = 0;
  try {
    for (const asset of [...weights, ...packages] as Array<Asset | (typeof packages)[number]>) {
      signal.throwIfAborted();
      const file = path.join(stage, asset.name);
      await downloadVerifiedFile({
        target: file,
        url: asset.url,
        size: asset.size,
        sha256: asset.sha256,
        exclusive: true,
        signal: AbortSignal.any([signal, AbortSignal.timeout(15 * 60 * 1000)]),
        isAllowedUrl: (url, redirect) =>
          url.href === asset.url ||
          (redirect &&
            url.protocol === 'https:' &&
            !url.username &&
            !url.password &&
            !url.port &&
            (url.hostname.endsWith('.hf.co') ||
              url.hostname.endsWith('.huggingface.co') ||
              url.hostname === 'huggingface.co') &&
            asset.url.startsWith('https://huggingface.co/')),
        onProgress: ({ bytesDone }) => progress(bytes + bytesDone),
      });
      bytes += asset.size;
      signal.throwIfAborted();
      if ('pkg' in asset) {
        await unpack(file, path.join(stage, 'node_modules', asset.pkg), asset);
        await rm(file);
      }
    }
    await verifyInstallation(stage, signal);
    signal.throwIfAborted();
    if (!isPathInside(parent, root)) throw mismatch();
    try {
      await rename(stage, root);
    } catch (error) {
      if (!['ENOTEMPTY', 'EEXIST', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? ''))
        throw error;
      // A second server may have installed the same revision in the meantime.
      await verifyInstallation(root, signal);
    }
  } finally {
    await rm(stage, { force: true, recursive: true });
  }
}
