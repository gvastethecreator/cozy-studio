import { getRecipePolicy } from './recipePolicies';
import { hasRecipeSource } from './recipePolicies/types';

export interface GenerationRequirement {
  field: 'prompt' | 'source' | 'styles';
  message: string;
}

export interface GenerationRequirementInput {
  recipeId?: string | null;
  prompt?: string;
  referenceCount: number;
  recipeParams?: Record<string, unknown> | null;
  task?: string;
  stylePresetId?: string | null;
}

/** The prompt a run sends: the typed prompt, else the workflow's stand-in for an empty one. */
export function resolveEffectivePrompt(input: GenerationRequirementInput): string {
  return input.prompt?.trim() || (getRecipePolicy(input.recipeId).effectivePrompt?.(input) ?? '');
}

/** Form requirements only. Provider availability and job progress have separate owners. */
export function getGenerationRequirement(
  input: GenerationRequirementInput,
): GenerationRequirement | null {
  const policy = getRecipePolicy(input.recipeId);
  const prompt = resolveEffectivePrompt(input);
  const recipeRequirement = policy.requirement?.(input, prompt);
  if (recipeRequirement) return recipeRequirement;
  if (!prompt && !hasRecipeSource(input) && !policy.promptOptional) {
    return { field: 'prompt', message: 'Add a prompt or image.' };
  }
  return null;
}

export function getGenerationOutputSummary(
  recipeId: string | null | undefined,
  params: Record<string, unknown> | null | undefined,
  count: number,
) {
  const policy = getRecipePolicy(recipeId);
  if (policy.outputSummary) return policy.outputSummary(params, count);
  return `${count} ${count === 1 ? 'image' : 'images'}`;
}
