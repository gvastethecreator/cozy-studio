// What this computer can run (plan 6.2, 6.4). Reads only: `nvidia-smi`, the OS memory counters and
// the free space of the chosen folder. Nothing here starts a model.
import { execFile } from 'node:child_process';
import { existsSync, statfsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOCAL_MODELS, type LocalModelEntry, type LocalModelId } from './catalog';

const GB = 1024 ** 3;
const MB = 1024 ** 2;

export interface GpuInfo {
  name: string;
  totalMb: number;
  usedMb: number;
  freeMb: number;
}

export interface HardwareReport {
  platform: NodeJS.Platform;
  arch: string;
  /** Version 1 ships only the Windows x64 CUDA engine. */
  platformSupported: boolean;
  ramTotalBytes: number;
  ramFreeBytes: number;
  /** The first NVIDIA GPU, or null without one (or without `nvidia-smi`). */
  gpu: GpuInfo | null;
  /** Free space where the models go; null when the folder's drive cannot be read. */
  diskFreeBytes: number | null;
}

/** `gpu`: everything in VRAM. `cpu-experts`: MoE experts on the CPU, 4–8 min per report (6.3). */
export type EngineMode = 'gpu' | 'cpu-experts';

export type ModelUnavailableReason = 'platform' | 'no_nvidia' | 'vram' | 'ram';

export interface ModelFit {
  modelId: LocalModelId;
  available: boolean;
  unavailableReason?: ModelUnavailableReason;
  mode: EngineMode;
  /** Bytes still to download into the folder (files already there or registered do not count). */
  missingBytes: number;
  /** Free space ≥ missing bytes + 2 GB. */
  diskFits: boolean;
}

/** Why the recommended entry was chosen, for the screen. */
export type RecommendationReason = 'best_quality' | 'less_disk' | 'less_vram' | 'none_fits';

export interface Recommendation {
  modelId: LocalModelId | null;
  reason: RecommendationReason;
  fits: ModelFit[];
}

export const MIN_RAM_TOTAL_BYTES = 32 * GB;
/** VRAM total for the whole model on the GPU; 16–23 GB runs with experts on the CPU. */
export const FULL_GPU_VRAM_MB = 24 * 1024;
export const MIN_VRAM_MB = 16 * 1024;
export const DISK_MARGIN_BYTES = 2 * GB;
/** Free RAM the engine needs above the measured process size. */
export const RAM_MARGIN_BYTES = 4 * GB;

export type CommandRunner = (
  file: string,
  args: string[],
  timeoutMs: number,
) => Promise<{ stdout: string; stderr: string; code: number }>;

export const runCommand: CommandRunner = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(
      file,
      args,
      { timeout: timeoutMs, windowsHide: true, shell: false, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0;
        resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), code });
      },
    );
  });

function nvidiaSmiPath(): string {
  if (process.platform === 'win32') {
    const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'nvidia-smi.exe');
    if (existsSync(system)) return system;
  }
  return 'nvidia-smi';
}

/** Parses `--query-gpu=name,memory.total,memory.used,memory.free --format=csv,noheader,nounits`. */
export function parseNvidiaSmi(stdout: string): GpuInfo | null {
  const line = stdout.split(/\r?\n/).find((entry) => entry.trim());
  if (!line) return null;
  const parts = line.split(',').map((part) => part.trim());
  if (parts.length < 4) return null;
  const [name, total, used, free] = parts;
  const numbers = [total, used, free].map(Number);
  if (!name || numbers.some((value) => !Number.isFinite(value) || value < 0)) return null;
  return { name, totalMb: numbers[0]!, usedMb: numbers[1]!, freeMb: numbers[2]! };
}

export async function readGpu(run: CommandRunner = runCommand): Promise<GpuInfo | null> {
  const { stdout, code } = await run(
    nvidiaSmiPath(),
    ['--query-gpu=name,memory.total,memory.used,memory.free', '--format=csv,noheader,nounits'],
    5_000,
  );
  return code === 0 ? parseNvidiaSmi(stdout) : null;
}

