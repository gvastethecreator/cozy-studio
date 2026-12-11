/**
 * The workflow file of a `comfy-workflow` provider (ADR 0017, amendment): an API-format JSON, or
 * a PNG that ComfyUI saved. From a PNG Studio keeps only the API workflow and reads App Mode's
 * choices; it keeps nothing else of the editor graph. Shared so the browser reads the file and
 * the editor graph never leaves it.
 */

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** A text chunk may not expand past this, so a crafted PNG cannot exhaust memory. */
const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const WANTED_KEYS = new Set(['prompt', 'workflow']);

/** Web APIs this module uses. Shared code has no DOM types, so it asks the runtime. */
interface ByteReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(): Promise<void>;
}
interface WebRuntime {
  TextDecoder: new () => { decode(input: Uint8Array): string };
  DecompressionStream: new (format: 'deflate') => unknown;
  Blob: new (parts: Uint8Array[]) => {
    stream(): { pipeThrough(transform: unknown): { getReader(): ByteReader } };
  };
}
const web = globalThis as unknown as WebRuntime;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isPngFile(bytes: Uint8Array) {
  return bytes.length >= 8 && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

function latin1(bytes: Uint8Array) {
  let text = '';
  for (let index = 0; index < bytes.length; index += 0x8000)
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return text;
}

async function inflate(data: Uint8Array): Promise<Uint8Array | null> {
  try {
    const reader = new web.Blob([new Uint8Array(data)])
      .stream()
      .pipeThrough(new web.DecompressionStream('deflate'))
      .getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      size += value.length;
      if (size > MAX_TEXT_BYTES) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
    const out = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  } catch {
    return null;
  }
}

/** The `prompt` (API workflow) and `workflow` (editor graph) text chunks of a ComfyUI PNG. */
export async function readComfyPngText(
  bytes: Uint8Array,
): Promise<{ prompt: string | null; workflow: string | null }> {
  const found: { prompt: string | null; workflow: string | null } = {
    prompt: null,
    workflow: null,
  };
  if (!isPngFile(bytes)) return found;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const utf8 = new web.TextDecoder();
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = latin1(bytes.subarray(offset + 4, offset + 8));
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > bytes.length || type === 'IEND') break;
    offset = end + 4;
    if ((type !== 'tEXt' && type !== 'zTXt' && type !== 'iTXt') || length > MAX_TEXT_BYTES)
      continue;
    const data = bytes.subarray(start, end);
    const nul = data.indexOf(0);
    if (nul <= 0) continue;
    const key = latin1(data.subarray(0, nul));
    if (!WANTED_KEYS.has(key) || found[key as 'prompt' | 'workflow'] !== null) continue;
    let text: string | null = null;
    if (type === 'tEXt') text = latin1(data.subarray(nul + 1));
    else if (type === 'zTXt') {
      const raw = data[nul + 1] === 0 ? await inflate(data.subarray(nul + 2)) : null;
      text = raw ? latin1(raw) : null;
    } else {
      // iTXt: keyword, compression flag and method, language tag, translated keyword, text.
      const compressed = data[nul + 1] === 1;
      const languageEnd = data.indexOf(0, nul + 3);
      const translatedEnd = languageEnd >= 0 ? data.indexOf(0, languageEnd + 1) : -1;
      if (translatedEnd < 0) continue;
      const raw = compressed
        ? await inflate(data.subarray(translatedEnd + 1))
        : data.subarray(translatedEnd + 1);
      text = raw ? utf8.decode(raw) : null;
    }
    found[key as 'prompt' | 'workflow'] = text;
  }
  return found;
}

/** Input names that hold a credential, such as `api_key`, `openai_api_key` or `auth_token`. */
const SECRET_NAME =
  /(^|_)(api_?key|apikey|token|secret|password|passwd|credentials?|bearer|private_?key|access_?key)($|_)/;
