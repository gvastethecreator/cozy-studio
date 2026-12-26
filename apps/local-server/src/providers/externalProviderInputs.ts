import {
  createCompiledProviderInput,
  createGenerationTaskSpec,
  createProviderSessionContract,
  composeGenerationQualityPromptSections,
  type CompiledProviderInput,
  type GenerationOutputContract,
  type GenerationProviderId,
  type GenerationTaskAssetRef,
  type GenerationTaskKind,
  type GenerationTaskSpec,
} from '../../../../packages/shared/src/generationContracts';
import {
  isRecipeProviderDirectives,
  serializeRecipeProviderDirectives,
} from '../../../../packages/shared/src/recipeProviderDirectives';
import { getProviderManifest } from '../../../../packages/shared/src/providers/registry';
import { isRecord } from '../../../../packages/shared/src/types';
import { buildStylesDirectives } from '../../../../lib/recipeModules/styles';
import type { GenerationProviderJob } from './types';
import type { GoogleImageExecutionOptions } from '../../../../packages/shared/src/types';

/** Built-in hosted image providers, and `custom.<slug>` providers of kind `openai-images`. */
export type HostedImageApiProviderId =
  | `${string}/${string}`
  | 'google'
  | 'neon'
  | 'fal'
  | 'openai'
  | 'replicate'
  | `custom.${string}`;

export interface ProviderAssetInputRef {
  role: GenerationTaskAssetRef['role'];
  name: string;
  catalogId: string | null;
  localPath: string | null;
  sourceUrl: string | null;
  strength: number | null;
  hasInlineData: boolean;
}

export interface HostedImageApiCompiledPayload {
  apiFamily:
    | 'neon_image'
    | 'google_image'
    | 'fal_image'
    | 'openai_image'
    | 'replicate_image'
    | 'extension';
  model: string | null;
  googleOptions?: GoogleImageExecutionOptions;
  prompt: string;
  negativePrompt: string | null;
  output: GenerationOutputContract;
  assets: ProviderAssetInputRef[];
  metadata: {
    recipeId: string | null;
    stylePresetId: string | null;
    sourceProviderId: GenerationProviderId | null;
    qualityPresetId: string | null;
    hasQualityIntent: boolean;
    hasRecipeProviderDirectives: boolean;
  };
}

export interface ComfyWorkflowCompiledPayload {
  workflowPreset: GenerationTaskKind;
  model: string | null;
  prompt: string;
  negativePrompt: string | null;
  output: GenerationOutputContract;
  assets: ProviderAssetInputRef[];
  metadata: {
    recipeId: string | null;
    stylePresetId: string | null;
    sourceProviderId: GenerationProviderId | null;
    qualityPresetId: string | null;
    hasQualityIntent: boolean;
    hasRecipeProviderDirectives: boolean;
  };
}

export type HostedImageApiCompiledInput = CompiledProviderInput<HostedImageApiCompiledPayload>;
export type ComfyWorkflowCompiledInput = CompiledProviderInput<ComfyWorkflowCompiledPayload>;

export const GOOGLE_IMAGE_API_SESSION_CONTRACT = createProviderSessionContract({
  id: 'google-image-api-v1',
  providerId: 'google',
  stableInstructions: [
    'Use the backend Google image adapter for hosted image generation.',
    'Read Provider Secrets from backend configuration only.',
    'Do not serialize API keys or user secrets into compiled provider inputs.',
    'Upload local assets through an adapter-managed asset step before API execution.',
  ],
  outputRules: ['Return imported Local Assets and Catalog Entries through the standard job flow.'],
});

const FAL_IMAGE_API_SESSION_CONTRACT = createProviderSessionContract({
  id: 'fal-image-api-v1',
  providerId: 'fal',
  stableInstructions: [
    'Use the backend fal.ai adapter for hosted image generation.',
    'Read Provider Secrets from backend configuration only.',
    'Do not serialize API keys or user secrets into compiled provider inputs.',
    'Upload local assets through an adapter-managed asset step before API execution.',
  ],
  outputRules: ['Return imported Local Assets and Catalog Entries through the standard job flow.'],
});

