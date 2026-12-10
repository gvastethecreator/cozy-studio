import { existsSync, openSync, readSync, closeSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_COMFY_PNG_HEADER_BYTES = 2 * 1024 * 1024;
/** Only the API prompt graph is read; the editor `workflow` chunk is skipped. */
export const COMFY_PROMPT_KEY = 'prompt';
/** A compressed text chunk may not expand past this, so a crafted PNG cannot exhaust memory. */
export const COMFY_INFLATE_LIMIT = { maxOutputLength: 4 * 1024 * 1024 };

export interface ComfyPngMetadata {
  prompt: string | null;
  negativePrompt: string | null;
  seed: number | null;
  model: string | null;
}

function readPngTextChunks(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  const chunks: Record<string, string> = {};
  const fd = openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(MAX_COMFY_PNG_HEADER_BYTES);
    const bytesRead = readSync(fd, buffer, 0, MAX_COMFY_PNG_HEADER_BYTES, 0);
    const slice = buffer.subarray(0, bytesRead);
    if (slice.length < 24 || !slice.subarray(0, 8).equals(PNG_SIGNATURE)) return chunks;

    let offset = 8;
    while (offset + 12 <= slice.length) {
      const length = slice.readUInt32BE(offset);
      const type = slice.toString('ascii', offset + 4, offset + 8);
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd + 4 > slice.length || length > 1024 * 1024) break;
      if (type === 'IDAT' || type === 'IEND') break;

      const data = slice.subarray(dataStart, dataEnd);
      if (type === 'tEXt') {
        const nul = data.indexOf(0);
        if (nul > 0) {
          const key = data.toString('latin1', 0, nul);
          if (key === COMFY_PROMPT_KEY) {
            chunks[key] = data.toString('utf8', nul + 1);
          }
        }
      } else if (type === 'zTXt') {
        const nul = data.indexOf(0);
        if (nul > 0 && nul + 2 <= data.length && data[nul + 1] === 0) {
          const key = data.toString('latin1', 0, nul);
          if (key === COMFY_PROMPT_KEY) {
            try {
              chunks[key] = inflateSync(data.subarray(nul + 2), COMFY_INFLATE_LIMIT).toString(
                'utf8',
              );
            } catch {
              /* Ignore corrupt compressed chunk. */
            }
          }
        }
      } else if (type === 'iTXt') {
        const nul = data.indexOf(0);
        if (nul > 0 && nul + 3 <= data.length) {
          const key = data.toString('latin1', 0, nul);
          if (key === COMFY_PROMPT_KEY) {
            const compressed = data[nul + 1] === 1;
            const langEnd = data.indexOf(0, nul + 3);
            const translatedEnd = langEnd >= 0 ? data.indexOf(0, langEnd + 1) : -1;
            if (translatedEnd >= 0) {
              const rawText = data.subarray(translatedEnd + 1);
              try {
                chunks[key] = compressed
                  ? inflateSync(rawText, COMFY_INFLATE_LIMIT).toString('utf8')
                  : rawText.toString('utf8');
              } catch {
                /* Ignore corrupt iTXt chunk. */
              }
            }
          }
        }
      }

      offset = dataEnd + 4;
    }
  } catch {
    return chunks;
  } finally {
    closeSync(fd);
  }
  return chunks;
}

type ComfyPromptGraph = Record<
  string,
  { class_type?: unknown; inputs?: Record<string, unknown> } | undefined
>;

function readNodeRefId(value: unknown): string | null {
  if (!Array.isArray(value) || typeof value[0] !== 'string') return null;
  return value[0];
}

function readNodeText(graph: ComfyPromptGraph, nodeId: string | null, depth = 0): string | null {
  if (!nodeId || depth > 4) return null;
  const node = graph[nodeId];
  const inputs = node?.inputs;
  if (!inputs) return null;
  for (const field of ['text', 'prompt', 'string', 'positive', 't5xxl', 'clip_l']) {
    const val = inputs[field];
    if (typeof val === 'string' && val.trim()) return val.trim();
    const ref = readNodeRefId(val);
    if (ref) {
      const resolved = readNodeText(graph, ref, depth + 1);
      if (resolved) return resolved;
    }
  }
  return null;
}

/**
 * Extracts prompt, negative prompt, seed, and checkpoint/diffusion model from ComfyUI's
 * embedded `prompt` PNG chunk. Bounded header read only; returns null if none present.
 */
export function extractComfyPngMetadata(filePath: string): ComfyPngMetadata | null {
  const chunks = readPngTextChunks(filePath);
  return chunks.prompt ? parseComfyPromptGraph(chunks.prompt) : null;
}

/** Read prompt, negative prompt, seed and model from ComfyUI's API `prompt` graph text. */
export function parseComfyPromptGraph(promptText: string): ComfyPngMetadata | null {
  let graph: ComfyPromptGraph;
  try {
    const parsed = JSON.parse(promptText) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    graph = parsed as ComfyPromptGraph;
  } catch {
    return null;
  }

  let prompt: string | null = null;
  let negativePrompt: string | null = null;
  let seed: number | null = null;
  let model: string | null = null;

  const nodes = Object.values(graph);
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    const classType = typeof node.class_type === 'string' ? node.class_type : '';
    const inputs = node.inputs;
    if (!inputs || typeof inputs !== 'object') continue;

    if (seed === null) {
      const candidateSeed = inputs.seed ?? inputs.noise_seed;
      if (typeof candidateSeed === 'number' && Number.isFinite(candidateSeed)) {
        seed = candidateSeed;
      }
    }

    if (model === null) {
      const candidateModel = inputs.ckpt_name ?? inputs.unet_name ?? inputs.model_name;
      if (typeof candidateModel === 'string' && candidateModel.trim()) {
        model = candidateModel.trim();
      }
    }

    if (/sampler/i.test(classType) || 'positive' in inputs) {
      if (!prompt) prompt = readNodeText(graph, readNodeRefId(inputs.positive));
      if (!negativePrompt) negativePrompt = readNodeText(graph, readNodeRefId(inputs.negative));
    }
  }

  if (!prompt) {
    for (const node of nodes) {
      if (!node || typeof node !== 'object' || !node.inputs) continue;
      const classType = typeof node.class_type === 'string' ? node.class_type : '';
      if (/cliptext|text.?encode|prompt/i.test(classType)) {
        const text =
          typeof node.inputs.text === 'string'
            ? node.inputs.text.trim()
            : typeof node.inputs.t5xxl === 'string'
              ? node.inputs.t5xxl.trim()
              : '';
        if (text) {
          prompt = text;
          break;
        }
      }
    }
  }

  if (!prompt && !negativePrompt && seed === null && !model) return null;
  return { prompt, negativePrompt, seed, model };
}
