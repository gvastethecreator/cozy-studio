import {
  parseComfyModelCatalog,
  type ComfyModelCatalog,
  type ComfyModelCatalogFile,
} from '../comfyModels';
import {
  CUSTOM_PROVIDER_TASKS,
  PROVIDER_PRESET_ID_PATTERN,
  validateCustomProviderDescriptor,
  type ComfyWorkflowProviderDescriptor,
  type CustomProviderTask,
} from '../customProviders';
import { isRecord } from '../types';
import type { CodeExtensionWorkflowLabel } from './manifest';

// Provider presets (Extension API 1.4.0): a `.cozy-provider.json` file with a `preset` block,
// contributed statically by a code extension. Studio turns one into an ordinary `comfy-workflow`
// custom provider; the preset names its model files by catalog name and Studio copies the pins.

export { parseComfyModelCatalog };

/** Hardware profiles a preset belongs to, shown before any download. */
export const PROVIDER_PRESET_PROFILES = ['tiny', 'classic', 'quality', 'low-vram'] as const;
export type ProviderPresetProfile = (typeof PROVIDER_PRESET_PROFILES)[number];

export interface ProviderPresetMeta {
  id: string;
  /** Raised by the extension when the graph, the controls or the files change. */
  version: number;
  task: CustomProviderTask;
  profile: ProviderPresetProfile;
  /** Smallest GPU memory, in GB, the preset was measured to run in. Zero means unmeasured. */
  minVramGb: number;
  /** The main model's license, and whether it allows commercial use. */
  license: string;
  licenseUrl?: string;
  commercial: boolean;
}

/** A preset as Studio lists it: the manifest labels, the file's meta and the checked descriptor. */
export interface ProviderPresetListing {
  extensionId: string;
  extensionTitle: string;
  presetId: string;
  labels: { en: CodeExtensionWorkflowLabel; es?: CodeExtensionWorkflowLabel };
  /** Null when the file could not be read or checked; `issues` says why. */
  meta: ProviderPresetMeta | null;
  descriptor: Omit<ComfyWorkflowProviderDescriptor, 'id'> | null;
  issues: string[];
}

export type ProviderPresetParseResult =
  | {
      ok: true;
      meta: ProviderPresetMeta;
      /** The checked descriptor without an id; the model files carry the catalog pins. */
      descriptor: Omit<ComfyWorkflowProviderDescriptor, 'id'>;
      workflow: unknown;
    }
  | { ok: false; issues: string[] };

const PRESET_CHECK_ID = 'custom.preset-check';
const RESERVED_FIELDS = ['id', 'origin', 'preset', 'workflow'];

