import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import type {
  CozyRecipeInput,
  CozyRecipeReference,
  CozyRecipeStyle,
  CozyRecipeWorkflow,
} from '../../../packages/shared/src/cozyRecipe';
import type { LibraryOrganization } from '../../../packages/shared/src/catalogCollections';
import { isRecord, type Job } from '../../../packages/shared/src/types';
import { jobImageMetadata } from './providers/jobImageMetadata';
import { readJobWildcards } from './wildcards/applyWildcards';
import type { JobCatalogContext } from './workerCatalogContext';

/** A reference larger than this is left out of the recipe instead of being hashed. */
const MAX_REFERENCE_HASH_BYTES = 64 * 1024 * 1024;
const MAX_REFERENCES = 32;

export interface RecipeContext {
  workspaceName: string | null;
  /** Installed style pack versions, by pack id. */
  packVersions: Readonly<Record<string, string>>;
  /** The enabled workflow extension that owns the job's recipe id, if one does (ADR 0019). */
  workflow: CozyRecipeWorkflow | null;
}

export type ResolveRecipeContext = (
  job: Job,
  catalogContext: JobCatalogContext,
) => Promise<RecipeContext>;

export const emptyRecipeContext: ResolveRecipeContext = async () => ({
  workspaceName: null,
  packVersions: {},
  workflow: null,
});

/**
 * Production context: the workspace name from SQLite, pack versions from installed extensions and
 * the workflow extension that owns the job's recipe id.
 */
export function createRecipeContextResolver(deps: {
  getWorkspaceName: (workspaceId: string) => string | null;
  listStylePackVersions: () => Promise<Record<string, string>>;
  findWorkflow: (recipeId: string) => Promise<{
    extensionId: string;
    version: string;
    enabled: boolean;
    workflow: { paramsVersion: number };
  } | null>;
}): ResolveRecipeContext {
  return async (job, catalogContext) => {
    const recipeId = job.sourceSpec?.recipeId;
    const listing = recipeId ? await deps.findWorkflow(recipeId).catch(() => null) : null;
    return {
      workspaceName: deps.getWorkspaceName(catalogContext.workspaceId),
      packVersions: await deps.listStylePackVersions(),
      workflow: listing?.enabled
        ? {
            extensionId: listing.extensionId,
            version: listing.version,
            paramsVersion: listing.workflow.paramsVersion,
          }
        : null,
    };
  };
}

function readString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Style layers from the Create draft, its compiled layers, or a single preset id. */
export function recipeStyles(
  params: Record<string, unknown> | null | undefined,
  stylePresetId: string | null | undefined,
  packVersions: Readonly<Record<string, string>>,
): CozyRecipeStyle[] {
  const style = (
    presetId: string | null,
    packId: string | null,
    fields: Partial<CozyRecipeStyle> = {},
  ): CozyRecipeStyle | null =>
    presetId
      ? {
          presetId,
          packId,
          packVersion: packId ? (packVersions[packId] ?? null) : null,
          presetName: fields.presetName ?? null,
          strength: fields.strength ?? null,
          enabled: fields.enabled ?? true,
          avoidRulesMode: fields.avoidRulesMode ?? null,
          fieldControls: fields.fieldControls ?? null,
        }
      : null;
  const fromList = (
    value: unknown,
    read: (item: Record<string, unknown>) => CozyRecipeStyle | null,
  ) =>
    Array.isArray(value)
      ? value
          .filter(isRecord)
          .map(read)
          .filter((item): item is CozyRecipeStyle => item !== null)
      : [];
  const common = (item: Record<string, unknown>) => ({
    strength: readNumber(item.strength),
    enabled: item.enabled !== false,
    avoidRulesMode: readString(item.avoidRulesMode),
    fieldControls: isRecord(item.fieldControls)
      ? (item.fieldControls as CozyRecipeStyle['fieldControls'])
      : null,
  });
  const drafted = fromList(params?.selectedStyleDraft, (slot) => {
    const preset = isRecord(slot.preset) ? slot.preset : {};
    return style(readString(preset.id), readString(slot.packId), {
      ...common(slot),
      presetName: readString(preset.displayName) ?? readString(preset.name),
    });
  });
  if (drafted.length) return drafted;
  const layered = fromList(params?.selectedStyles, (layer) =>
    style(readString(layer.presetId), readString(layer.packId), {
      ...common(layer),
      presetName: readString(layer.presetName),
    }),
  );
  if (layered.length) return layered;
  const single = style(readString(stylePresetId), null, {
    presetName: readString(params?.presetName),
  });
  return single ? [single] : [];
}

