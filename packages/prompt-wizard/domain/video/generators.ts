import { TargetFamily } from '../../prompting/dsl/types';
import type { VideoFamily, VideoTargetSettings } from '../../types/ai';

export const VIDEO_FAMILIES: readonly VideoFamily[] = [
  TargetFamily.VIDEO_PROSE,
  TargetFamily.VIDEO_SHOTLIST,
  TargetFamily.VIDEO_MOTION_LINE,
];

/**
 * Active image-to-video generators (research of 2026-12-04, `docs/prompt-wizard/video-models.md`
 * once moved). One data file: change a generator here, never in the templates. Sora is retired.
 */
export const VIDEO_GENERATOR_IDS = [
  'veo-3.1',
  'runway-gen-4.5',
  'kling-3.0',
  'luma-ray-3.2',
  'pika-2.5',
  'wan-3.0',
  'seedance-2.0',
  'minimax-h3',
  'grok-imagine-1.5',
] as const;

export type VideoGeneratorId = (typeof VIDEO_GENERATOR_IDS)[number];

export interface VideoGenerator {
  id: VideoGeneratorId;
  /** Product name. Not translated. */
  label: string;
  vendor: string;
  family: VideoFamily;
  /** Duration the vendor documents, in seconds. Absent when the source does not say. */
  durationSeconds?: { min?: number; max: number; steps?: readonly number[] };
  /** Optional bracketed camera tags (`[pan] [zoom] [static]`). Only MiniMax-H3. */
  cameraTags: boolean;
  /** `recommendation` when the vendor has no real prompt guide and the rule is partly third-party. */
  guidance: 'official' | 'recommendation';
  /** One English line for the agent instruction. Syntax only, never content. */
  hint: string;
}

export const VIDEO_GENERATORS: readonly VideoGenerator[] = [
  {
    id: 'veo-3.1',
    label: 'Veo 3.1',
    vendor: 'Google',
    family: TargetFamily.VIDEO_PROSE,
    durationSeconds: { min: 4, max: 8, steps: [4, 6, 8] },
    cameraTags: false,
    guidance: 'official',
    hint: 'Camera moves in plain words such as "slow pan left", "dolly out" or "static shot".',
  },
  {
    id: 'runway-gen-4.5',
    label: 'Runway Gen-4.5',
    vendor: 'Runway',
    family: TargetFamily.VIDEO_PROSE,
    cameraTags: false,
    guidance: 'official',
    hint: 'Lead with "The camera <move> as the subject <action>". Describe only movement; keep it short.',
  },
  {
    id: 'kling-3.0',
    label: 'Kling 3.0',
    vendor: 'Kuaishou',
    family: TargetFamily.VIDEO_PROSE,
    durationSeconds: { min: 3, max: 15 },
    cameraTags: false,
    guidance: 'official',
    hint: 'Clear prose: subject, action, camera (push-in, pan, tilt, tracking), light and mood.',
  },
  {
    id: 'luma-ray-3.2',
    label: 'Luma Ray 3.2',
    vendor: 'Luma',
    family: TargetFamily.VIDEO_PROSE,
    cameraTags: false,
    guidance: 'official',
    hint: 'Write the camera motion inside the prompt with a plain phrase such as "camera orbit left".',
  },
  {
    id: 'pika-2.5',
    label: 'Pika 2.5',
    vendor: 'Pika',
    family: TargetFamily.VIDEO_PROSE,
    cameraTags: false,
    guidance: 'official',
    hint: 'Editorial prose. Describe only what moves, with one camera move and its pace.',
  },
  {
    id: 'wan-3.0',
    label: 'Wan 3.0',
    vendor: 'Alibaba',
    family: TargetFamily.VIDEO_SHOTLIST,
    cameraTags: false,
    guidance: 'official',
    hint: 'The image already fixes subject, scene and style: each shot gives motion and camera movement.',
  },
  {
    id: 'seedance-2.0',
    label: 'Seedance 2.0',
    vendor: 'ByteDance',
    family: TargetFamily.VIDEO_SHOTLIST,
    durationSeconds: { max: 15 },
    cameraTags: false,
    guidance: 'recommendation',
    hint: 'Numbered shots, one camera move each. Do not repeat what the image already shows.',
  },
  {
    id: 'minimax-h3',
    label: 'MiniMax-H3',
    vendor: 'MiniMax',
    family: TargetFamily.VIDEO_SHOTLIST,
    durationSeconds: { min: 4, max: 15 },
    cameraTags: true,
    guidance: 'recommendation',
    hint: 'Natural language, one camera move per shot.',
  },
  {
    id: 'grok-imagine-1.5',
    label: 'Grok Imagine 1.5',
    vendor: 'xAI',
    family: TargetFamily.VIDEO_MOTION_LINE,
    durationSeconds: { min: 1, max: 15 },
    cameraTags: false,
    guidance: 'recommendation',
    hint: 'One concrete sentence: the motion and one camera move.',
  },
];

export const DEFAULT_VIDEO_GENERATOR_ID: VideoGeneratorId = 'veo-3.1';

export function isVideoGeneratorId(value: unknown): value is VideoGeneratorId {
  return typeof value === 'string' && (VIDEO_GENERATOR_IDS as readonly string[]).includes(value);
}

export function videoGenerator(id: VideoGeneratorId): VideoGenerator {
  const generator = VIDEO_GENERATORS.find((item) => item.id === id);
  if (!generator) throw new Error(`Unknown video generator: ${id}`);
  return generator;
}

export function videoGeneratorsOfFamily(family: VideoFamily): VideoGenerator[] {
  return VIDEO_GENERATORS.filter((item) => item.family === family);
}

export const MAX_VIDEO_DURATION_SECONDS = 60;

/**
 * The settings an analysis uses. Unknown generators fall back to the default; camera tags stay
 * off unless the generator supports them; a duration outside 1–60 s is dropped.
 */
export function resolveVideoTarget(settings?: Partial<VideoTargetSettings> | null): {
  generator: VideoGenerator;
  durationSeconds?: number;
  cameraTags: boolean;
} {
  const generator = videoGenerator(
    isVideoGeneratorId(settings?.generatorId) ? settings.generatorId : DEFAULT_VIDEO_GENERATOR_ID,
  );
  const duration = settings?.durationSeconds;
  const durationSeconds =
    typeof duration === 'number' &&
    Number.isFinite(duration) &&
    duration >= 1 &&
    duration <= MAX_VIDEO_DURATION_SECONDS
      ? duration
      : undefined;
  return {
    generator,
    ...(durationSeconds === undefined ? {} : { durationSeconds }),
    cameraTags: generator.cameraTags && settings?.cameraTags === true,
  };
}
