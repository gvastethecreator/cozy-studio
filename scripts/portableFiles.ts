import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type JSZip from 'jszip';

// Workers, subprocesses and the MCP server are started by path, outside the import graph.
const entrypoints = [
  'scripts/portable-start.ts',
  'scripts/studio-mcp.ts',
  'apps/local-server/src/index.ts',
  'apps/local-server/src/catalogCheckpointWorker.ts',
  'apps/local-server/src/cliProbeWorker.ts',
  'apps/local-server/src/inputMoveWorker.ts',
  'apps/local-server/src/libraryLocationWorker.ts',
  'apps/local-server/src/stallWorker.ts',
  'apps/local-server/src/storageAuditWorker.ts',
  'apps/local-server/src/storageVacuumWorker.ts',
  'apps/local-server/src/extensions/host/childRunner.ts',
];

const staticFiles = [
  'LICENSE',
  'THIRD_PARTY_LICENSES.md',
  'third-party/ambientcss/LICENSE',
  'third-party/customui/LICENSE',
  'third-party/customui-fonts/OFL.txt',
  'third-party/manrope/LICENSE',
  'third-party/octicons/LICENSE',
  'docs/PLATFORMS.md',
  'docs/mcp/contract.md',
  'dist/index.html',
  'dist/third-party-licenses.md',
  ...[
    'SKILL.md',
    'references/configure.md',
    'references/generate-and-compare.md',
    'references/maintenance-and-cleanup.md',
    'references/organize-library.md',
    'references/recommend.md',
    'references/setup-and-repair.md',
    'references/styles-and-packs.md',
    'references/troubleshooting.md',
    'references/wildcards-and-helpers.md',
    'references/workflows-and-recipes.md',
    'references/workspaces.md',
  ].map((name) => 'skills/cozy-studio-mcp/' + name),
  ...[
    'camera/lens-and-angle.txt',
    'camera/shot.txt',
    'collection.json',
    'light/lighting.txt',
    'look/color-palette.txt',
    'look/material.txt',
    'look/mood.txt',
    'person/clothing.txt',
    'person/expression.txt',
    'person/hair.txt',
    'person/pose.txt',
    'place/city.txt',
    'place/interior.txt',
    'place/landscape.txt',
    'sky/time-of-day.txt',
    'sky/weather-and-season.txt',
    'subject/characters.txt',
  ].map((name) => 'apps/local-server/src/wildcards/starter/' + name),
];

interface Chunk {
  file: string;
  css?: string[];
  assets?: string[];
  imports?: string[];
  dynamicImports?: string[];
}

/** Trace the runtime sources without shipping a bundle or crawling the checkout. */
export async function portableSources(root: string, launcher: string, platform: NodeJS.Platform) {
  const build = await Bun.build({
    root,
    entrypoints: entrypoints.map((file) => path.join(root, file)),
    target: 'bun',
    packages: 'external',
    metafile: true,
  });
  if (!build.metafile) throw new Error('Missing portable source graph.');
  const files = new Set([...staticFiles, 'scripts/' + launcher]);
  if (platform !== 'win32') files.add('scripts/portable-launch.sh');
  // Linux desktop entries and the Windows tray both refer to this path.
  if (platform === 'win32' || platform === 'linux') files.add('tray/icon.png');
  for (const entry of entrypoints) files.add(entry);
  for (const input of Object.keys(build.metafile.inputs)) {
    const name = input.replaceAll('\\', '/');
    if (
      !/^(?:apps\/local-server\/src\/|packages\/|scripts\/|lib\/|components\/|[^/]+$)/.test(name) ||
      !/\.(?:tsx?|json)$/.test(name) ||
      name.split('/').includes('..')
    )
      throw new Error('Unexpected portable source: ' + name);
    files.add(name);
  }
  const chunks: Record<string, Chunk> = JSON.parse(
    readFileSync(path.join(root, 'dist/.vite/manifest.json'), 'utf8'),
  );
  if (!chunks['index.html']?.file) throw new Error('Build the UI before packaging.');
  for (const chunk of Object.values(chunks)) {
    for (const key of [...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])])
      if (!Object.hasOwn(chunks, key)) throw new Error('Incomplete UI manifest.');
    for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
      if (file === 'index.html') continue;
      const asset = file.replaceAll('\\', '/');
      if (!/^assets\/[\w.-]+$/.test(asset)) throw new Error('Unexpected UI asset.');
      files.add('dist/' + asset);
    }
  }
  return files;
}

// Never include a matching value in a build error. Scan bytes after decompression,
// including compiled UI assets and the pinned third-party packages.
const privateRepo = /\bcozy-[a-z0-9-]+-dev\b/i;
const localPath =
  /(?:\bx:[\\/]+[\w.-]+[\\/]|[a-z]:[\\/]+(?:users[\\/]+(?![\\/]|you\b|public\b)|dev[\\/]+|cozy-studio[\\/]+)|\/(?:Users|home)\/[\w.-]+\/)/i;