/** Free bytes on the drive of `folder`, walking up to the first parent that exists. */
export function readDiskFree(folder: string): number | null {
  let current = path.resolve(folder);
  for (;;) {
    if (existsSync(current)) {
      try {
        const stats = statfsSync(current);
        return Number(stats.bavail) * Number(stats.bsize);
      } catch {
        return null;
      }
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export async function readHardware(
  folder: string,
  run: CommandRunner = runCommand,
): Promise<HardwareReport> {
  const gpu = await readGpu(run).catch(() => null);
  return {
    platform: process.platform,
    arch: process.arch,
    platformSupported: process.platform === 'win32' && process.arch === 'x64',
    ramTotalBytes: os.totalmem(),
    ramFreeBytes: os.freemem(),
    gpu,
    diskFreeBytes: readDiskFree(folder),
  };
}

function fitModel(
  hardware: HardwareReport,
  model: LocalModelEntry,
  missingBytes: number,
): ModelFit {
  const mode: EngineMode =
    hardware.gpu && hardware.gpu.totalMb >= FULL_GPU_VRAM_MB ? 'gpu' : 'cpu-experts';
  const unavailableReason: ModelUnavailableReason | undefined = !hardware.platformSupported
    ? 'platform'
    : !hardware.gpu
      ? 'no_nvidia'
      : hardware.gpu.totalMb < MIN_VRAM_MB
        ? 'vram'
        : hardware.ramTotalBytes < MIN_RAM_TOTAL_BYTES
          ? 'ram'
          : undefined;
  const diskFits =
    hardware.diskFreeBytes !== null && hardware.diskFreeBytes >= missingBytes + DISK_MARGIN_BYTES;
  return {
    modelId: model.id,
    available: !unavailableReason,
    ...(unavailableReason ? { unavailableReason } : {}),
    mode,
    missingBytes,
    diskFits: missingBytes === 0 || diskFits,
  };
}

/**
 * IQ4_XS when it fits; IQ3_S when disk is short, or when the GPU has under 24 GB (experts go to
 * the CPU either way, and the smaller split leaves more VRAM).
 */
export function recommendModel(
  hardware: HardwareReport,
  missingBytes: (model: LocalModelEntry) => number,
): Recommendation {
  const fits = LOCAL_MODELS.map((model) => fitModel(hardware, model, missingBytes(model)));
  const [best, smaller] = fits;
  if (!best || !smaller || !best.available) return { modelId: null, reason: 'none_fits', fits };
  if (best.mode === 'cpu-experts' && smaller.diskFits)
    return { modelId: smaller.modelId, reason: 'less_vram', fits };
  if (best.diskFits) return { modelId: best.modelId, reason: 'best_quality', fits };
  if (smaller.diskFits) return { modelId: smaller.modelId, reason: 'less_disk', fits };
  return { modelId: null, reason: 'none_fits', fits };
}

/** What the engine can do with the GPU right now; `args` are the extra placement flags. */
export type GpuRoom =
  | { fits: true; mode: EngineMode; args: string[] }
  | { fits: false; reason: 'comfy' | 'vram'; freeMb: number; cpuExperts: string[] | null };

// Measured (6.3, configs E and E2): `--n-cpu-moe 12` frees 5.7 GB, about 475 MB per layer;
// `--cpu-moe` leaves about 4 GB. Only the layers that do not fit go to the CPU.
const EXPERT_LAYER_MB = 475;
const EXPERT_MARGIN_MB = 512;
const ALL_EXPERTS_FREE_MB = 4.5 * 1024;
/** Past this many layers on the CPU the partial split saves little over `--cpu-moe`. */
const MAX_PARTIAL_EXPERT_LAYERS = 30;

export function cpuExpertsArgs(model: LocalModelEntry, freeMb: number): string[] | null {
  if (freeMb < ALL_EXPERTS_FREE_MB) return null;
  const missingMb = model.vramGb * 1024 + EXPERT_MARGIN_MB - freeMb;
  const layers = Math.max(1, Math.ceil(missingMb / EXPERT_LAYER_MB));
  return layers > MAX_PARTIAL_EXPERT_LAYERS ? ['--cpu-moe'] : ['--n-cpu-moe', String(layers)];
}

export function planGpuRoom(
  model: LocalModelEntry,
  gpu: GpuInfo | null,
  cozyGpuJobs: number,
): GpuRoom {
  const freeMb = gpu?.freeMb ?? 0;
  const cpuExperts = cpuExpertsArgs(model, freeMb);
  // A running ComfyUI job grows into the card while it works: never load next to it.
  if (cozyGpuJobs > 0) return { fits: false, reason: 'comfy', freeMb, cpuExperts };
  const fullCard = Boolean(gpu && gpu.totalMb >= FULL_GPU_VRAM_MB);
  if (fullCard && freeMb >= model.vramGb * 1024) return { fits: true, mode: 'gpu', args: [] };
  // A 16–23 GB card always runs with experts on the CPU; that is its normal mode, not a wait.
  if (!fullCard && cpuExperts) return { fits: true, mode: 'cpu-experts', args: cpuExperts };
  return { fits: false, reason: 'vram', freeMb, cpuExperts };
}

export const ramNeededBytes = (model: LocalModelEntry) => model.ramGb * GB + RAM_MARGIN_BYTES;

export const bytesToMb = (bytes: number) => Math.round(bytes / MB);
