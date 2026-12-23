import type { GenerationProviderId } from './generationContracts';
import { isRecord, type ContentDuplicateNote } from './types';

const EXTERNAL_OUTPUT_SOURCE_REGISTRY_VERSION = 'external-output-sources/v1' as const;

export type ExternalOutputSourceStatus = 'detected' | 'registered' | 'missing' | 'blocked';

export interface ExternalOutputSourceCandidate {
  id: string;
  label: string;
  path: string;
  providerId: GenerationProviderId | null;
  status: ExternalOutputSourceStatus;
  reason: string;
  exists: boolean;
  isInsideStudioLibrary: boolean;
}

export interface RegisteredExternalOutputSource {
  id: string;
  label: string;
  path: string;
  providerId: GenerationProviderId | null;
  status: 'registered';
  createdAt: string;
  updatedAt: string;
}

export interface ExternalOutputSourceRegistry {
  schemaVersion: typeof EXTERNAL_OUTPUT_SOURCE_REGISTRY_VERSION;
  sources: RegisteredExternalOutputSource[];
}

/**
 * `desktop` is Comfy Desktop (the current app), `desktop-legacy` the older Electron ComfyUI
 * Desktop, `manual` the folder the user set in Settings.
 */
export type ComfyInstallFlavor =
  | 'desktop'
  | 'desktop-legacy'
  | 'portable'
  | 'git'
  | 'manual'
  | 'running';

export interface ComfyInstallCandidate {
  id: string;
  flavor: ComfyInstallFlavor;
  label: string;
  version?: string | null;
  root: string;
  outputDir: string | null;
  inputDir: string | null;
  outputIsShared?: boolean;
  /** The folder holding `checkpoints`, `vae` and the other model folders, when it exists. */
  modelsDir?: string | null;
  runningUrl?: string | null;
  /** The file or folder this install was found from. */
  foundIn?: string | null;
  /** Loopback ports this install is likely to serve on, best first. */
  portHints?: number[];
  outputSourceId: string;
  status: ExternalOutputSourceStatus;
}

/** What the user set by hand in Settings. A manual value wins over detection. */
export interface ComfyManualSettings {
  folder: string | null;
  serverUrl: string | null;
}

export interface ComfyServerReport {
  /** `not_checked` until a probe runs; `not_found` when no URL answered. */
  state: 'running' | 'not_found' | 'not_checked';
  /** The URL that answered, or the manual URL that did not. */
  url: string | null;
  version: string | null;
  source: 'manual' | 'detected' | null;
  checkedUrls: string[];
}

export interface ComfyConnectionReport {
  manual: ComfyManualSettings;
  /** Why the manual folder is not used, when it is set but fails the checks. */
  folderProblem: ComfyManualFolderProblem | null;
  server: ComfyServerReport;
}

export type ComfyManualFolderProblem =
  | 'folder_must_be_absolute'
  | 'folder_not_found'
  | 'folder_inside_studio_library'
  | 'folder_not_comfy';

export type ComfyManualSettingsProblem = ComfyManualFolderProblem | 'url_invalid';

export interface UpdateComfyManualSettingsInput {
  folder?: string | null;
  serverUrl?: string | null;
}

export interface ExternalOutputSourcesResponse {
  registry: ExternalOutputSourceRegistry;
  candidates: ExternalOutputSourceCandidate[];
  comfyInstalls?: ComfyInstallCandidate[];
  comfy?: ComfyConnectionReport;
}

export interface ExternalOutputSourceFile {
  relativePath: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: string | null;
  mimeType: string;
  alreadyImported?: boolean;
}

export interface ListExternalOutputSourceFilesResponse {
  files: ExternalOutputSourceFile[];
  skippedNonImageCount?: number;
  alreadyImportedCount?: number;
  /** The folder holds more images than the listing's limit. */
  hasMore?: boolean;
}

export interface RegisterExternalOutputSourceInput {
  label?: string | null;
  path?: string | null;
  providerId?: GenerationProviderId | null;
}

export interface ImportExternalOutputSourceInput {
  files?: string[];
  importAllNew?: boolean;
  workspaceId?: string | null;
  limit?: number;
}

/**
 * With `duplicateIn: 'trash'` the workspace's archived entry with these bytes was restored instead
 * of a copy; with `other_workspace` (or `workspace` when the policy imports anyway) the entry is
 * new and `duplicateOf` names the one that already held these bytes. The Settings duplicate import
 * policy (`duplicateImports`) chooses which of these happens.
 */
export interface ImportedExternalOutputAsset extends ContentDuplicateNote {
  sourceFile: string;
  catalogId: string;
  filePath: string;
  publicUrl: string;
}

export interface ImportExternalOutputSourceResult {
  sourceId: string;
  imported: ImportedExternalOutputAsset[];
  /**
   * `already_in_library`: the Library already holds these bytes; `duplicateOf` names the entry,
   * which is in the workspace unless `duplicateIn` is `other_workspace` (the policy skips those).
   */
  skipped: {
    sourceFile: string;
    reason: string;
    duplicateOf?: string;
    duplicateIn?: 'workspace' | 'other_workspace';
  }[];
  alreadyImportedCount?: number;
  /** Files skipped because their bytes are already a live entry (see `skipped[].duplicateIn`). */
  alreadyInLibraryCount?: number;
  /** importAllNew: new files left for a next request; at least this many when the listing was capped. */
  remainingCount?: number;
}

export function createDefaultExternalOutputSourceRegistry(): ExternalOutputSourceRegistry {
  return {
    schemaVersion: EXTERNAL_OUTPUT_SOURCE_REGISTRY_VERSION,
    sources: [],
  };
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function normalizeExternalOutputSourceRegistry(
  value: unknown,
): ExternalOutputSourceRegistry {
  if (!isRecord(value) || value.schemaVersion !== EXTERNAL_OUTPUT_SOURCE_REGISTRY_VERSION) {
    return createDefaultExternalOutputSourceRegistry();
  }

  const sources = Array.isArray(value.sources) ? value.sources : [];
  return {
    schemaVersion: EXTERNAL_OUTPUT_SOURCE_REGISTRY_VERSION,
    sources: sources.flatMap((source): RegisteredExternalOutputSource[] => {
      if (!isRecord(source)) return [];
      const id = cleanString(source.id);
      const label = cleanString(source.label);
      const sourcePath = cleanString(source.path);
      const createdAt = cleanString(source.createdAt);
      const updatedAt = cleanString(source.updatedAt);
      if (!id || !label || !sourcePath || !createdAt || !updatedAt) return [];

      return [
        {
          id,
          label,
          path: sourcePath,
          providerId: cleanString(source.providerId) as GenerationProviderId | null,
          status: 'registered',
          createdAt,
          updatedAt,
        },
      ];
    }),
  };
}

export function sanitizeRegisterExternalOutputSourceInput(
  value: unknown,
): Required<RegisterExternalOutputSourceInput> {
  if (!isRecord(value)) {
    return { label: null, path: null, providerId: null };
  }

  return {
    label: cleanString(value.label),
    path: cleanString(value.path),
    providerId: cleanString(value.providerId) as GenerationProviderId | null,
  };
}
