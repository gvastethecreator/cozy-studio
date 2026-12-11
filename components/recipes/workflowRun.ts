// One image call from a step-based workflow (Parallax, Layers) through the normal job pipeline.
// The result also lands in the Library. Returns the first image at the source size.
import type { GenerationProviderId } from '../../packages/shared/src';
import type { RegisteredRecipeId } from '../../lib/recipeIds';
import type { ImageGenerationConfig } from '../../types';
import { closestAspectRatio } from './depth/depthField';
import { loadRgba, rgbaToPngDataUrl, type RgbaImage } from './depth/depthImage';

export interface WorkflowImage {
  name: string;
  image: RgbaImage;
  /**
   * The saved file the pixels came from, unedited: a Catalog Entry or an Input Store file. The call
   * sends this file instead of a new PNG, so the provider reads the original and nothing is copied.
   */
  file?: WorkflowImageFile | null;
}

export interface WorkflowImageFile {
  localPath?: string;
  sourceUrl?: string;
}

/** The saved file behind an attachment, when it has one; inline images have none. */
export function workflowImageFile(
  attachment: { localPath?: string; sourceUrl?: string } | null | undefined,
): WorkflowImageFile | null {
  const localPath = attachment?.localPath?.trim();
  const sourceUrl = attachment?.sourceUrl?.trim();
  return localPath || sourceUrl
    ? { ...(localPath && { localPath }), ...(sourceUrl && { sourceUrl }) }
    : null;
}

export async function runWorkflowImageCall(input: {
  recipeId: RegisteredRecipeId;
  config: ImageGenerationConfig;
  workspaceId: string;
  providerId: GenerationProviderId;
  /** The image the edit starts from. Its size sets the output ratio and the returned size. */
  source: WorkflowImage;
  prompt: string;
  params: Record<string, unknown>;
  /** Extra images after the source, in order; their roles come from the workflow. */
  references?: readonly WorkflowImage[];
  /** White marks the area to change. */
  mask?: WorkflowImage;
  outputBackground?: ImageGenerationConfig['outputBackground'];
  signal: AbortSignal;
}) {
  const { runLocalGeneration } = await import('../../services/localGenerationRun');
  const stamp = Date.now();
  const { width, height } = input.source.image;
  // A mask is drawn on the working-size pixels, so a masked call sends those pixels to match it.
  const sourceFile = input.mask ? null : (input.source.file ?? null);
  const result = await runLocalGeneration({
    workspaceId: input.workspaceId,
    providerId: input.providerId,
    signal: input.signal,
    // Source, references and mask all travel as attachments: an `inputImage` would drop the
    // references. The workflow's attachment roles make the first one the input.
    config: {
      ...input.config,
      prompt: input.prompt,
      negativePrompt: '',
      recipeId: input.recipeId,
      recipeParams: input.params,
      batchCount: 1,
      outputMimeType: 'image/png',
      outputBackground: input.outputBackground,
      aspectRatio: closestAspectRatio(width, height),
      attachments: [
        {
          id: `${input.recipeId}-source-${stamp}`,
          name: input.source.name,
          dataUrl: sourceFile
            ? (sourceFile.sourceUrl ?? sourceFile.localPath!)
            : rgbaToPngDataUrl(input.source.image),
          ...sourceFile,
          strength: 1,
        },
        ...(input.references ?? []).map((reference, index) => ({
          id: `${input.recipeId}-ref-${stamp}-${index}`,
          name: reference.name,
          dataUrl: rgbaToPngDataUrl(reference.image),
          strength: 1,
        })),
        ...(input.mask
          ? [
              {
                id: `mask-${input.recipeId}-${stamp}`,
                name: input.mask.name,
                dataUrl: rgbaToPngDataUrl(input.mask.image),
                strength: 1,
              },
            ]
          : []),
      ],
    },
  });
  const image = result.images[0];
  if (!image) throw new Error('The provider returned no image.');
  return loadRgba(image.src, { width, height });
}