function readMeta(raw: unknown, presetId: string, issues: string[]): ProviderPresetMeta | null {
  if (!isRecord(raw)) {
    issues.push('preset needs id, version, task, profile, minVramGb, license and commercial');
    return null;
  }
  const { id, version, task, profile, minVramGb, license, licenseUrl, commercial } = raw;
  const before = issues.length;
  if (typeof id !== 'string' || !PROVIDER_PRESET_ID_PATTERN.test(id))
    issues.push('preset.id must be a lowercase name');
  else if (id !== presetId)
    issues.push(`preset.id ${id} does not match the manifest id ${presetId}`);
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
    issues.push('preset.version must be a positive whole number');
  if (!CUSTOM_PROVIDER_TASKS.includes(task as CustomProviderTask))
    issues.push(`preset.task must be ${CUSTOM_PROVIDER_TASKS.join(' or ')}`);
  if (!PROVIDER_PRESET_PROFILES.includes(profile as ProviderPresetProfile))
    issues.push(`preset.profile must be ${PROVIDER_PRESET_PROFILES.join(', ')}`);
  if (typeof minVramGb !== 'number' || !(minVramGb >= 0 && minVramGb <= 256))
    issues.push('preset.minVramGb must be 0 to 256');
  if (typeof license !== 'string' || !license.trim() || license.length > 80)
    issues.push('preset.license must be a short name');
  if (
    licenseUrl !== undefined &&
    !(typeof licenseUrl === 'string' && /^https:\/\//.test(licenseUrl))
  )
    issues.push('preset.licenseUrl must be an https link');
  if (typeof commercial !== 'boolean') issues.push('preset.commercial must be true or false');
  if (issues.length > before) return null;
  return {
    id: id as string,
    version: version as number,
    task: task as CustomProviderTask,
    profile: profile as ProviderPresetProfile,
    minVramGb: minVramGb as number,
    license: license as string,
    ...(typeof licenseUrl === 'string' ? { licenseUrl } : {}),
    commercial: commercial as boolean,
  };
}

/** Replaces the catalog names of each model file with the catalog's pinned entries. */
function resolveModelFiles(raw: unknown, catalog: ComfyModelCatalog | null, issues: string[]) {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    issues.push('modelFiles must be a list');
    return undefined;
  }
  const byName = new Map(catalog?.files.map((file) => [file.name.toLowerCase(), file]) ?? []);
  return raw.map((entry, index) => {
    if (!isRecord(entry) || !Array.isArray(entry.files)) return entry;
    const files = entry.files.map((name) => {
      const pinned: ComfyModelCatalogFile | undefined =
        typeof name === 'string' ? byName.get(name.toLowerCase()) : undefined;
      if (!pinned) {
        issues.push(
          `modelFiles[${index}]: ${String(name)} is not in the extension's model catalog`,
        );
        return { name };
      }
      if (pinned.directory !== entry.directory)
        issues.push(
          `modelFiles[${index}]: ${pinned.name} belongs in ${pinned.directory}, not ${String(entry.directory)}`,
        );
      const { directory: _directory, ...file } = pinned;
      return file;
    });
    return { ...entry, files };
  });
}

/**
 * Parses and checks a preset file against Studio's custom provider validator and the extension's
 * model catalog. It reads no other file and starts nothing.
 */
export function parseProviderPresetFile(
  value: unknown,
  presetId: string,
  catalog: ComfyModelCatalog | null,
): ProviderPresetParseResult {
  if (!isRecord(value)) return { ok: false, issues: ['the preset file must be a JSON object'] };
  const issues: string[] = [];
  const meta = readMeta(value.preset, presetId, issues);
  if (value.kind !== 'comfy-workflow') issues.push('a preset must be of kind comfy-workflow');
  if (value.workflow === undefined) issues.push('a preset needs its workflow');
  for (const field of ['id', 'origin'])
    if (value[field] !== undefined) issues.push(`a preset sets no ${field}; Studio assigns it`);
  const descriptor: Record<string, unknown> = Object.fromEntries(
    Object.entries(value).filter(([key]) => !RESERVED_FIELDS.includes(key)),
  );
  const modelFiles = resolveModelFiles(value.modelFiles, catalog, issues);
  if (modelFiles !== undefined) descriptor.modelFiles = modelFiles;
  if (issues.length > 0) return { ok: false, issues };
  const checked = validateCustomProviderDescriptor(
    { ...descriptor, id: PRESET_CHECK_ID },
    { workflow: value.workflow },
  );
  if (!checked.ok)
    return {
      ok: false,
      issues: checked.issues.map((issue) =>
        issue.field ? `${issue.field}: ${issue.message}` : issue.message,
      ),
    };
  if (checked.descriptor.kind !== 'comfy-workflow')
    return { ok: false, issues: ['a preset must be of kind comfy-workflow'] };
  if (!checked.descriptor.tasks.includes(meta!.task))
    return {
      ok: false,
      issues: [
        `preset.task ${meta!.task} does not match the workflow (${checked.descriptor.tasks.join(', ')})`,
      ],
    };
  const { id: _id, ...normalized } = checked.descriptor;
  return { ok: true, meta: meta!, descriptor: normalized, workflow: value.workflow };
}
