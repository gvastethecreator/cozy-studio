import { t, type TranslationKey } from './i18n';
import { enabledExtensionWorkflow } from './recipeIds';
import {
  getGenerationRequirement,
  type GenerationRequirementInput,
} from '../packages/shared/src/generationRequirements';

// Provider values and template prompts stay verbatim in the draft and the request.
const effortLabels: Readonly<Partial<Record<string, TranslationKey>>> = {
  none: 'composer.effort.none',
  minimal: 'composer.options.thinking.minimal',
  low: 'composer.effort.low',
  medium: 'composer.options.thinking.medium',
  high: 'composer.options.thinking.high',
  xhigh: 'composer.effort.xhigh',
  max: 'composer.effort.max',
};

export function effortLabel(value: string) {
  const key = Object.hasOwn(effortLabels, value) ? effortLabels[value] : undefined;
  return key ? t(key) : value;
}

export function outputFormatLabel(
  providerId: string,
  { value, label }: { value: string; label: string },
) {
  if (providerId !== 'openai') return label;
  if (value === 'image/png') return t('composer.ui.staticImage');
  if (value === 'image/gif') return t('composer.ui.animatedGif');
  return label;
}

/** Localize fixed built-in requirements only. Extensions and compilation errors supply their own text. */
export function composerRequirement(input: GenerationRequirementInput) {
  const issue = getGenerationRequirement(input);
  const { recipeId } = input;
  if (!issue || enabledExtensionWorkflow(recipeId)) return issue;
  let key: TranslationKey | undefined;
  if (issue.field === 'source') {
    switch (recipeId) {
      case 'remaster':
        key = 'composer.require.remaster';
        break;
      case 'spritesheet':
        key = 'composer.require.spritesheet';
        break;
      case 'character-lab':
        key = 'composer.require.characterLab';
        break;
      case 'timeline':
        key = 'composer.require.timeline';
        break;
      case 'styles':
        key = 'composer.require.preserve';
        break;
    }
  } else if (issue.field === 'styles' && recipeId === 'styles') {
    if (!input.recipeParams?.intentionalCompileError) key = 'composer.require.styles';
  } else if (issue.field === 'prompt' && !input.unknownWildcards?.length) {
    key =
      recipeId === 'camera'
        ? 'composer.require.camera'
        : recipeId === 'animation-sequence'
          ? 'composer.require.motion'
          : 'composer.ui.addPrompt';
  }
  return key ? { ...issue, message: t(key) } : issue;
}