/** Values in a known key format, wherever they sit. */
const SECRET_VALUE =
  /(sk-[A-Za-z0-9_-]{16,}|sk_(live|test)_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{30,}|hf_[A-Za-z0-9]{20,}|r8_[A-Za-z0-9]{20,}|gsk_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/;

export function isSecretInputName(name: string) {
  return SECRET_NAME.test(name.toLowerCase().replace(/-/g, '_'));
}

/**
 * Blanks text inputs whose name or value looks like a key. ComfyUI custom nodes keep keys in
 * plain inputs, and saved workflows carry them (ADR 0017, metadata leak rule).
 */
export function stripComfyWorkflowSecrets<T>(workflow: T): { workflow: T; stripped: number } {
  if (!isRecord(workflow)) return { workflow, stripped: 0 };
  let stripped = 0;
  const copy = JSON.parse(JSON.stringify(workflow)) as Record<string, unknown>;
  for (const node of Object.values(copy)) {
    if (!isRecord(node) || !isRecord(node.inputs)) continue;
    for (const [name, value] of Object.entries(node.inputs)) {
      if (typeof value !== 'string' || value === '') continue;
      if (isSecretInputName(name) || SECRET_VALUE.test(value)) {
        node.inputs[name] = '';
        stripped += 1;
      }
    }
  }
  return { workflow: copy as T, stripped };
}

/** What ComfyUI's App Mode marks in a workflow: inputs as `nodeId.inputName`, outputs as node ids. */
export interface ComfyAppData {
  inputs: string[];
  outputs: string[];
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

/**
 * The API node an App Mode id names: the id itself, or the longest prefix of it that is a node
 * of the API workflow (widget ids start with their node id). Null when none matches.
 */
function resolveNodeId(raw: unknown, nodes: Record<string, unknown>): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) raw = String(raw);
  if (typeof raw !== 'string' || !raw || raw.length > 200) return null;
  if (isRecord(nodes[raw])) return raw;
  const parts = raw.split(/[:/]/);
  for (let count = parts.length - 1; count > 0; count -= 1) {
    const candidate = parts.slice(0, count).join(':');
    if (isRecord(nodes[candidate])) return candidate;
  }
  return null;
}

/**
 * Reads App Mode's `extra.linearData` from an editor graph, checked against the API workflow.
 * The format is internal to the ComfyUI frontend and has changed once, so every entry is checked
 * and anything unreadable is dropped. Null when nothing usable is left.
 */
export function readComfyAppData(
  editorWorkflow: unknown,
  apiWorkflow: unknown,
): ComfyAppData | null {
  const graph = parseJson(editorWorkflow);
  const nodes = parseJson(apiWorkflow);
  if (!isRecord(graph) || !isRecord(nodes) || !isRecord(graph.extra)) return null;
  const linear = graph.extra.linearData;
  if (!isRecord(linear)) return null;
  const inputs: string[] = [];
  for (const entry of Array.isArray(linear.inputs) ? linear.inputs.slice(0, 64) : []) {
    const tuple = Array.isArray(entry) ? entry : isRecord(entry) ? [entry.nodeId, entry.name] : [];
    const nodeId = resolveNodeId(tuple[0], nodes);
    const node = nodeId ? nodes[nodeId] : null;
    if (!nodeId || !isRecord(node) || !isRecord(node.inputs)) continue;
    // The name is the second item; a widget id can also end with it.
    const names = [tuple[1], typeof tuple[0] === 'string' ? tuple[0].split(/[:/]/).pop() : null];
    const name = names.find(
      (candidate): candidate is string =>
        typeof candidate === 'string' &&
        /^[A-Za-z0-9_]{1,64}$/.test(candidate) &&
        ['string', 'number', 'boolean'].includes(
          typeof (node.inputs as Record<string, unknown>)[candidate],
        ),
    );
    const ref = name ? `${nodeId}.${name}` : null;
    if (ref && !inputs.includes(ref)) inputs.push(ref);
  }
  const outputs: string[] = [];
  for (const raw of Array.isArray(linear.outputs) ? linear.outputs.slice(0, 64) : []) {
    const nodeId = resolveNodeId(raw, nodes);
    if (nodeId && !outputs.includes(nodeId)) outputs.push(nodeId);
  }
  return inputs.length || outputs.length ? { inputs, outputs } : null;
}

export type ComfyWorkflowFileResult =
  | { ok: true; workflow: unknown; app: ComfyAppData | null; stripped: number }
  | { ok: false; reason: 'not_workflow' | 'editor_only' | 'png_without_workflow' };

/**
 * Reads a chosen workflow file: an API JSON, or a ComfyUI PNG. Returns the API workflow with key
 * values blanked, and App Mode's choices when the file has them.
 */
export async function readComfyWorkflowFile(bytes: Uint8Array): Promise<ComfyWorkflowFileResult> {
  let workflow: unknown;
  let app: ComfyAppData | null = null;
  if (isPngFile(bytes)) {
    const text = await readComfyPngText(bytes);
    workflow = parseJson(text.prompt);
    if (!isRecord(workflow)) return { ok: false, reason: 'png_without_workflow' };
    app = readComfyAppData(text.workflow, workflow);
  } else {
    workflow = parseJson(new web.TextDecoder().decode(bytes));
    if (!isRecord(workflow)) return { ok: false, reason: 'not_workflow' };
    if (Array.isArray(workflow.nodes)) return { ok: false, reason: 'editor_only' };
  }
  const clean = stripComfyWorkflowSecrets(workflow);
  return { ok: true, workflow: clean.workflow, app, stripped: clean.stripped };
}