const OPENAI_IMAGE_API_SESSION_CONTRACT = createProviderSessionContract({
  id: 'openai-image-api-v1',
  providerId: 'openai',
  stableInstructions: [
    'Use the backend OpenAI Images API adapter for hosted image generation.',
    'Read Provider Secrets from backend configuration only.',
    'Do not serialize API keys or user secrets into compiled provider inputs.',
  ],
  outputRules: ['Return imported Local Assets and Catalog Entries through the standard job flow.'],
});

const REPLICATE_IMAGE_API_SESSION_CONTRACT = createProviderSessionContract({
  id: 'replicate-image-api-v1',
  providerId: 'replicate',
  stableInstructions: [
    'Use the backend Replicate adapter for hosted image generation.',
    'Read Provider Secrets from backend configuration only.',
    'Do not serialize API keys or user secrets into compiled provider inputs.',
  ],
  outputRules: ['Return imported Local Assets and Catalog Entries through the standard job flow.'],
});

const COMFY_WORKFLOW_SESSION_CONTRACT = createProviderSessionContract({
  id: 'comfy-workflow-v1',
  providerId: 'comfy',
  stableInstructions: [
    'Use the backend ComfyUI adapter for local workflow execution.',
    'Resolve workflow templates and node mappings inside the adapter.',
    'Do not serialize provider endpoints or local runtime credentials into compiled provider inputs.',
    'Import resulting files into the Studio Library before catalog operations.',
  ],
  outputRules: ['Return imported Local Assets and Catalog Entries through the standard job flow.'],
});

export function compileGoogleImageApiInput(
  job: GenerationProviderJob,
): HostedImageApiCompiledInput {
  return compileHostedImageApiInput({
    job,
    providerId: 'google',
    apiFamily: 'google_image',
    contract: GOOGLE_IMAGE_API_SESSION_CONTRACT,
  });
}

export function compileFalImageApiInput(job: GenerationProviderJob): HostedImageApiCompiledInput {
  return compileHostedImageApiInput({
    job,
    providerId: 'fal',
    apiFamily: 'fal_image',
    contract: FAL_IMAGE_API_SESSION_CONTRACT,
  });
}

export function compileOpenaiImageApiInput(
  job: GenerationProviderJob,
): HostedImageApiCompiledInput {
  return compileHostedImageApiInput({
    job,
    providerId: 'openai',
    apiFamily: 'openai_image',
    contract: OPENAI_IMAGE_API_SESSION_CONTRACT,
  });
}

const CUSTOM_OPENAI_IMAGES_SESSION_CONTRACT = createProviderSessionContract({
  id: 'custom-openai-images-v1',
  providerId: 'custom',
  stableInstructions: [
    'Use the backend custom provider executor for its OpenAI-compatible Images endpoint.',
    'Read Provider Secrets from the Studio secret store only.',
    'Do not serialize API keys or user secrets into compiled provider inputs.',
  ],
  outputRules: ['Return imported Local Assets and Catalog Entries through the standard job flow.'],
});

export function compileExtensionProviderInput(
  job: GenerationProviderJob,
): HostedImageApiCompiledInput {
  const providerId = job.providerId ?? job.sourceSpec?.providerId;
  if (!providerId?.includes('/')) throw new Error('Expected an extension provider.');
  return compileHostedImageApiInput({
    job,
    providerId: providerId as `${string}/${string}`,
    apiFamily: 'extension',
    contract: createProviderSessionContract({
      id: 'extension-image-v1',
      providerId,
      stableInstructions: ['Only use the approved provider and its credential broker.'],
      outputRules: [
        job.sourceSpec?.task === 'model_generate'
          ? 'Return one static preview and its self-contained GLB to Studio.'
          : 'Return one static image to Studio.',
      ],
    }),
  });
}