// Third-party API documentation includes sample home directories. Still check
// dependency bytes for checkout paths and Windows profiles, including escaped paths.
const workspacePath =
  /(?:[a-z]:[\\/]+(?:users[\\/]+[\w.-]+[\\/]|dev[\\/]+|cozy-studio[\\/]+)|\/(?:Users|home)\/(?!user\/)[\w.-]+\/(?:dev|projects|work|cozy-studio|desktop|documents|\.local)\/)/i;
const credential =
  /(?:\b(?:sk-[\w-]{20,}|gh[pousr]_\w{25,}|github_pat_\w{20,}|AIza[\w-]{32,}|AKIA[A-Z0-9]{16})|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s+[A-Za-z0-9+/]{12})/;
const environmentCredential =
  /(?:^|\n)\s*(?:export\s+)?(?:[A-Z0-9_]+_)?(?:API_KEY|PASSWORD|TOKEN|SECRET|ACCESS_KEY)\s*=\s*["']?[\w+./=-]{12,}/;
const assignment =
  /\b(?:api[_-]?key|password|token|secret)\s*["']?\s*[:=]\s*["'][\w+./=-]{16,}["']/i;
const internal =
  /(?:^|\/)(?:\.env(?:\..*)?|\.git|\.local|\.scratch|\.vscode|\.github|AGENTS\.md|ROADMAP\.md|CONTEXT\.md|.*\.sqlite(?:-.*)?|.*\.log)(?:\/|$)/i;

// The two published macOS libraries contain six NUL-terminated paths from the
// upstream build. Check the package in the finished ZIP before ignoring those strings.
async function isPinnedLibvips(name: string, data: Buffer, text: string, archive: JSZip) {
  const match =
    /^Cozy Studio\/app\/node_modules\/(@img\/sharp-libvips-darwin-(x64|arm64))\/lib\/libvips-cpp\.8\.18\.8\.dylib$/.exec(
      name,
    );
  if (!match) return false;
  const digest =
    match[2] === 'x64'
      ? '8ee05a0709e753c7e79b4660c0aa7704bc6f9bd6cac4a8f8991abcb11bddf1f7'
      : '0aaeafbb19b24bf98807ce6e850b22bfb8bc3c118bd251ba01a896f5e8e6722b';
  if (createHash('sha256').update(data).digest('hex') !== digest) return false;
  const manifest = archive.file('Cozy Studio/app/node_modules/' + match[1] + '/package.json');
  if (!manifest) return false;
  const pkg = JSON.parse(await manifest.async('string'));
  if (pkg.name !== match[1] || pkg.version !== '1.3.5') return false;
  const upstream =
    /\/Users\/runner\/work\/sharp-libvips\/sharp-libvips\/(?:deps\/highway\/hwy\/targets\.cc|deps\/tiff\/libtiff\/tif_dir\.c|target(?:\/lib(?:\/(?:gio\/modules|pango))?)?)\0/g;
  return !workspacePath.test(text.replace(upstream, ''));
}

export async function assertPublicFile(name: string, data: Buffer, archive: JSZip) {
  if (
    internal.test(name) ||
    privateRepo.test(name) ||
    credential.test(name) ||
    localPath.test(name) ||
    name.includes('\\') ||
    name.split('/').includes('..')
  )
    throw new Error('Internal portable file.');
  const vendor = name.startsWith('Cozy Studio/app/node_modules/');
  if (
    !vendor &&
    (!data.length ||
      /\/(?:docs\/(?!mcp\/contract\.md$|PLATFORMS\.md$)|scripts\/(?!portable-start\.ts$|portableLinux\.ts$|portableLaunch\.ts$|portable-launch\.sh$|studioTrayIcon\.ts$|studio-mcp\.ts$|Cozy Studio\.(?:bat|command|sh)$))/.test(
        name,
      ))
  )
    throw new Error('Invalid portable file: ' + name);
  const text = data.toString('latin1');
  if (privateRepo.test(text)) throw new Error('Private repository in ' + name);
  // Short placeholder assignments occur in upstream API examples.
  const assigned = vendor
    ? /\b(?:api[_-]?key|password|token|secret)\s*["']?\s*[:=]\s*["'][\w+./=-]{24,}["']/i
    : assignment;
  if (credential.test(text) || environmentCredential.test(text) || assigned.test(text))
    throw new Error('Possible credential in ' + name);
  if (
    (vendor ? workspacePath : localPath).test(text) &&
    !(await isPinnedLibvips(name, data, text, archive))
  )
    throw new Error('Local path in ' + name);
}
