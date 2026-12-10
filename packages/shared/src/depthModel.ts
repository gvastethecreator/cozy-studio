// The local depth model several workflows share (Parallax, Relight). Studio downloads it only after
// the user clicks Download, verifies it, and serves it to the browser, which runs it. Depth never
// spends provider usage.

/**
 * The one local depth model Studio downloads, pinned to a revision, size and SHA-256. Weights:
 * Distill-Any-Depth Small (Apache-2.0, xingyang1/Distill-Any-Depth); code: MIT
 * (Westlake-AGI-Lab/Distill-Any-Depth). The file is a community ONNX export of those weights.
 */
export const DEPTH_MODEL = {
  id: 'distill-any-depth-small',
  label: 'Distill-Any-Depth Small',
  license: 'Apache-2.0',
  repo: 'FuryTMP/Distill-Any-Depth-Small-onnx',
  revision: '14b4bdbb7f448a0498e437c32fa6038ca9b2b450',
  source: 'Distill Any Depth Small/model.onnx',
  fileName: 'distill-any-depth-small.onnx',
  size: 99_018_579,
  sha256: '0584f4af7f7177c4954417b7f5c2990b6f6bd8ee429fea74cd8a4db44333c5e4',
  /** Fixed square input; the output is disparity (bigger is nearer). */
  inputSize: 518,
  inputName: 'input',
  outputName: 'output',
  mean: [0.485, 0.456, 0.406],
  std: [0.229, 0.224, 0.225],
} as const;

export function depthModelUrl() {
  const { repo, revision, source } = DEPTH_MODEL;
  const path = source.split('/').map(encodeURIComponent).join('/');
  return `https://huggingface.co/${repo}/resolve/${revision}/${path}`;
}

export type DepthModelState = 'missing' | 'downloading' | 'ready' | 'failed';

export type DepthModelErrorCode =
  | 'host_not_allowed'
  | 'http_error'
  | 'mismatch'
  | 'network'
  | 'cancelled'
  | 'folder_invalid';

export interface DepthModelStatus {
  model: {
    id: string;
    label: string;
    license: string;
    size: number;
  };
  folder: string;
  defaultFolder: string;
  state: DepthModelState;
  bytesDone: number;
  error: { code: DepthModelErrorCode; message: string } | null;
}

export interface DepthModelFolderRequest {
  /** Absolute folder; null returns to the default folder in the Studio data folder. */
  folder: string | null;
}