/** Compiles a job for a custom `openai-images` provider (ADR 0017, level 2). */
export function compileCustomOpenaiImagesInput(
  job: GenerationProviderJob,
): HostedImageApiCompiledInput {
  const providerId = job.providerId ?? job.sourceSpec?.providerId;
  if (!providerId?.startsWith('custom.'))
    throw new Error(`Custom provider compiler received provider "${providerId ?? 'null'}".`);
  return compileHostedImageApiInput({
    job,
    providerId: providerId as `custom.${string}`,
    apiFamily: 'openai_image',
    contract: CUSTOM_OPENAI_IMAGES_SESSION_CONTRACT,
  });
}

/** Compiles a job for a custom `comfy-workflow` provider (ADR 0017, level 2). */
export function compileCustomComfyWorkflowInput(
  job: GenerationProviderJob,
): ComfyWorkflowCompiledInput {
  const providerId = job.providerId ?? job.sourceSpec?.providerId;
  if (!providerId?.startsWith('custom.'))
    throw new Error(`Custom provider compiler received provider "${providerId ?? 'null'}".`);
  return compileComfyWorkflowInput(job, providerId as `custom.${string}`);
}

export function compileReplicateImageApiInput(
  job: GenerationProviderJob,
): HostedImageApiCompiledInput {
  return compileHostedImageApiInput({
    job,
    providerId: 'replicate',
    apiFamily: 'replicate_image',
    contract: REPLICATE_IMAGE_API_SESSION_CONTRACT,
  });
}

export function compileComfyWorkflowInput(
  job: GenerationProviderJob,
  providerId: 'comfy' | `custom.${string}` = 'comfy',
): ComfyWorkflowCompiledInput {
  const sourceSpec = resolveSourceSpec(job, providerId);
  // A workflow's text encoder reads the prompt as image text, so what is written for chat image
  // models stays out. A model would paint "checkerboard" or "variation 2 of 4" literally.
  // Custom workflows with a mapped seed vary it per job and keep it across retries.
  const prompt =
    sourceSpec.task === 'model_generate'
      ? sourceSpec.prompt
      : buildProviderPrompt(sourceSpec, { quality: false, variation: false });
  const payload: ComfyWorkflowCompiledPayload = {
    workflowPreset: sourceSpec.task,
    model: job.execution?.model ?? null,
    prompt,
    negativePrompt: sourceSpec.negativePrompt,
    output: sourceSpec.output,
    assets: summarizeAssets(sourceSpec.assets),
    metadata: createProviderPayloadMetadata(sourceSpec),
  };

  return createCompiledProviderInput({
    providerId,
    contract: COMFY_WORKFLOW_SESSION_CONTRACT,
    sourceSpec,
    payloadKind: 'comfy_workflow',
    payload,
    estimatedPromptChars: estimatePromptChars(payload),
  });
}

export function compileHostedImageApiInput({
  job,
  providerId,
  apiFamily,
  contract,
}: {
  job: GenerationProviderJob;
  providerId: HostedImageApiProviderId;
  apiFamily: HostedImageApiCompiledPayload['apiFamily'];
  contract: typeof GOOGLE_IMAGE_API_SESSION_CONTRACT;
}): HostedImageApiCompiledInput {
  const sourceSpec = resolveSourceSpec(job, providerId);
  const prompt =
    sourceSpec.task === 'model_generate'
      ? sourceSpec.prompt
      : buildProviderPrompt(sourceSpec, {
          describeArtists:
            getProviderManifest(providerId)?.facts.styleTransfer === 'artist_descriptions',
        });
  // Images endpoints take a single prompt for both generation and edits.
  const inlineAvoid = apiFamily === 'openai_image' && sourceSpec.negativePrompt;
  const payload: HostedImageApiCompiledPayload = {
    apiFamily,
    model: job.execution?.model ?? null,
    ...(providerId === 'google' && job.execution?.providerOptions?.google
      ? { googleOptions: job.execution.providerOptions.google }
      : {}),
    prompt: inlineAvoid ? `${prompt}\n\nAvoid: ${inlineAvoid}` : prompt,
    negativePrompt: inlineAvoid ? null : sourceSpec.negativePrompt,
    output: sourceSpec.output,
    assets: summarizeAssets(sourceSpec.assets),
    metadata: createProviderPayloadMetadata(sourceSpec),
  };

  return createCompiledProviderInput({
    providerId,
    contract,
    sourceSpec,
    payloadKind: 'api_request',
    payload,
    estimatedPromptChars: estimatePromptChars(payload),
  });
}

