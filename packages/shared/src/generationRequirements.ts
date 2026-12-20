import { getRecipePolicy } from './recipePolicies';
import { countOutputCells, hasRecipeSource } from './recipePolicies/types';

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
  /** Wildcard lists the prompt names that do not exist (ADR 0021). */
  unknownWildcards?: readonly string[];
}

/**
 * What stops a prompt: lists that do not exist, and variables (`$name`) that repeat before they
 * are defined.
 */
export function unknownWildcardMessage(names: readonly string[]): string {
  const variables = names.filter((name) => name.startsWith('$'));
  const lists = names.filter((name) => !name.startsWith('$'));
  const parts: string[] = [];
  if (lists.length)
    parts.push(
      `Unknown wildcard list: ${lists.join(', ')}. Add it to the Wildcards folder or remove the chip.`,
    );
  if (variables.length)
    parts.push(
      `${variables.join(', ')} is used before it is defined. Define it first with @{$name=list}.`,
    );
  return parts.join(' ');
}

/** The prompt a run sends: the typed prompt, else the workflow's stand-in for an empty one. */
export function resolveEffectivePrompt(input: GenerationRequirementInput): string {
  return input.prompt?.trim() || (getRecipePolicy(input.recipeId).effectivePrompt?.(input) ?? '');
}

/** Form requirements only. Provider availability and job progress have separate owners. */
export function getGenerationRequirement(
  input: GenerationRequirementInput,
  missingPromptMessage = 'Add a prompt or image.',
): GenerationRequirement | null {
  const policy = getRecipePolicy(input.recipeId);
  const prompt = resolveEffectivePrompt(input);
  const recipeRequirement = policy.requirement?.(input, prompt);
  if (recipeRequirement) return recipeRequirement;
  if (input.unknownWildcards?.length) {
    return { field: 'prompt', message: unknownWildcardMessage(input.unknownWildcards) };
  }
  if (!prompt && !hasRecipeSource(input) && !policy.promptOptional) {
    return { field: 'prompt', message: missingPromptMessage };
  }
  return null;
}

export function getGenerationOutputSummary(
  recipeId: string | null | undefined,
  params: Record<string, unknown> | null | undefined,
  count: number,
) {
  const kind = getRecipePolicy(recipeId).outputKind ?? 'images';
  const cells = kind === 'storyboards' || kind === 'sheets' ? countOutputCells(params) : null;
  return { kind, count, cells } as const;
}
