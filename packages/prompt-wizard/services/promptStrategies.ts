import { PromptFormat } from '../types';
import type { PromptStrategy } from './strategies/interfaces';
import {
  FluxStrategy,
  Flux2Strategy,
  MidjourneyStrategy,
  Midjourney7Strategy,
  ZImageStrategy,
  StableDiffusionStrategy,
  LoRAStrategy,
  OpenAI15Strategy,
  DefaultStrategy,
} from './strategies/visual';
import { JsonStrategy, ReactTailwindStrategy } from './strategies/technical';
import { NarrativeStrategy } from './strategies/narrative';
import { VideoPromptStrategy } from './strategies/video';
import { TargetFamily } from '../prompting/dsl/types';

// --- STRATEGY REGISTRY ---

const strategies: Record<string, PromptStrategy> = {
  // OpenAI Family
  [PromptFormat.OPENAI_GEN_1_5]: new OpenAI15Strategy(),
  [PromptFormat.DALLE_3]: new OpenAI15Strategy(),

  // Flux Family
  [PromptFormat.FLUX_2_PRO]: new Flux2Strategy(),
  [PromptFormat.FLUX_2_DEV]: new Flux2Strategy(),
  [PromptFormat.FLUX_1_PRO]: new FluxStrategy(),
  [PromptFormat.FLUX_STRUCTURED]: new FluxStrategy(),

  // Midjourney Family
  [PromptFormat.MIDJOURNEY_V7]: new Midjourney7Strategy(),
  [PromptFormat.MIDJOURNEY_V6_1]: new MidjourneyStrategy(),
  [PromptFormat.MIDJOURNEY_NIJI_7]: new Midjourney7Strategy(),

  // Z-Image Family
  [PromptFormat.Z_IMAGE_ATOMIC]: new ZImageStrategy(),
  [PromptFormat.Z_IMAGE_PROMPT]: new ZImageStrategy(),

  // Stable Diffusion Family
  [PromptFormat.STABLE_DIFFUSION_3_5]: new StableDiffusionStrategy(),
  [PromptFormat.SDXL_REFINER]: new StableDiffusionStrategy(),
  [PromptFormat.COMFY_UI_JSON]: new JsonStrategy(),
  [PromptFormat.TECHNICAL_LORA]: new LoRAStrategy(),

  // Others
  [PromptFormat.NATURAL]: new DefaultStrategy(),
  [PromptFormat.STORYTELLING]: new NarrativeStrategy(),
  [PromptFormat.IDEOGRAM_2]: new DefaultStrategy(),
  // The analysis request picks the family from the generator (`videoStrategyFor`); prose by default.
  [PromptFormat.VIDEO]: new VideoPromptStrategy(TargetFamily.VIDEO_PROSE),
  [PromptFormat.JSON]: new JsonStrategy(),
  [PromptFormat.REACT_TAILWIND_CODE]: new ReactTailwindStrategy(),
};

// --- PUBLIC API ---

export { PromptStrategy };

export const getStrategy = (format: PromptFormat): PromptStrategy => {
  return strategies[format] || new DefaultStrategy();
};

export const getAllFormatInstructions = (formats: PromptFormat[]): string => {
  return formats
    .map((f) => {
      const strat = getStrategy(f);
      return `${strat.getFormatInstruction()}`;
    })
    .join('\n\n');
};