function decodeDataUrl(value: string) {
  const match = /^data:[^;,]*;base64,(.*)$/s.exec(value);
  return match ? Buffer.from(match[1], 'base64') : null;
}

/** Content hashes of the job's references; their paths, names and bytes stay out. */
export function hashJobReferences(job: Pick<Job, 'sourceSpec'>): CozyRecipeReference[] {
  const references: CozyRecipeReference[] = [];
  for (const asset of job.sourceSpec?.assets ?? []) {
    if (references.length >= MAX_REFERENCES) break;
    let bytes: Buffer | null = null;
    try {
      if (asset.localPath && statSync(asset.localPath).size <= MAX_REFERENCE_HASH_BYTES)
        bytes = readFileSync(asset.localPath);
      else if (asset.dataUrl) bytes = decodeDataUrl(asset.dataUrl);
    } catch {
      bytes = null; // A moved reference is left out; the image still gets its recipe.
    }
    if (!bytes?.length || bytes.length > MAX_REFERENCE_HASH_BYTES) continue;
    references.push({
      role: asset.role,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
    });
  }
  return references;
}

/** The `cozy` v2 recipe of one finished job output (ADR 0015). */
export function buildJobRecipe(
  job: Job,
  input: {
    prompt: string;
    negativePrompt: string | null;
    aspectRatio: string | null;
    imageSize: string | null;
    recipeId: string | null;
    batchId: string | null;
    generatedAt: string;
    libraryId: string | null;
    organization?: LibraryOrganization;
    context: RecipeContext;
    /** The preview's Model Attachment, once it is in the Model Store (ADR 0023). */
    modelSha256?: string | null;
  },
): CozyRecipeInput {
  const provider = jobImageMetadata(job);
  const spec = job.sourceSpec;
  const params = spec?.recipeParams ?? null;
  // With wildcards, the job holds the resolved text; the recipe keeps the template as `prompt`.
  const wildcards = readJobWildcards(spec);
  return {
    provider: job.providerId ?? spec?.providerId ?? null,
    model: provider.model,
    reportedImageModel: provider.reportedImageModel ?? null,
    prompt: wildcards?.template ?? input.prompt,
    providerPrompt: provider.prompt,
    negativePrompt: wildcards?.negativeTemplate ?? input.negativePrompt,
    recipeId: input.recipeId,
    controls: params ?? {},
    // A workflow's presetId can select a layout, not a Studio style.
    styles: recipeStyles(
      params,
      !input.recipeId || input.recipeId === 'styles'
        ? (readString(params?.presetId) ?? spec?.stylePresetId)
        : spec?.stylePresetId,
      input.context.packVersions,
    ),
    aspectRatio: input.aspectRatio,
    imageSize: input.imageSize,
    background: spec?.output.background ?? null,
    references: hashJobReferences(job),
    seed: readNumber(params?.seed),
    settings: job.execution
      ? {
          executionModel: job.execution.model,
          reasoningEffort: job.execution.reasoningEffort,
          ...(job.execution.serviceTier ? { serviceTier: job.execution.serviceTier } : {}),
        }
      : {},
    workspace: input.context.workspaceName,
    tags: input.organization?.tags ?? [],
    collections: input.organization?.collection ? [input.organization.collection] : [],
    batchId: input.batchId,
    generatedAt: input.generatedAt,
    libraryId: input.libraryId,
    workflow: input.context.workflow,
    ...(input.modelSha256 && { modelFile: { format: 'glb' as const, sha256: input.modelSha256 } }),
    ...(wildcards && {
      resolvedPrompt: input.prompt,
      wildcards: {
        seed: wildcards.seed,
        mode: wildcards.mode,
        index: wildcards.index,
        picks: wildcards.picks,
        ...(wildcards.fields && { fields: wildcards.fields }),
        ...(wildcards.negativePicks && { negativePicks: wildcards.negativePicks }),
      },
    }),
  };
}
