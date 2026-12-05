import { Intent, TargetFamily, OutputType, TargetConfig } from '../dsl/types';
import { UploadedMedia, MediaType, PromptFormat } from '../../types';
import {
  DEFAULT_VIDEO_GENERATOR_ID,
  videoGenerator,
  type VideoGeneratorId,
} from '../../domain/video/generators';

export class PromptRouter {
  static detectIntent(text: string, media?: UploadedMedia[]): Intent {
    const input = text.toLowerCase();
    const hasMedia = media && media.length > 0;
    const firstMedia = hasMedia ? media[0] : null;

    // 1. UI2CODE Heuristics
    if (
      input.includes('react') ||
      input.includes('tailwind') ||
      input.includes('componente') ||
      input.includes('implementar ui')
    ) {
      return Intent.UI2CODE;
    }

    // 2. EDIT_IMAGE Heuristics
    if (hasMedia && firstMedia?.type === MediaType.IMAGE) {
      const editKeywords = [
        'cambia',
        'edita',
        'reemplaza',
        'quita',
        'pon',
        'manten',
        'edit',
        'change',
        'replace',
      ];
      if (editKeywords.some((kw) => input.includes(kw))) {
        return Intent.EDIT_IMAGE;
      }
    }

    // 3. VIDEO Heuristics
    if (input.includes('video') || input.includes('animacion') || input.includes('clip')) {
      return Intent.T2V;
    }

    // 4. AUDIO Heuristics
    if (
      input.includes('suno') ||
      input.includes('udio') ||
      input.includes('musica') ||
      input.includes('bpm')
    ) {
      return Intent.AUDIO_MUSIC;
    }

    // 5. AGENT Heuristics
    if (
      input.includes('system prompt') ||
      input.includes('instrucciones de sistema') ||
      input.includes('actua como')
    ) {
      return Intent.AGENT_PROMPT;
    }

    // Default to T2I/I2I
    return hasMedia ? Intent.I2I : Intent.T2I;
  }

  /** Video targets follow the generator's family; the default generator is Veo 3.1 (prose). */
  static selectTargets(
    intent: Intent,
    text: string = '',
    videoGeneratorId: VideoGeneratorId = DEFAULT_VIDEO_GENERATOR_ID,
  ): TargetConfig[] {
    const targets: TargetConfig[] = [];
    const input = text.toLowerCase();

    switch (intent) {
      case Intent.UI2CODE:
      case Intent.CODE_GEN:
        targets.push({
          provider: 'local',
          family: TargetFamily.CODE_LLM,
          model: PromptFormat.REACT_TAILWIND_CODE,
          outputFormat: OutputType.CODE_IMPLEMENTATION,
        });
        break;
      case Intent.T2V:
      case Intent.I2V: {
        const generator = videoGenerator(videoGeneratorId);
        targets.push({
          provider: 'local',
          family: generator.family,
          model: generator.id,
          outputFormat:
            generator.family === TargetFamily.VIDEO_SHOTLIST
              ? OutputType.STORYBOARD
              : OutputType.PROMPT_TEXT,
          capabilities: { supportsNegativePrompt: false, supportsParams: false },
        });
        break;
      }
      case Intent.AUDIO_MUSIC:
        targets.push({
          provider: 'external',
          family: TargetFamily.AUDIO_MUSIC,
          model: 'suno-v4',
          outputFormat: OutputType.AUDIO_PROMPT,
        });
        break;
      default:
        // Lógica avanzada de selección de modelo de imagen
        if (input.includes('flux 2') || input.includes('ultra detail')) {
          targets.push({
            provider: 'local',
            family: TargetFamily.IMAGE_OPEN,
            model: PromptFormat.FLUX_2_PRO,
            outputFormat: OutputType.PROMPT_STRUCTURED,
          });
        } else if (input.includes('midjourney 7') || input.includes('mj7')) {
          targets.push({
            provider: 'midjourney',
            family: TargetFamily.IMAGE_CLOSED,
            model: PromptFormat.MIDJOURNEY_V7,
            outputFormat: OutputType.PROMPT_TEXT,
          });
        } else {
          targets.push({
            provider: 'local',
            family: TargetFamily.IMAGE_OPEN,
            model: PromptFormat.NATURAL,
            outputFormat: OutputType.PROMPT_TEXT,
          });
        }
    }

    return targets;
  }
}
