import { TargetFamily } from '../../prompting/dsl/types';
import type { VideoFamily, VideoTake } from '../../types/ai';
import { MAX_VIDEO_SHOTS } from '../../domain/analysis/schema';
import { videoGenerator, type VideoGenerator } from '../../domain/video/generators';
import type { PromptStrategy } from './interfaces';

/**
 * Video prompts. One template per family; the generator only adds one syntax hint.
 * Four parts in order: anchor, action, camera, rhythm. Never audio, a negative prompt or seconds:
 * duration is separate data for the generator's own field.
 */
export const VIDEO_FAMILY_TEMPLATES: Record<VideoFamily, string> = {
  [TargetFamily.VIDEO_PROSE]: [
    '**FAMILY: CINEMATIC PROSE**',
    'One to three sentences of natural English, no labels.',
    'Shape: "The camera <one move> as <short anchor clause> <action>. <rhythm in words>."',
    'Exactly one shot per take.',
  ].join('\n'),
  [TargetFamily.VIDEO_SHOTLIST]: [
    '**FAMILY: SHOT SCRIPT**',
    `Two to ${Math.min(4, MAX_VIDEO_SHOTS)} numbered shots in playback order, then one closing rhythm sentence.`,
    'Shape: "Shot 1: <short anchor>, <action>; <one camera move>. Shot 2: <action>; <camera move>. <rhythm in words>."',
    'Number shots with words only ("Shot 1", "Shot 2"). No time ranges or timestamps.',
    'The shots array lists the same shots, in the same order.',
  ].join('\n'),
  [TargetFamily.VIDEO_MOTION_LINE]: [
    '**FAMILY: ONE MOTION SENTENCE**',
    'One short sentence: the concrete motion and one camera move. The image is already the first frame, so do not describe it.',
    'Shape: "<concrete action>, <one camera move>."',
    'The anchor is an empty string. Exactly one shot per take.',
  ].join('\n'),
};

export const VIDEO_PART_RULES = [
  'Four parts, in this order: anchor, action and movement, camera, rhythm.',
  '- Anchor: short. Name only what must persist (identity, wardrobe, place). Do not describe the image again.',
  '- Action and movement: what changes and how, with physical cause (weight, wind, inertia, light).',
  '- Camera: one camera move per shot, in plain words (push in, pan left, orbit, static).',
  '- Rhythm: in words only ("slowly", "in one continuous take", "at real-time speed").',
].join('\n');

export const VIDEO_FORBIDDEN =
  'Never write sound, music, dialogue or any audio; never a negative prompt or an avoid list; never seconds, time ranges, timestamps, frame rates or a duration. Duration is a separate setting. Plain text: no Markdown, no command-line parameters.';

export const VIDEO_INTENSITY_RULES = [
  'content_video lists three takes of the same idea, one per intensity: low, medium and high, in that order.',
  'Intensity changes only the energy of the action and the camera move, never the format or the family.',
  'Each take has intensity, text (the full prompt to paste), anchor and shots. Each shot has action, camera and energy.',
  'energy is 0–1: low takes mostly 0.1–0.35, medium 0.35–0.65, high 0.65–1.',
].join('\n');

export const VIDEO_CAMERA_TAGS_RULE =
  'Camera tags are on: after the prose of each shot, add one bracketed tag from [pan], [zoom] or [static]. Use no other brackets.';

const NO_BRACKETS = 'Do not use square brackets.';

/** Instruction for entries the user assigned to the Video format. */
export const VIDEO_ENTRY_INSTRUCTION = [
  '**FORMAT: VIDEO**',
  'This entry is a video concept. Its content_video carries the motion and follows [VIDEO PROMPTS].',
  'Its content_t2i and content_i2i describe the first frame in plain prose. Do NOT use command-line parameters. Do NOT use Markdown code blocks.',
].join('\n');

export interface VideoStrategyOptions {
  generator?: VideoGenerator;
  cameraTags?: boolean;
}

export class VideoPromptStrategy implements PromptStrategy {
  constructor(
    readonly family: VideoFamily,
    private readonly options: VideoStrategyOptions = {},
  ) {}

  getFormatInstruction(): string {
    const { generator, cameraTags } = this.options;
    return [
      VIDEO_FAMILY_TEMPLATES[this.family],
      generator ? `Target generator: ${generator.label}. ${generator.hint}` : '',
      VIDEO_PART_RULES,
      VIDEO_INTENSITY_RULES,
      cameraTags && generator?.cameraTags ? VIDEO_CAMERA_TAGS_RULE : NO_BRACKETS,
      VIDEO_FORBIDDEN,
    ]
      .filter(Boolean)
      .join('\n');
  }

  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return 'Describe physical motion (mass, inertia, cloth, hair, light change) instead of mood words. Keep subjects stable: no morphing or flicker.';
  }

  /** The stored text is already the prompt to paste. It is never split. */
  adaptForVisualization(rawContent: string): string {
    return rawContent.trim();
  }
}

/** Strategy for a generator: its family's template plus its syntax hint. */
export function videoStrategyFor(
  generatorId: VideoGenerator['id'],
  cameraTags = false,
): VideoPromptStrategy {
  const generator = videoGenerator(generatorId);
  return new VideoPromptStrategy(generator.family, { generator, cameraTags });
}

/**
 * Still-image text for a take: the anchor for prose and shot scripts, the whole text for the
 * one-sentence family (it has no anchor).
 */
export function videoVisualizationText(take: VideoTake, family: VideoFamily): string {
  if (family === TargetFamily.VIDEO_MOTION_LINE || !take.anchor.trim()) return take.text.trim();
  return take.anchor.trim();
}
