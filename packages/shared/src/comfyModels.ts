/**
 * Model files of a ComfyUI workflow provider (ADR 0017, amendment of 2026-12-11): what each loader
 * input needs, the pinned catalog a preset resolves them from, and the check against the files a
 * ComfyUI server lists. No paths and no downloads here: the server lists file names per models
 * folder (`GET /models/{folder}`), and Studio compares names.
 */

/** A ComfyUI models folder, such as `checkpoints`, `diffusion_models` or `vae`. */
const DIRECTORY_PATTERN = /^[a-z0-9_]{1,40}$/;
/** A plain file name: no folder part. ComfyUI lists sorted or linked files with a subfolder. */
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,199}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
/** Hosts a pinned file may come from (downloads only come from these). */
const DOWNLOAD_HOSTS = ['huggingface.co'];
const DOWNLOAD_HOST_SUFFIX = '.hf.co';
export const COMFY_MAX_MODEL_REQUIREMENTS = 8;
export const COMFY_MAX_MODEL_ALTERNATIVES = 6;
const MAX_CATALOG_FILES = 200;

/** One model file: its name, and the pin when Studio knows where it comes from. */
export interface ComfyModelFile {
  name: string;
  /** Bytes. */
  size?: number;
  sha256?: string;
  /** An `https://huggingface.co/...` link to the pinned file. */
  url?: string;
  license?: string;
  licenseUrl?: string;
  /** False for a non-commercial license. */
  commercial?: boolean;
}

/**
 * The model file a loader input needs. `files` lists the accepted files in order of preference:
 * Studio uses the first one the server lists and writes the listed name, subfolder included, into
 * the input. `offer` names the file Studio suggests when none is present.
 */
export interface ComfyModelRequirement {
  /** `nodeId.inputName` of the loader input, such as `4.ckpt_name`. */
  ref: string;
  directory: string;
  files: ComfyModelFile[];
  offer?: string;
}

/** A pinned file of an extension's model catalog (`modelSets`). */
export interface ComfyModelCatalogFile extends ComfyModelFile {
  directory: string;
  size: number;
  sha256: string;
  url: string;
  license: string;
  commercial: boolean;
}

export interface ComfyModelCatalog {
  schemaVersion: 1;
  files: ComfyModelCatalogFile[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isComfyModelDirectory(value: unknown): value is string {
  return typeof value === 'string' && DIRECTORY_PATTERN.test(value);
}

export function isComfyModelFileName(value: unknown): value is string {
  return typeof value === 'string' && FILE_NAME_PATTERN.test(value) && !value.includes('..');
}

/** An `https:` link on an allowed download host, without user info. */
export function isAllowedModelUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const Url = (
      globalThis as unknown as {
        URL: new (input: string) => {
          protocol: string;
          hostname: string;
          username: string;
          password: string;
        };
      }
    ).URL;
    const url = new Url(value);
    const host = url.hostname.toLowerCase();
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (DOWNLOAD_HOSTS.includes(host) || host.endsWith(DOWNLOAD_HOST_SUFFIX))
    );
  } catch {
    return false;
  }
}

