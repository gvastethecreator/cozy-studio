import { missingEditMessage } from '../../../../../packages/shared/src/jobBatches';
import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { Effect } from 'effect';
import {
  providerOperation,
  providerPromise,
  providerBody,
  type ProviderEffect,
  type ProviderSleep,
} from '../providerEffect';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import type { GenerationTaskKind } from '../../../../../packages/shared/src/index';
import { resolveOutputFidelity } from '../../../../../packages/shared/src/generationContracts';
import {
  DEFAULT_GOOGLE_IMAGE_MODEL,
  GOOGLE_IMAGE_MODELS,
  GOOGLE_MAX_REFERENCE_IMAGES,
  GOOGLE_NANO_BANANA_3_MODEL,
  isGoogleImageModel,
  isGoogleImageSizeSupported,
  normalizeGoogleImageSizeTier,
  type GoogleImageModel,
  type GoogleImageSize,
} from '../../../../../packages/shared/src/googleImageContract';
import { readGoogleOAuthConfig } from '../../auth/googleOAuthConfig';
import {
  getUsableAccessToken,
  invalidateStoredAccessToken,
  readGoogleApiKey,
} from '../../auth/tokens';
import type { TurnResult } from '../../codex/turn';
import { resolveLibraryPath } from '../../library';
import type {
  ExternalProviderExecutionContext,
  ExternalProviderExecutor,
} from '../externalProvider';
import type {
  HostedImageApiCompiledPayload,
  ProviderAssetInputRef,
} from '../externalProviderInputs';
import {
  fetchExternalProviderWithRetry,
  findFirstInlineImageData,
  isRecord,
  readResponseTextLimited,
  responseSnippet,
  storeInlineImageResult,
  storeInlineImageResults,
  type ExternalProviderFetch,
  type InlineImageData,
} from '../externalProviderResults';
import { resolveGoogleApiBase } from './googleApiBase';
import { uploadGoogleInteractionFile } from './googleFilesApi';
import { SubscriptionHttpError } from '../subscriptionHttpError';
import { ProviderExecutionUncertainError } from '../../workerErrors';

export { resolveGoogleApiBase };

type ReadLocalFile = (path: string) => Uint8Array;

export interface GoogleImageExecutorDependencies {
  env?: Record<string, string | undefined>;
  fetch?: ExternalProviderFetch;
  resolveLibraryPath?: typeof resolveLibraryPath;
  mkdir?: typeof mkdirSync;
  writeFile?: typeof writeFileSync;
  readFile?: ReadLocalFile;
  now?: () => number;
  sleep?: ProviderSleep;
  maxAttempts?: number;
  retryDelayMs?: number;
  getAccessToken?: (env: Record<string, string | undefined>) => Promise<string>;
  invalidateAccessToken?: (message: string) => void;
}

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 750;
// https://ai.google.dev/gemini-api/docs/file-input-methods#inline-data
const MAX_GENERATE_CONTENT_BYTES = 100_000_000;
const MAX_INPUT_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_INTERACTION_IMAGE_BYTES = 128 * 1024 * 1024;
const MAX_INTERACTION_INPUT_BYTES = 256 * 1024 * 1024;
const INTERACTIONS_API_REVISION = '2026-05-20';
const MAX_INTERACTIONS_INLINE_BYTES = 20_000_000;
const MAX_INTERACTIONS_RESPONSE_BYTES = 512 * 1024 * 1024;
const INTERACTIONS_INPUT_FORMATS = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const INTERACTION_ID = /^[A-Za-z0-9._~=-]{1,512}$/;

function isGoogleInteractionId(value: unknown): value is string {
  return typeof value === 'string' && INTERACTION_ID.test(value);
}

const MIME_BY_EXTENSION: Record<string, string> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function asGooglePayload(value: unknown): HostedImageApiCompiledPayload {
  if (!isRecord(value) || value.apiFamily !== 'google_image' || typeof value.prompt !== 'string') {
    throw new Error('Compiled Google Provider Input payload is invalid.');
  }
  const options = value.googleOptions;
  if (
    options !== undefined &&
    (!isRecord(options) ||
      (options.operation !== undefined &&
        options.operation !== 'upscale' &&
        options.operation !== 'svg_layering') ||
      (options.thinkingLevel !== undefined &&
        !['minimal', 'medium', 'high'].some((level) => level === options.thinkingLevel)) ||
      (options.previousInteractionId !== undefined &&
        !isGoogleInteractionId(options.previousInteractionId)))
  ) {
    throw new Error('Compiled Google image execution options are invalid.');
  }

  return value as unknown as HostedImageApiCompiledPayload;
}

