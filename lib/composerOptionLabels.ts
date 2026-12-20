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
  if (!issue || recipeId !== 'styles') return issue;
  if (issue.field === 'source') return { ...issue, message: t('composer.require.preserve') };
  if (issue.field === 'styles' && !input.recipeParams?.intentionalCompileError)
    return { ...issue, message: t('composer.require.styles') };
  return issue;
}