function resolveSourceSpec(
  job: GenerationProviderJob,
  providerId: GenerationProviderId,
): GenerationTaskSpec {
  return (
    job.sourceSpec ??
    createGenerationTaskSpec({
      id: job.id,
      task: 'image_generate',
      providerId,
      prompt: job.prompt,
    })
  );
}

function summarizeAssets(assets: GenerationTaskAssetRef[]): ProviderAssetInputRef[] {
  return assets.map((asset) => ({
    role: asset.role,
    name: asset.name,
    catalogId: asset.catalogId ?? null,
    localPath: asset.localPath ?? null,
    sourceUrl: asset.sourceUrl ?? null,
    strength: asset.strength ?? null,
    hasInlineData: Boolean(asset.dataUrl),
  }));
}

function createProviderPayloadMetadata(sourceSpec: GenerationTaskSpec) {
  return {
    recipeId: sourceSpec.recipeId,
    stylePresetId: sourceSpec.stylePresetId,
    sourceProviderId: sourceSpec.providerId,
    qualityPresetId: sourceSpec.quality?.qualityPresetId ?? null,
    hasQualityIntent: Boolean(sourceSpec.quality),
    hasRecipeProviderDirectives: isRecipeProviderDirectives(
      sourceSpec.metadata.recipeProviderDirectives,
    ),
  };
}

function buildProviderPrompt(
  sourceSpec: GenerationTaskSpec,
  { quality = true, variation = true, describeArtists = false } = {},
) {
  let recipeProviderDirectives = sourceSpec.metadata.recipeProviderDirectives;
  const params = sourceSpec.recipeParams;
  if (
    describeArtists &&
    sourceSpec.recipeId === 'styles' &&
    params &&
    isRecord(params.describedStyle)
  ) {
    const fields = params.describedStyle;
    recipeProviderDirectives =
      sourceSpec.metadata.describedStyleDirectives ?? buildStylesDirectives(params, fields);
    // Legacy styles also carry the palette in the quality section.
    if (
      sourceSpec.quality &&
      typeof fields.colorTone === 'string' &&
      sourceSpec.quality.color === params.colorTone
    )
      sourceSpec = { ...sourceSpec, quality: { ...sourceSpec.quality, color: fields.colorTone } };
  }
  const variationBrief =
    variation && typeof sourceSpec.metadata.variationBrief === 'string'
      ? sourceSpec.metadata.variationBrief.trim()
      : '';
  const sections = [sourceSpec.prompt];
  const qualitySections = quality ? composeGenerationQualityPromptSections(sourceSpec) : [];

  if (qualitySections.length > 0) {
    sections.push('', ...qualitySections);
  }

  if (!isRecipeProviderDirectives(recipeProviderDirectives)) {
    if (variationBrief) {
      sections.push('', 'Variation brief:', variationBrief);
    }

    return sections.join('\n');
  }

  sections.push(
    '',
    'Recipe directives:',
    serializeRecipeProviderDirectives(recipeProviderDirectives),
  );

  if (variationBrief) {
    sections.push('', 'Variation brief:', variationBrief);
  }

  return sections.join('\n');
}

function estimatePromptChars({
  prompt,
  negativePrompt,
}: Pick<HostedImageApiCompiledPayload, 'prompt' | 'negativePrompt'>) {
  return prompt.length + (negativePrompt?.length ?? 0);
}
