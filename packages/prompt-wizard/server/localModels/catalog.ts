// The closed catalog of the local model manager (ADR 0006). Fixed data: pinned revision, size and
// SHA-256 of every file. The manager downloads nothing else, and every URL is built here.

export type LocalModelId = 'qwen4-35b-a3b-iq4xs' | 'qwen4-35b-a3b-iq3s';
export type LocalEngineId = 'llama-cpp-b13007-win-cuda12.4';
export type LocalCatalogEntryId = LocalModelId | LocalEngineId;

/** `engram` is Qwen4's `per_layer_token_embd` split, which must stay on the CPU. */
export type CatalogFileRole = 'model' | 'engram' | 'mmproj' | 'engine' | 'cuda-runtime';

export interface CatalogFile {
  role: CatalogFileRole;
  /** Path inside the repository or release; the URL is built from it. */
  source: string;
  /** Name on disk. llama.cpp finds the second split by this name, next to the first. */
  fileName: string;
  size: number;
  sha256: string;
}

interface CatalogEntryBase {
  id: LocalCatalogEntryId;
  label: string;
  license: string;
  files: readonly CatalogFile[];
}

export interface LocalModelEntry extends CatalogEntryBase {
  kind: 'model';
  id: LocalModelId;
  repo: string;
  revision: string;
  /** Measured with the recommended flags (plan 6.3): weights in VRAM and private RAM. */
  vramGb: number;
  ramGb: number;
}

export interface LocalEngineEntry extends CatalogEntryBase {
  kind: 'engine';
  id: LocalEngineId;
  repo: string;
  build: string;
  platform: 'win32-x64';
}

export type LocalCatalogEntry = LocalModelEntry | LocalEngineEntry;

const QWEN4_REPO = 'unsloth/Qwen4-35B-A3B-GGUF';
const QWEN4_REVISION = '85a51187d937d87d799be9a10fa30732ee31432c';

/** The same file (same SHA-256) in every quantization: kept once, hard-linked under each name. */
const QWEN4_ENGRAM = {
  size: 11_520_258_240,
  sha256: '419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4',
} as const;

const QWEN4_MMPROJ: CatalogFile = {
  role: 'mmproj',
  source: 'mmproj-F16.gguf',
  fileName: 'mmproj-F16.gguf',
  size: 899_283_200,
  sha256: '3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6',
};

const qwen4Files = (quant: 'IQ4_XS' | 'IQ3_S', model: { size: number; sha256: string }) => {
  const base = `Qwen4-35B-A3B-UD-${quant}`;
  return [
    {
      role: 'model',
      source: `UD-${quant}/${base}-00001-of-00002.gguf`,
      fileName: `${base}-00001-of-00002.gguf`,
      ...model,
    },
    {
      role: 'engram',
      source: `UD-${quant}/${base}-00002-of-00002.gguf`,
      fileName: `${base}-00002-of-00002.gguf`,
      ...QWEN4_ENGRAM,
    },
    QWEN4_MMPROJ,
  ] as const satisfies readonly CatalogFile[];
};

export const LOCAL_MODELS: readonly LocalModelEntry[] = [
  {
    kind: 'model',
    id: 'qwen4-35b-a3b-iq4xs',
    label: 'Qwen4-35B-A3B · IQ4_XS',
    license: 'Apache-2.0',
    repo: QWEN4_REPO,
    revision: QWEN4_REVISION,
    vramGb: 21,
    ramGb: 22,
    files: qwen4Files('IQ4_XS', {
      size: 20_516_282_464,
      sha256: '513d029c8c267ee07c9d6742dd9958629bb73d4046604524ce3a6734b813120c',
    }),
  },
  {
    kind: 'model',
    id: 'qwen4-35b-a3b-iq3s',
    label: 'Qwen4-35B-A3B · IQ3_S',
    license: 'Apache-2.0',
    repo: QWEN4_REPO,
    revision: QWEN4_REVISION,
    // Not measured: IQ4_XS minus the 2.2 GB the smaller split saves.
    vramGb: 19,
    ramGb: 22,
    files: qwen4Files('IQ3_S', {
      size: 18_288_935_008,
      sha256: '63ad2e3c3a7c34cc35d68f94e57a9de3b809831f869510fc2a31663874f21f74',
    }),
  },
];

/**
 * The pinned llama.cpp release. Cozy checks the SHA-256 below; the Sigstore attestation is checked
 * by hand when the catalog moves to a new build (`gh attestation verify <zip> --repo ggml-org/llama.cpp`).
 */
export const LOCAL_ENGINE: LocalEngineEntry = {
  kind: 'engine',
  id: 'llama-cpp-b13007-win-cuda12.4',
  label: 'llama.cpp b13007 · Windows x64 CUDA 12.4',
  license: 'MIT',
  repo: 'ggml-org/llama.cpp',
  build: 'b13007',
  platform: 'win32-x64',
  files: [
    {
      role: 'engine',
      source: 'llama-b13007-bin-win-cuda-12.4-x64.zip',
      fileName: 'llama-b13007-bin-win-cuda-12.4-x64.zip',
      size: 375_814_085,
      sha256: '67cd80cea809282ce576a623306f948b545076e01ef61c59b56cb179a76851b5',
    },
    {
      role: 'cuda-runtime',
      source: 'cudart-llama-bin-win-cuda-12.4-x64.zip',
      fileName: 'cudart-llama-bin-win-cuda-12.4-x64.zip',
      size: 391_443_627,
      sha256: '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6',
    },
  ],
};

export const LOCAL_CATALOG: readonly LocalCatalogEntry[] = [...LOCAL_MODELS, LOCAL_ENGINE];

/** First choice when it fits; the next one when disk or VRAM is short. */
export const DEFAULT_LOCAL_MODEL_ID: LocalModelId = 'qwen4-35b-a3b-iq4xs';

/** The download hosts. A redirect may only go to the CDN hosts below. */
export const DOWNLOAD_HOSTS = ['huggingface.co', 'github.com'] as const;
const REDIRECT_HOST_SUFFIXES = ['.hf.co'] as const;
const REDIRECT_HOSTS = [
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
] as const;

export function isAllowedDownloadHost(url: URL, redirect: boolean): boolean {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  if ((DOWNLOAD_HOSTS as readonly string[]).includes(host)) return true;
  if (!redirect) return false;
  return (
    (REDIRECT_HOSTS as readonly string[]).includes(host) ||
    REDIRECT_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}

export function catalogFileUrl(entry: LocalCatalogEntry, file: CatalogFile): string {
  const source = file.source.split('/').map(encodeURIComponent).join('/');
  return entry.kind === 'model'
    ? `https://huggingface.co/${entry.repo}/resolve/${entry.revision}/${source}`
    : `https://github.com/${entry.repo}/releases/download/${entry.build}/${source}`;
}

export function findCatalogEntry(id: unknown): LocalCatalogEntry | undefined {
  return LOCAL_CATALOG.find((entry) => entry.id === id);
}

export function findLocalModel(id: unknown): LocalModelEntry | undefined {
  return LOCAL_MODELS.find((entry) => entry.id === id);
}

export const entryBytes = (entry: LocalCatalogEntry) =>
  entry.files.reduce((total, file) => total + file.size, 0);
