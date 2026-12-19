/**
 * Proves that a file is a self-contained GLB that Studio can keep (ADR 0023 D3). It reads the
 * container and its JSON only; geometry is the viewer's job.
 */

export const MODEL_MAX_BYTES = 256 * 1024 * 1024;
const JSON_MAX_BYTES = 32 * 1024 * 1024;
const MAX_ITEMS = 4096;
const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
// Studio ships no Draco, meshopt or Basis decoder, so those files are refused (owner, 2026-12-19).
const ALLOWED_REQUIRED = new Set([
  'KHR_mesh_quantization',
  'KHR_texture_transform',
  'KHR_texture_webp',
  'EXT_texture_webp',
]);

export type GlbRejection =
  | 'not_glb'
  | 'not_self_contained'
  | 'out_of_bounds'
  | 'unsupported_extension'
  | 'too_large';

export interface GlbStats {
  meshes: number;
  triangles: number;
  materials: number;
  textures: number;
  /** Union of the POSITION accessor bounds, before node transforms. */
  bounds: { min: number[]; max: number[] } | null;
}

export type GlbCheck =
  | { ok: true; stats: GlbStats }
  | { ok: false; reason: GlbRejection; message: string };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): Json[] =>
  Array.isArray(value) ? value.map((item) => (isObject(item) ? item : {})) : [];
const count = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) ? value : -1;

function refuse(reason: GlbRejection, message: string): GlbCheck {
  return { ok: false, reason, message };
}

export function checkGlb(bytes: Uint8Array): GlbCheck {
  if (bytes.length > MODEL_MAX_BYTES) return refuse('too_large', 'The model is over 256 MiB.');
  if (bytes.length < 20) return refuse('not_glb', 'The file is too short to be a GLB.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== 2)
    return refuse('not_glb', 'The file is not a glTF 2.0 binary (GLB).');
  if (view.getUint32(8, true) !== bytes.length)
    return refuse('not_glb', 'The GLB header length does not match the file size.');

  let json: Json | null = null;
  let binLength: number | null = null;
  for (let offset = 12, index = 0; offset < bytes.length; index++) {
    if (offset + 8 > bytes.length) return refuse('not_glb', 'A GLB chunk header is cut off.');
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + length > bytes.length) return refuse('not_glb', 'A GLB chunk runs past the file.');
    if (index === 0) {
      if (type !== CHUNK_JSON) return refuse('not_glb', 'The first GLB chunk is not JSON.');
      if (length > JSON_MAX_BYTES) return refuse('too_large', 'The model JSON is over 32 MiB.');
      try {
        const parsed: unknown = JSON.parse(
          new TextDecoder().decode(bytes.subarray(start, start + length)),
        );
        if (!isObject(parsed)) throw new Error('not an object');
        json = parsed;
      } catch {
        return refuse('not_glb', 'The GLB JSON chunk cannot be read.');
      }
    } else if (index === 1 && type === CHUNK_BIN) {
      binLength = length;
    }
    offset = start + length;
  }
  if (!json) return refuse('not_glb', 'The GLB has no JSON chunk.');
  if (!isObject(json.asset) || json.asset.version !== '2.0')
    return refuse('not_glb', 'The model is not glTF 2.0.');

  for (const name of Array.isArray(json.extensionsRequired) ? json.extensionsRequired : []) {
    if (
      typeof name !== 'string' ||
      !(ALLOWED_REQUIRED.has(name) || name.startsWith('KHR_materials_'))
    )
      return refuse(
        'unsupported_extension',
        `The model needs ${String(name)}, which Studio cannot open. Export it without mesh or texture compression.`,
      );
  }

  const buffers = list(json.buffers);
  const images = list(json.images);
  const meshes = list(json.meshes);
  const materials = list(json.materials);
  if ([meshes, materials, images].some((items) => items.length > MAX_ITEMS))
    return refuse('too_large', 'The model has more than 4096 meshes, materials or images.');
  if (
    buffers.some((buffer) => buffer.uri !== undefined) ||
    images.some((image) => image.uri !== undefined)
  )
    return refuse('not_self_contained', 'The model points to files outside the GLB.');
  if (buffers.length > 1)
    return refuse('not_self_contained', 'The model has more than one buffer.');
  if (images.some((image) => count(image.bufferView) < 0))
    return refuse('not_self_contained', 'A model image is not stored inside the GLB.');
  const bufferLength = buffers.length ? count(buffers[0]!.byteLength) : 0;
  if (bufferLength < 0 || bufferLength > (binLength ?? 0))
    return refuse('out_of_bounds', 'The model buffer is longer than its binary chunk.');
  const views = list(json.bufferViews);
  for (const bufferView of views) {
    const offset = bufferView.byteOffset === undefined ? 0 : count(bufferView.byteOffset);
    const length = count(bufferView.byteLength);
    if (
      count(bufferView.buffer) !== 0 ||
      offset < 0 ||
      length < 0 ||
      offset + length > bufferLength
    )
      return refuse('out_of_bounds', 'A model buffer view lies outside its buffer.');
  }
  if (images.some((image) => count(image.bufferView) >= views.length))
    return refuse('out_of_bounds', 'A model image names a missing buffer view.');

  return { ok: true, stats: readStats(json, meshes, materials) };
}

function readStats(json: Json, meshes: Json[], materials: Json[]): GlbStats {
  const accessors = list(json.accessors);
  let triangles = 0;
  let min: number[] | null = null;
  let max: number[] | null = null;
  for (const mesh of meshes) {
    for (const primitive of list(mesh.primitives)) {
      const mode = primitive.mode === undefined ? 4 : primitive.mode;
      const attributes = isObject(primitive.attributes) ? primitive.attributes : {};
      const position = accessors[count(attributes.POSITION)];
      const indices = accessors[count(primitive.indices)];
      const vertices = count((indices ?? position)?.count);
      if (vertices > 0 && mode === 4) triangles += Math.floor(vertices / 3);
      else if (vertices > 2 && (mode === 5 || mode === 6)) triangles += vertices - 2;
      const low = position?.min;
      const high = position?.max;
      if (Array.isArray(low) && Array.isArray(high) && low.length === 3 && high.length === 3) {
        min = min ? min.map((value, axis) => Math.min(value, Number(low[axis]))) : low.map(Number);
        max = max
          ? max.map((value, axis) => Math.max(value, Number(high[axis])))
          : high.map(Number);
      }
    }
  }
  return {
    meshes: meshes.length,
    triangles,
    materials: materials.length,
    textures: list(json.textures).length,
    bounds: min && max ? { min, max } : null,
  };
}