/** Checks the optional pin fields of a model file; returns a message or null. */
function checkPin(file: Record<string, unknown>): string | null {
  if (
    file.size !== undefined &&
    !(typeof file.size === 'number' && Number.isSafeInteger(file.size) && file.size > 0)
  )
    return 'size must be a positive whole number of bytes';
  if (
    file.sha256 !== undefined &&
    !(typeof file.sha256 === 'string' && SHA256_PATTERN.test(file.sha256))
  )
    return 'sha256 must be 64 lowercase hex digits';
  if (file.url !== undefined && !isAllowedModelUrl(file.url))
    return 'url must be an https link on huggingface.co';
  if (
    file.license !== undefined &&
    !(typeof file.license === 'string' && file.license.trim() && file.license.length <= 80)
  )
    return 'license must be a short name';
  if (
    file.licenseUrl !== undefined &&
    !(typeof file.licenseUrl === 'string' && /^https:\/\//.test(file.licenseUrl))
  )
    return 'licenseUrl must be an https link';
  if (file.commercial !== undefined && typeof file.commercial !== 'boolean')
    return 'commercial must be true or false';
  return null;
}

function cleanFile(file: Record<string, unknown>): ComfyModelFile {
  const keys = ['name', 'size', 'sha256', 'url', 'license', 'licenseUrl', 'commercial'] as const;
  const clean: Record<string, unknown> = {};
  for (const key of keys) if (file[key] !== undefined) clean[key] = file[key];
  return clean as unknown as ComfyModelFile;
}

/**
 * Parses a descriptor's model requirements. `workflow`, when given, must hold a text value at
 * each `ref`; `taken` holds the refs the node map and the controls already set.
 */
export function readComfyModelRequirements(
  raw: unknown,
  options: { workflow?: unknown; taken?: ReadonlySet<string> } = {},
): { requirements: ComfyModelRequirement[]; issues: { field: string; message: string }[] } {
  const issues: { field: string; message: string }[] = [];
  if (raw === undefined || raw === null) return { requirements: [], issues };
  if (!Array.isArray(raw) || raw.length > COMFY_MAX_MODEL_REQUIREMENTS) {
    issues.push({
      field: 'modelFiles',
      message: `List up to ${COMFY_MAX_MODEL_REQUIREMENTS} model files.`,
    });
    return { requirements: [], issues };
  }
  const refs = new Set<string>();
  const requirements: ComfyModelRequirement[] = [];
  raw.forEach((entry, index) => {
    const field = `modelFiles.${index}`;
    const fail = (message: string) => issues.push({ field, message });
    if (!isRecord(entry)) return fail('Each model file needs ref, directory and files.');
    const { directory, files, offer } = entry;
    const ref = typeof entry.ref === 'string' ? entry.ref : '';
    const match = /^([A-Za-z0-9:_-]{1,64})\.([A-Za-z0-9_]{1,64})$/.exec(ref);
    if (!match) return fail('Use node.input, such as 4.ckpt_name.');
    if (refs.has(ref) || options.taken?.has(ref))
      return fail(`${ref} is already set by Studio or another input.`);
    if (options.workflow !== undefined) {
      const node = isRecord(options.workflow) ? options.workflow[match[1]!] : undefined;
      const value = isRecord(node) && isRecord(node.inputs) ? node.inputs[match[2]!] : undefined;
      if (typeof value !== 'string')
        return fail(`${ref} is not a file name input of the workflow.`);
    }
    if (!isComfyModelDirectory(directory))
      return fail('directory must be a ComfyUI models folder, such as checkpoints.');
    if (!Array.isArray(files) || files.length === 0 || files.length > COMFY_MAX_MODEL_ALTERNATIVES)
      return fail(`List 1 to ${COMFY_MAX_MODEL_ALTERNATIVES} accepted files.`);
    const names = new Set<string>();
    const parsed: ComfyModelFile[] = [];
    for (const file of files) {
      if (!isRecord(file) || !isComfyModelFileName(file.name))
        return fail('Each file needs a plain file name.');
      const lower = file.name.toLowerCase();
      if (names.has(lower)) return fail(`${file.name} is listed twice.`);
      const pin = checkPin(file);
      if (pin) return fail(`${file.name}: ${pin}.`);
      names.add(lower);
      parsed.push(cleanFile(file));
    }
    if (offer !== undefined && !(typeof offer === 'string' && names.has(offer.toLowerCase())))
      return fail('offer must name one of the files.');
    refs.add(ref);
    requirements.push({
      ref,
      directory,
      files: parsed,
      ...(typeof offer === 'string' ? { offer } : {}),
    });
  });
  return { requirements, issues };
}

/** Parses an extension's `modelSets` catalog: every file pinned by URL, size and SHA-256. */
export function parseComfyModelCatalog(
  value: unknown,
): { ok: true; catalog: ComfyModelCatalog } | { ok: false; issues: string[] } {
  if (!isRecord(value) || value.schemaVersion !== 1 || !Array.isArray(value.files))
    return { ok: false, issues: ['the model catalog needs schemaVersion 1 and a files list'] };
  if (value.files.length > MAX_CATALOG_FILES)
    return { ok: false, issues: [`the model catalog lists more than ${MAX_CATALOG_FILES} files`] };
  const issues: string[] = [];
  const seen = new Set<string>();
  const files: ComfyModelCatalogFile[] = [];
  value.files.forEach((file, index) => {
    const at = `files[${index}]`;
    if (!isRecord(file) || !isComfyModelFileName(file.name)) {
      issues.push(`${at} needs a plain file name`);
      return;
    }
    const key = file.name.toLowerCase();
    if (seen.has(key)) issues.push(`${at}: ${file.name} is listed twice`);
    seen.add(key);
    if (!isComfyModelDirectory(file.directory))
      issues.push(`${at}.directory must be a models folder`);
    for (const required of ['size', 'sha256', 'url', 'license', 'commercial'])
      if (file[required] === undefined) issues.push(`${at}.${required} is required`);
    const pin = checkPin(file);
    if (pin) issues.push(`${at}: ${pin}`);
    files.push({
      ...(cleanFile(file) as ComfyModelCatalogFile),
      directory: file.directory as string,
    });
  });
  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, catalog: { schemaVersion: 1, files } };
}

/** The file name without the subfolder ComfyUI puts before sorted or linked files. */
export function comfyModelBaseName(listed: string) {
  const parts = listed.split(/[\\/]/);
  return parts[parts.length - 1] ?? listed;
}

export interface ComfyModelCheckEntry {
  ref: string;
  directory: string;
  state: 'present' | 'missing';
  /** The name as the server lists it (with its subfolder); null when missing. */
  listedName: string | null;
  /** The file in use when present, else the offered file. */
  file: ComfyModelFile;
}

/**
 * Matches each requirement against the server's lists, by file name and ignoring subfolders.
 * `listed` maps a models folder to the names the server returns; a folder Studio could not read
 * counts as empty.
 */
export function checkComfyModelRequirements(
  requirements: readonly ComfyModelRequirement[],
  listed: ReadonlyMap<string, readonly string[]>,
): ComfyModelCheckEntry[] {
  return requirements.map((requirement) => {
    const names = listed.get(requirement.directory) ?? [];
    for (const file of requirement.files) {
      const wanted = file.name.toLowerCase();
      const listedName = names.find((name) => comfyModelBaseName(name).toLowerCase() === wanted);
      if (listedName)
        return {
          ref: requirement.ref,
          directory: requirement.directory,
          state: 'present' as const,
          listedName,
          file,
        };
    }
    const offered =
      requirement.files.find((file) => file.name === requirement.offer) ?? requirement.files[0]!;
    return {
      ref: requirement.ref,
      directory: requirement.directory,
      state: 'missing' as const,
      listedName: null,
      file: offered,
    };
  });
}

/** "2 model files missing: a (checkpoints), b (vae)." for a job error or a test result. */
export function describeMissingComfyModels(entries: readonly ComfyModelCheckEntry[]) {
  const missing = entries.filter((entry) => entry.state === 'missing');
  if (missing.length === 0) return null;
  const list = missing.map((entry) => `${entry.file.name} (${entry.directory})`).join(', ');
  return `${missing.length} model ${missing.length === 1 ? 'file' : 'files'} missing on ComfyUI: ${list}.`;
}
