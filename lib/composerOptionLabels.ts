import { getLanguage, t, type TranslationKey } from './i18n';
import { enabledExtensionWorkflow } from './recipeIds';
import {
  getGenerationRequirement,
  type GenerationRequirement,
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

/** Studio owns the empty prompt hint. Preserve messages from extensions and compilation errors. */
export function composerRequirement(
  input: GenerationRequirementInput,
): (GenerationRequirement & { short?: string }) | null {
  const { recipeId } = input;
  const workflow = enabledExtensionWorkflow(recipeId);
  const source = workflow?.composer?.sourceRequired;
  if (source && !input.referenceCount)
    return {
      field: 'source',
      message: (getLanguage() === 'es' ? source.es : undefined) ?? source.en,
      short: t('composer.require.addSource'),
    };
  const issue = getGenerationRequirement(input, t('composer.ui.addPrompt'));
  if (!issue || workflow) return issue;
  let key: TranslationKey | undefined;
  if (issue.field === 'source') {
    switch (recipeId) {
      case 'remaster':
        return {
          ...issue,
          message: t('composer.require.remaster'),
          short: t('composer.require.addSource'),
        };
      case 'spritesheet':
        return {
          ...issue,
          message: t('composer.require.spritesheet'),
          short: t('composer.require.chooseLook'),
        };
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
    if (recipeId === 'camera')
      return {
        ...issue,
        message: t('composer.require.camera'),
        short: t('composer.require.describeSubject'),
      };
    if (recipeId === 'animation-sequence') key = 'composer.require.motion';
  }
  return key ? { ...issue, message: t(key) } : issue;
}