function inferMimeType(filePath: string) {
  return MIME_BY_EXTENSION[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

export function createGooglePromptText(payload: HostedImageApiCompiledPayload) {
  return payload.negativePrompt
    ? `${payload.prompt}\n\nAvoid: ${payload.negativePrompt}`
    : payload.prompt;
}

function createGoogleAssetPart(
  asset: ProviderAssetInputRef,
  readFile: ReadLocalFile,
  maxBytes = MAX_INPUT_IMAGE_BYTES,
) {
  if (asset.sourceUrl) {
    throw new Error(
      `Google image asset "${asset.name}" must be imported as a localPath asset before execution.`,
    );
  }

  if (asset.hasInlineData && !asset.localPath) {
    throw new Error(
      `Google inline asset "${asset.name}" is not available in the compact Provider Input; import it as a localPath asset before execution.`,
    );
  }

  if (!asset.localPath) return null;

  const bytes = Buffer.from(readFile(asset.localPath));
  if (bytes.byteLength > maxBytes) {
    throw new Error(
      `Google image asset "${asset.name}" exceeded the ${maxBytes / (1024 * 1024)} MB limit.`,
    );
  }
  return {
    inlineData: {
      mimeType: inferMimeType(asset.localPath),
      data: bytes.toString('base64'),
    },
  };
}

function assertGoogleRequestBodySupportsTask(
  task: GenerationTaskKind,
  payload: HostedImageApiCompiledPayload,
  provider = 'Google',
) {
  if (
    task === 'image_edit' &&
    !payload.assets.some((asset) => asset.role === 'input' || asset.role === 'external_output')
  ) {
    throw new Error(missingEditMessage(provider));
  }
}

function createGoogleTranscriptDiagnostics(
  payload: HostedImageApiCompiledPayload,
  requestBody: Record<string, unknown>,
) {
  const contents = Array.isArray(requestBody.contents) ? requestBody.contents : [];
  const firstTurn = isRecord(contents[0]) ? contents[0] : null;
  const parts = Array.isArray(firstTurn?.parts) ? firstTurn.parts : [];
  const interactionParts = Array.isArray(requestBody.input) ? requestBody.input : [];
  const uploadedImagePartCount = interactionParts.filter(
    (part) => isRecord(part) && part.type === 'image' && typeof part.uri === 'string',
  ).length;
  return {
    assetCount: payload.assets.length,
    assetRoles: payload.assets.map((asset) => asset.role).sort(),
    inlineImagePartCount:
      parts.filter((part) => isRecord(part) && isRecord(part.inlineData)).length +
      interactionParts.filter(
        (part) => isRecord(part) && part.type === 'image' && typeof part.data === 'string',
      ).length,
    ...(uploadedImagePartCount ? { uploadedImagePartCount } : {}),
    requestFieldNames: Object.keys(requestBody).sort(),
  };
}

function normalizeGoogleImageSize(
  value: string | null,
  model: GoogleImageModel,
): GoogleImageSize | null {
  const tier = normalizeGoogleImageSizeTier(value);
  if (tier) {
    if (!isGoogleImageSizeSupported(model, tier)) {
      throw new Error(`Google image model "${model}" does not support ${tier} output.`);
    }
    return tier;
  }
  const normalized = value?.trim().toUpperCase() ?? '';
  const dimensions = normalized.match(/^(\d+)X(\d+)$/);
  if (!dimensions) return null;
  const largest = Math.max(Number(dimensions[1]), Number(dimensions[2]));
  const requested: GoogleImageSize =
    largest <= 512
      ? '512px'
      : largest <= 1536
        ? '1K'
        : largest <= 3072
          ? '2K'
          : model === GOOGLE_NANO_BANANA_3_MODEL && largest > 6144
            ? '8K'
            : '4K';
  return isGoogleImageSizeSupported(model, requested) ? requested : '1K';
}

function missingImageError(json: unknown): Error | null {
  if (!isRecord(json)) return null;
  const feedback = isRecord(json.promptFeedback) ? json.promptFeedback : null;
  if (feedback && typeof feedback.blockReason === 'string' && feedback.blockReason) {
    const prefix = 'Google blocked the request (';
    return withServerText(
      new Error(`${prefix}${feedback.blockReason}).`),
      serverText('job.googleBlocked', {
        detailStart: prefix.length,
        detailEnd: prefix.length + feedback.blockReason.length,
      }),
    );
  }
  const candidates = Array.isArray(json.candidates) ? json.candidates : [];
  const first = isRecord(candidates[0]) ? candidates[0] : null;
  const content = isRecord(first?.content) ? first.content : null;
  const parts = Array.isArray(content?.parts) ? content.parts : [];
  const textReply = parts
    .flatMap((part) => (isRecord(part) && typeof part.text === 'string' ? [part.text.trim()] : []))
    .filter(Boolean)
    .join(' ')
    .slice(0, 240);
  if (textReply) {
    const prefix = 'Google returned text without an image: ';
    return withServerText(
      new Error(`${prefix}${textReply}`),
      serverText('job.googleText', { detailStart: prefix.length }),
    );
  }
  if (first && typeof first.finishReason === 'string' && first.finishReason !== 'STOP') {
    const prefix = 'Google did not return an image (finishReason: ';
    return withServerText(
      new Error(`${prefix}${first.finishReason}).`),
      serverText('job.googleReason', {
        detailStart: prefix.length,
        detailEnd: prefix.length + first.finishReason.length,
      }),
    );
  }
  return null;
}

function googleInlineSizeError() {
  return withServerText(
    new Error('Google image request exceeds 100 MB. Use fewer or smaller images.'),
    serverText('job.googleInlineSize'),
  );
}

export function createGoogleRequestBody(
  payload: HostedImageApiCompiledPayload,
  task: GenerationTaskKind,
  readFile: ReadLocalFile,
  model: GoogleImageModel,
) {
  return createGeminiContentBody(
    payload,
    task,
    readFile,
    normalizeGoogleImageSize(payload.output.imageSize, model),
    ['IMAGE'],
  );
}

export function createGeminiContentBody(
  payload: HostedImageApiCompiledPayload,
  task: GenerationTaskKind,
  readFile: ReadLocalFile,
  imageSize: string | null,
  responseModalities: string[],
  provider = 'Google',
  limit = { bytes: MAX_GENERATE_CONTENT_BYTES, error: googleInlineSizeError },
) {
  assertGoogleRequestBodySupportsTask(task, payload, provider);

  let encodedBytes = 0;
  const readInput = (path: string) => {
    const bytes = readFile(path);
    // Each input is padded separately. Even an exact fit leaves no room for the JSON.
    encodedBytes += 4 * Math.ceil(bytes.byteLength / 3);
    if (encodedBytes >= limit.bytes) throw limit.error();
    return bytes;
  };

  const assetParts = payload.assets.map((asset) => ({
    part: createGoogleAssetPart(asset, readInput),
    role: asset.role,
    strength: asset.strength,
  }));

  const inlineParts = assetParts
    .filter(
      (
        entry,
      ): entry is {
        part: { inlineData: { mimeType: string; data: string } };
        role: ProviderAssetInputRef['role'];
        strength: number | null;
      } => entry.part !== null,
    )
    .sort((a, b) => {
      const order: Record<string, number> = {
        input: 0,
        external_output: 0,
        mask: 1,
        control: 2,
        reference: 3,
      };
      return (order[a.role] ?? 4) - (order[b.role] ?? 4);
    })
    .map((entry) => entry.part);

  const editInstruction =
    task === 'image_edit'
      ? ' Edit the input image following the instructions above. Preserve the original composition, subject identity, and overall structure while applying the requested changes.'
      : '';

  const promptText = createGooglePromptText(payload) + editInstruction;
  const promptPart = { text: promptText };
  const parts = task === 'image_edit' ? [...inlineParts, promptPart] : [promptPart, ...inlineParts];

  const aspectRatio = payload.output.aspectRatio?.trim() || null;
  const imageConfig: Record<string, string> = {
    ...(aspectRatio ? { aspectRatio } : {}),
    ...(imageSize ? { imageSize } : {}),
  };

  return {
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    generationConfig: {
      responseModalities,
      ...(Object.keys(imageConfig).length > 0 ? { imageConfig } : {}),
    },
  };
}

interface InteractionImagePart {
  type: 'image';
  mime_type: string;
  data: string;
  annotations?: [{ type: 'image_metadata'; reference_type: 'base_image' | 'mask' }];
}

type InteractionInputPart = InteractionImagePart | { type: 'text'; text: string };

const INTERACTIONS_ASSET_ROLE_ORDER: Record<ProviderAssetInputRef['role'], number> = {
  input: 0,
  external_output: 0,
  mask: 1,
  control: 2,
  reference: 3,
};

function isBaseImageRole(role: ProviderAssetInputRef['role']) {
  return role === 'input' || role === 'external_output';
}

async function validateInteractionMask(base: InteractionImagePart, mask: InteractionImagePart) {
  if (mask.mime_type !== 'image/png') {
    throw withServerText(
      new Error('Nano Banana 3 hard-mask editing requires a lossless PNG mask.'),
      serverText('job.googleMask'),
    );
  }
  const { authoringSharp } = await import('../../sharpAuthoringAdapter');
  const baseImage = authoringSharp(Buffer.from(base.data, 'base64'));
  const baseMetadata = await baseImage.metadata();
  if (baseMetadata.hasAlpha) {
    const alphaPixels = await baseImage.clone().extractChannel('alpha').raw().toBuffer();
    if (alphaPixels.some((value) => value < 255)) {
      throw withServerText(
        new Error(
          'Nano Banana 3 hard-mask editing requires an opaque base image (transparent alpha pixels are not supported). Flatten the background first or run a prompt-guided edit without a mask.',
        ),
        serverText('job.googleOpaque'),
      );
    }
  }
  const maskImage = authoringSharp(Buffer.from(mask.data, 'base64'));
  const maskMetadata = await maskImage.metadata();
  const swap = [5, 6, 7, 8].includes(baseMetadata.orientation ?? 1);
  const width = swap ? baseMetadata.height : baseMetadata.width;
  const height = swap ? baseMetadata.width : baseMetadata.height;
  if (
    maskMetadata.format !== 'png' ||
    maskMetadata.width !== width ||
    maskMetadata.height !== height
  ) {
    throw withServerText(
      new Error(
        'Nano Banana 3 hard-mask editing requires a PNG mask matching the oriented base image dimensions.',
      ),
      serverText('job.googleDimensions'),
    );
  }
  // The 2K budget is measured in 32 px patches, not by the longest edge.
  const patches = Math.ceil(width / 32) * Math.ceil(height / 32);
  if (
    width * height < 512 * 512 ||
    patches > 4096 ||
    Math.max(width, height) > 8 * Math.min(width, height)
  )
    throw withServerText(
      new Error('Resize the base image to 512×512–2K (up to 8:1) or edit without a mask.'),
      serverText('job.googleMaskSize'),
    );
  const pixels = await maskImage.removeAlpha().toColourspace('b-w').raw().toBuffer();
  if (!pixels.some((value) => value > 127)) {
    throw withServerText(
      new Error('Nano Banana 3 hard-mask editing requires at least one white editable pixel.'),
      serverText('job.googleEditable'),
    );
  }
}

async function validateUpscaleInput(
  image: InteractionImagePart,
  imageSize: GoogleImageSize | null,
) {
  const { authoringSharp } = await import('../../sharpAuthoringAdapter');
  const { width, height } = await authoringSharp(Buffer.from(image.data, 'base64')).metadata();
  const shortest = Math.min(width, height);
  const longest = Math.max(width, height);
  if (shortest < 16 || longest > 16384 || longest / shortest > 8 || width * height > 8192 * 8192) {
    throw withServerText(
      new Error(
        'Nano Banana 3 upscale input must be 16–16384 px per side, at most 8192x8192 total pixels, and within a 1:8–8:1 ratio.',
      ),
      serverText('job.googleUpscale'),
    );
  }
  const patches = Math.ceil(width / 32) * Math.ceil(height / 32);
  if (imageSize === '8K' && patches <= 2048 && longest < 4096) {
    throw withServerText(
      new Error(
        'Nano Banana 3 direct 8K upsampling requires a 2K-tier input; upscale to 2K first.',
      ),
      serverText('job.googleDirect'),
    );
  }
}

/** Native Nano Banana 3 uses Interactions, not generateContent. */
export async function createGoogleInteractionsRequestBody(
  payload: HostedImageApiCompiledPayload,
  task: GenerationTaskKind,
  readFile: ReadLocalFile,
  model: GoogleImageModel,
) {
  const operation = payload.googleOptions?.operation;
  const previousInteractionId = payload.googleOptions?.previousInteractionId;
  const isUpscale = operation === 'upscale';
  const isSvg = operation === 'svg_layering';
  if (isSvg && previousInteractionId)
    throw withServerText(
      new Error('Nano Banana 3 SVG layering does not support previous interactions.'),
      serverText('job.googleSvg'),
    );
  if (!isUpscale && !previousInteractionId) assertGoogleRequestBodySupportsTask(task, payload);
  if (payload.assets.length > GOOGLE_MAX_REFERENCE_IMAGES) {
    throw withServerText(
      new Error('Nano Banana 3 accepts at most 14 image inputs.'),
      serverText('job.googleInputs'),
    );
  }
  let inputBytes = 0;
  const assets = payload.assets.map((asset) => {
    const part = createGoogleAssetPart(asset, readFile, MAX_INTERACTION_IMAGE_BYTES);
    if (!part) {
      throw new Error(`Nano Banana 3 image asset "${asset.name}" is missing its local file.`);
    }
    if (!INTERACTIONS_INPUT_FORMATS.has(part.inlineData.mimeType)) {
      throw new Error(`Nano Banana 3 image asset "${asset.name}" has an unsupported image format.`);
    }
    if (!part.inlineData.data) {
      throw new Error(`Nano Banana 3 image asset "${asset.name}" is empty.`);
    }
    inputBytes +=
      (part.inlineData.data.length * 3) / 4 -
      (part.inlineData.data.endsWith('==') ? 2 : part.inlineData.data.endsWith('=') ? 1 : 0);
    if (inputBytes > MAX_INTERACTION_INPUT_BYTES)
      throw withServerText(
        new Error('Nano Banana 3 input image group exceeded the 256 MB limit.'),
        serverText('job.googleGroup'),
      );
    const image: InteractionImagePart = {
      type: 'image',
      mime_type: part.inlineData.mimeType,
      data: part.inlineData.data,
    };
    return { role: asset.role, image };
  });
  // The upsampler returns the images in the same order its image-only input was provided.
  if (!isUpscale)
    assets.sort(
      (a, b) => INTERACTIONS_ASSET_ROLE_ORDER[a.role] - INTERACTIONS_ASSET_ROLE_ORDER[b.role],
    );
  if (assets.length) {
    const { authoringSharp } = await import('../../sharpAuthoringAdapter');
    await Promise.all(
      assets.map(async ({ image }) => {
        const metadata = await authoringSharp(Buffer.from(image.data, 'base64')).metadata();
        if (!metadata.width || !metadata.height || image.mime_type !== `image/${metadata.format}`) {
          throw new Error(
            `Nano Banana 3 image asset bytes do not match their declared ${image.mime_type} format.`,
          );
        }
      }),
    );
  }

  const masks = assets.filter(({ role }) => role === 'mask');
  if (masks.length > 0) {
    const bases = assets.filter(({ role }) => isBaseImageRole(role));
    if (
      operation ||
      previousInteractionId ||
      task !== 'image_edit' ||
      masks.length !== 1 ||
      bases.length !== 1
    ) {
      throw withServerText(
        new Error(
          'Nano Banana 3 hard-mask editing requires one base image and one mask in an image_edit task.',
        ),
        serverText('job.googlePair'),
      );
    }
    await validateInteractionMask(bases[0].image, masks[0].image);
    bases[0].image.annotations = [{ type: 'image_metadata', reference_type: 'base_image' }];
    masks[0].image.annotations = [{ type: 'image_metadata', reference_type: 'mask' }];
  }

  const imageSize = normalizeGoogleImageSize(payload.output.imageSize, model);
  const aspectRatio = payload.output.aspectRatio?.trim() || null;
  const background = payload.output.background;
  const requiresRegisteredMap =
    resolveOutputFidelity(payload.output, payload.metadata.recipeId) === 'registered';
  const mimeType = payload.output.mimeType?.trim() || null;
  if (mimeType && mimeType !== 'image/png' && mimeType !== 'image/jpeg') {
    throw withServerText(
      new Error('Nano Banana 3 output format must be image/png or image/jpeg.'),
      serverText('job.googleFormat'),
    );
  }
  if (mimeType === 'image/jpeg' && (background === 'transparent' || masks.length > 0)) {
    throw withServerText(
      new Error('Nano Banana 3 transparent or hard-mask output requires PNG.'),
      serverText('job.googleTransparent'),
    );
  }
  if (mimeType === 'image/jpeg' && requiresRegisteredMap) {
    throw withServerText(
      new Error('Nano Banana 3 visual perception output requires lossless PNG.'),
      serverText('job.googlePerception'),
    );
  }
  if (isUpscale) {
    if (previousInteractionId && assets.length)
      throw withServerText(
        new Error(
          'Nano Banana 3 upsampling accepts either local inputs or a previous interaction, not both.',
        ),
        serverText('job.googleSource'),
      );
    if (
      (!previousInteractionId && assets.length === 0) ||
      (imageSize !== null && !['2K', '4K', '8K'].includes(imageSize))
    ) {
      throw withServerText(
        new Error(
          'Nano Banana 3 direct upsampling requires at least one image and a 2K, 4K, or 8K output size.',
        ),
        serverText('job.googleResolution'),
      );
    }
    await Promise.all(assets.map(({ image }) => validateUpscaleInput(image, imageSize)));
  }
  const responseMime =
    mimeType ??
    (background === 'transparent' || masks.length || requiresRegisteredMap ? 'image/png' : null);
  const imageParts = assets.map(({ image }) => image);
  const promptPart: InteractionInputPart = { type: 'text', text: createGooglePromptText(payload) };
  const input: InteractionInputPart[] = isUpscale
    ? imageParts
    : task === 'image_edit'
      ? [...imageParts, promptPart]
      : [promptPart, ...imageParts];
  const thinkingLevel = isUpscale ? null : payload.googleOptions?.thinkingLevel;
  const requestBody = {
    model,
    ...(input.length ? { input } : {}),
    ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
    store: true,
    ...(thinkingLevel || operation
      ? {
          generation_config: {
            ...(thinkingLevel ? { thinking_level: thinkingLevel } : {}),
            ...(operation ? { image_config: { task: operation } } : {}),
          },
        }
      : {}),
    ...(masks.length || isSvg ? { response_modalities: ['text', 'image'] } : {}),
    response_format: {
      type: 'image',
      ...(!isUpscale ? { background } : {}),
      ...(responseMime && !isSvg ? { mime_type: responseMime } : {}),
      ...(aspectRatio && !isUpscale ? { aspect_ratio: aspectRatio } : {}),
      ...(imageSize ? { image_size: imageSize } : {}),
    },
  };
  return requestBody;
}

function materializeGoogleInteractionsFiles(
  requestBody: Awaited<ReturnType<typeof createGoogleInteractionsRequestBody>>,
  context: Parameters<typeof uploadGoogleInteractionFile>[0],
) {
  return providerOperation(
    Effect.gen(function* () {
      const encodedBytes =
        requestBody.input?.reduce(
          (size, part) => size + (part.type === 'image' ? part.data.length : 0),
          0,
        ) ?? 0;
      if (
        encodedBytes <= MAX_INTERACTIONS_INLINE_BYTES &&
        Buffer.byteLength(JSON.stringify(requestBody)) <= MAX_INTERACTIONS_INLINE_BYTES
      )
        return requestBody;
      if (!requestBody.input?.some((part) => part.type === 'image'))
        throw withServerText(
          new Error('Nano Banana 3 request exceeds the 20 MB inline request limit.'),
          serverText('job.googleSize'),
        );
      const input: Array<
        InteractionInputPart | (Omit<InteractionImagePart, 'data'> & { uri: string })
      > = [];
      // Reject an oversized prompt before starting any upload.
      const textOnly = {
        ...requestBody,
        input: requestBody.input.filter((part) => part.type === 'text'),
      };
      if (Buffer.byteLength(JSON.stringify(textOnly)) >= MAX_INTERACTIONS_INLINE_BYTES)
        throw withServerText(
          new Error('Nano Banana 3 prompt exceeds the 20 MB inline request limit.'),
          serverText('job.googlePrompt'),
        );
      for (const part of requestBody.input) {
        if (part.type !== 'image') {
          input.push(part);
          continue;
        }
        const { data, ...image } = part;
        const uri = yield* uploadGoogleInteractionFile(
          context,
          image.mime_type,
          Buffer.from(data, 'base64'),
        );
        input.push({ ...image, uri });
      }
      const body = { ...requestBody, input };
      if (Buffer.byteLength(JSON.stringify(body)) > MAX_INTERACTIONS_INLINE_BYTES)
        throw withServerText(
          new Error('Nano Banana 3 request exceeds the 20 MB inline request limit.'),
          serverText('job.googleSize'),
        );
      return body;
    }),
  );
}

/** Thought and search steps can also contain images; only returned output blocks are job assets. */
export function findGoogleInteractionOutputImages(value: unknown): InlineImageData[] {
  if (!isRecord(value) || !Array.isArray(value.steps)) return [];
  return value.steps.flatMap((step) => {
    if (
      !isRecord(step) ||
      step.thought === true ||
      step.type !== 'model_output' ||
      !Array.isArray(step.content)
    )
      return [];
    return step.content.flatMap((block) => {
      if (!isRecord(block) || block.thought === true || block.type !== 'image') return [];
      if (typeof block.data !== 'string' || !block.data) {
        throw withServerText(
          new Error('Nano Banana 3 returned an incomplete output image block.'),
          serverText('job.googleIncomplete'),
        );
      }
      return [
        {
          data: block.data,
          mimeType: typeof block.mime_type === 'string' ? block.mime_type : null,
        },
      ];
    });
  });
}

function assertCompletedInteraction(value: unknown) {
  if (!isRecord(value) || value.status !== 'completed') {
    const status = isRecord(value) && typeof value.status === 'string' ? value.status : 'missing';
    const prefix = 'Nano Banana 3 did not complete the interaction (status: ';
    throw withServerText(
      new Error(`${prefix}${status}).`),
      serverText('job.googleStatus', {
        detailStart: prefix.length,
        detailEnd: prefix.length + status.length,
      }),
    );
  }
}

export function createGoogleImageExecutor({
  env = process.env,
  fetch: fetchFn = fetch,
  resolveLibraryPath: resolveLibrary = resolveLibraryPath,
  mkdir = mkdirSync,
  writeFile = writeFileSync,
  readFile = readFileSync,
  now = () => Date.now(),
  sleep = (durationMs) => Effect.sleep(durationMs),
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  getAccessToken = (credentialEnv) =>
    getUsableAccessToken('google', { env: credentialEnv, fetch: fetchFn as typeof fetch }),
  invalidateAccessToken = (message) => invalidateStoredAccessToken('google', message),
}: GoogleImageExecutorDependencies = {}): ExternalProviderExecutor {
  return function executeGoogleImageJob({
    providerId,
    job,
    compiledInput,
  }: ExternalProviderExecutionContext): ProviderEffect<TurnResult> {
    return providerOperation(
      Effect.gen(function* () {
        if (providerId !== 'google' || compiledInput.providerId !== 'google') {
          throw new Error(`Google executor received provider "${providerId}".`);
        }
        if (compiledInput.payloadKind !== 'api_request') {
          throw new Error(`Google executor cannot run payload "${compiledInput.payloadKind}".`);
        }

        const startedAt = now();
        const payload = asGooglePayload(compiledInput.payload);
        const apiKey = readGoogleApiKey(env);
        const oauthConfig = apiKey ? null : readGoogleOAuthConfig(env);
        const cloudProjectId = oauthConfig?.cloudProjectId ?? null;
        const accessToken = apiKey ? null : yield* providerPromise(() => getAccessToken(env));
        const model =
          payload.model?.trim() ||
          env.GOOGLE_IMAGE_MODEL?.trim() ||
          env.GEMINI_IMAGE_MODEL?.trim() ||
          DEFAULT_GOOGLE_IMAGE_MODEL;
        if (!isGoogleImageModel(model)) {
          throw new Error(
            `Google image model "${model}" is unsupported. Available models: ${GOOGLE_IMAGE_MODELS.join(', ')}.`,
          );
        }
        if (payload.output.count !== 1) {
          throw new Error('Google image generation requires exactly one output image per Job.');
        }
        const apiBase = resolveGoogleApiBase(env.GOOGLE_API_BASE);
        const usesInteractions = model === GOOGLE_NANO_BANANA_3_MODEL;
        if (
          job.remoteExecution &&
          (job.remoteExecution.providerId !== 'google' || job.remoteExecution.phase !== 'failed')
        )
          throw withServerText(
            new ProviderExecutionUncertainError(
              'An earlier Google submission is recorded for this job. Review the result before starting a new generation.',
            ),
            serverText('job.googleRecorded'),
          );
        if (usesInteractions && !job.checkpointRemoteExecution)
          throw new Error('Nano Banana 3 requires durable submission storage.');
        const endpoint = usesInteractions
          ? `${apiBase}/interactions`
          : `${apiBase}/models/${encodeURIComponent(model)}:generateContent`;
        if (
          !usesInteractions &&
          (payload.googleOptions?.operation ||
            payload.googleOptions?.thinkingLevel ||
            payload.googleOptions?.previousInteractionId)
        ) {
          throw new Error('Nano Banana 3 native options require the gemini-nano-banana-3 model.');
        }
        const authHeaders: Record<string, string> = {
          ...(apiKey ? { 'x-goog-api-key': apiKey } : {}),
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          ...(!apiKey && cloudProjectId ? { 'x-goog-user-project': cloudProjectId } : {}),
        };
        const onUnauthorized = () => {
          const message = 'Google rejected the stored access token. Sign in again.';
          invalidateAccessToken(message);
          throw new SubscriptionHttpError(message, {
            code: 'invalid_grant',
            fallbackAllowed: false,
            httpStatus: 401,
          });
        };
        const requestBody = usesInteractions
          ? yield* materializeGoogleInteractionsFiles(
              yield* providerPromise(() =>
                createGoogleInteractionsRequestBody(payload, compiledInput.task, readFile, model),
              ),
              {
                apiBase,
                authHeaders,
                fetch: fetchFn,
                signal: job.signal,
                sleep,
                ...(!apiKey ? { onUnauthorized } : {}),
              },
            )
          : createGoogleRequestBody(payload, compiledInput.task, readFile, model);
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(usesInteractions ? { 'Api-Revision': INTERACTIONS_API_REVISION } : {}),
          ...authHeaders,
        };
        const body = JSON.stringify(requestBody);
        if (!usesInteractions && Buffer.byteLength(body) > MAX_GENERATE_CONTENT_BYTES)
          throw googleInlineSizeError();
        // Persist before the generation POST, so a crash or lost response cannot buy a second image on restart.
        if (usesInteractions)
          job.checkpointRemoteExecution!({ providerId: 'google', phase: 'submitting', startedAt });
        const { response, attempts: requestAttempts } = yield* fetchExternalProviderWithRetry({
          submissionJobId: usesInteractions ? undefined : job.id,
          unbilledServerErrors: true,
          label: 'Google image request',
          fetch: fetchFn,
          input: endpoint,
          init: {
            method: 'POST',
            headers,
            body,
            signal: job.signal,
            ...(usesInteractions ? { redirect: 'error' } : {}),
          },
          // A failure after an Interactions submission can be ambiguous and charged.
          // Never repeat the POST automatically.
          maxAttempts: usesInteractions ? 1 : maxAttempts,
          retryDelayMs,
          sleep,
        });

        if (!response.ok) {
          const body = yield* providerBody(() => response.text().catch(() => ''));
          const safeSnippet = body
            ? ` ${responseSnippet(body, [apiKey ?? '', accessToken ?? '', cloudProjectId ?? ''])}`
            : '';
          if (
            usesInteractions &&
            [400, 401, 403, 404, 413, 415, 422, 429].includes(response.status)
          )
            job.checkpointRemoteExecution!({ providerId: 'google', phase: 'failed', startedAt });
          if (!apiKey && response.status === 401) onUnauthorized();
          const prefix = `Google image request failed after ${requestAttempts} attempt(s): `;
          throw withServerText(
            new Error(`${prefix}${response.status} ${response.statusText}${safeSnippet}`),
            serverText('job.request', {
              provider: 'Google',
              attempts: requestAttempts,
              detailStart: prefix.length,
            }),
          );
        }

        const json: unknown = usesInteractions
          ? JSON.parse(yield* readResponseTextLimited(response, MAX_INTERACTIONS_RESPONSE_BYTES))
          : yield* providerBody(() => response.json());
        if (usesInteractions) {
          assertCompletedInteraction(json);
          const images = findGoogleInteractionOutputImages(json);
          if (images.length === 0) {
            throw withServerText(
              new Error('Nano Banana 3 interaction completed without final output image data.'),
              serverText('job.googleImage'),
            );
          }
          const operation = payload.googleOptions?.operation;
          const svgCount = images.filter((image) => image.mimeType === 'image/svg+xml').length;
          if (operation === 'svg_layering') {
            if (
              images.length !== 2 ||
              svgCount !== 1 ||
              !images.some((image) => image.mimeType === 'image/png')
            ) {
              throw withServerText(
                new Error('Nano Banana 3 SVG layering must return an SVG and its PNG preview.'),
                serverText('job.googleSvgPair'),
              );
            }
          } else if (svgCount) {
            throw withServerText(
              new Error(
                'Nano Banana 3 returned an SVG outside the requested SVG layering operation.',
              ),
              serverText('job.googleUnexpectedSvg'),
            );
          }
          if (
            operation === 'upscale' &&
            !payload.googleOptions?.previousInteractionId &&
            images.length !== payload.assets.length
          ) {
            throw withServerText(
              new Error('Nano Banana 3 upsampling did not return one image for each input image.'),
              serverText('job.googleCount'),
            );
          }
          const interactionId =
            isRecord(json) && isGoogleInteractionId(json.id) ? json.id : undefined;
          const result = yield* storeInlineImageResults({
            providerId: 'google',
            providerSlug: 'google',
            model,
            endpointBase: apiBase,
            job,
            compiledInput,
            responseJson: json,
            images,
            requestAttempts,
            startedAt,
            diagnostics: {
              ...createGoogleTranscriptDiagnostics(payload, requestBody),
              ...(interactionId ? { interactionId } : {}),
            },
            files: {
              resolveLibraryPath: resolveLibrary,
              mkdir,
              writeFile,
              now,
            },
          });
          job.checkpointRemoteExecution!({
            providerId: 'google',
            phase: 'completed',
            startedAt,
            ...(interactionId ? { interactionId } : {}),
          });
          return interactionId ? { ...result, googleInteractionId: interactionId } : result;
        }
        const image = findFirstInlineImageData(json);
        if (!image) {
          throw (
            missingImageError(json) ??
            withServerText(
              new Error('Google image response did not include inline image data.'),
              serverText('job.googleInline'),
            )
          );
        }

        return yield* storeInlineImageResult({
          providerId: 'google',
          providerSlug: 'google',
          model,
          endpointBase: apiBase,
          job,
          compiledInput,
          responseJson: json,
          image,
          requestAttempts,
          startedAt,
          diagnostics: createGoogleTranscriptDiagnostics(payload, requestBody),
          files: {
            resolveLibraryPath: resolveLibrary,
            mkdir,
            writeFile,
            now,
          },
        });
      }),
    );
  };
}
