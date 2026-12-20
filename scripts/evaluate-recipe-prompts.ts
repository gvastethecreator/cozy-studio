import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import {
  composeGenerationQualityPromptSections,
  type GenerationTaskSpec,
} from '../packages/shared/src/generationContracts';
import {
  isRecipeProviderDirectives,
  serializeRecipeProviderDirectives,
} from '../packages/shared/src/recipeProviderDirectives';
import { STYLES_EXAMPLE, buildRecipeModuleExampleSpec } from '../lib/recipeModuleExamples';

export interface EvaluationPair {
  recipeId: string;
  recipeTitle: string;
  task: string;
  prompt: string;
  negativePrompt: string;
  stylePresetId: string | null;
  outputSize: string;
  aspectRatio: string;
  variants: EvaluationVariant[];
}

export interface EvaluationVariant {
  name: 'directives' | 'bare';
  promptText: string;
  promptChars: number;
  recipeDirectivesChars: number;
  metadata: EvaluationVariantMetadata;
}

export interface EvaluationVariantMetadata {
  notes: string[];
  usesProviderDirectives: boolean;
  hasStableInstructions: boolean;
}

export interface EvaluationSession {
  sessionId: string;
  createdAt: string;
  pairs: EvaluationPair[];
}

export interface EvaluationSummary {
  totalPairs: number;
  failures: string[];
}

export function createBareVariant(spec: GenerationTaskSpec): EvaluationVariant {
  const parts = [`Task: ${spec.task}`, '', 'Prompt:', spec.prompt];
  const qualitySections = composeGenerationQualityPromptSections(spec);
  if (qualitySections.length > 0) parts.push('', ...qualitySections);
  if (spec.negativePrompt) parts.push('', 'Avoid:', spec.negativePrompt);
  if (spec.recipeId) parts.push('', `Recipe: ${spec.recipeId}`);
  if (spec.stylePresetId) parts.push(`Style preset: ${spec.stylePresetId}`);
  if (spec.output.imageSize) parts.push(`Image size: ${spec.output.imageSize}`);
  if (spec.output.aspectRatio) parts.push(`Aspect ratio: ${spec.output.aspectRatio}`);

  return {
    name: 'bare',
    promptText: parts.join('\n'),
    promptChars: parts.join('\n').length,
    recipeDirectivesChars: 0,
    metadata: {
      notes: ['No recipe enrichment — baseline for quality comparison.'],
      usesProviderDirectives: false,
      hasStableInstructions: false,
    },
  };
}

export function createDirectivesVariant(spec: GenerationTaskSpec): EvaluationVariant {
  const directives = spec.metadata.recipeProviderDirectives;
  const serialized = isRecipeProviderDirectives(directives)
    ? serializeRecipeProviderDirectives(directives)
    : '';
  const parts = [`Task: ${spec.task}`, '', 'Prompt:', spec.prompt];
  const qualitySections = composeGenerationQualityPromptSections(spec);
  if (qualitySections.length > 0) parts.push('', ...qualitySections);
  if (serialized) parts.push('', 'Recipe directives:', serialized);
  if (spec.negativePrompt) parts.push('', 'Avoid:', spec.negativePrompt);
  if (spec.recipeId) parts.push('', `Recipe: ${spec.recipeId}`);
  if (spec.stylePresetId) parts.push(`Style preset: ${spec.stylePresetId}`);
  if (spec.output.imageSize) parts.push(`Image size: ${spec.output.imageSize}`);
  if (spec.output.aspectRatio) parts.push(`Aspect ratio: ${spec.output.aspectRatio}`);

  return {
    name: 'directives',
    promptText: parts.join('\n'),
    promptChars: parts.join('\n').length,
    recipeDirectivesChars: serialized.length,
    metadata: {
      notes: [
        'Uses structured Recipe Provider Directives — compact, machine-readable key-value format.',
        'They are the only recipe text sent to providers.',
      ],
      usesProviderDirectives: true,
      hasStableInstructions: false,
    },
  };
}

export function buildRecipeSpec(moduleIds: string[] = []): GenerationTaskSpec {
  for (const id of moduleIds) {
    if (id !== STYLES_EXAMPLE.moduleId)
      throw new Error(
        `Unknown recipe module: ${id}. Only Styles is available offline (--recipe=styles).`,
      );
  }
  const spec = buildRecipeModuleExampleSpec(STYLES_EXAMPLE);
  delete spec.metadata.recipeModuleExample;
  return { ...spec, id: `eval-${STYLES_EXAMPLE.moduleId}`, providerId: 'codex' };
}

export function evaluateRecipePrompts(moduleIds?: string[]): EvaluationSession {
  const spec = buildRecipeSpec(moduleIds);
  return {
    sessionId: `eval-${Date.now()}`,
    createdAt: new Date().toISOString(),
    pairs: [
      {
        recipeId: STYLES_EXAMPLE.moduleId,
        recipeTitle: STYLES_EXAMPLE.title,
        task: spec.task,
        prompt: spec.prompt,
        negativePrompt: spec.negativePrompt ?? '',
        stylePresetId: spec.stylePresetId,
        outputSize: spec.output.imageSize ?? '',
        aspectRatio: spec.output.aspectRatio ?? '',
        variants: [createBareVariant(spec), createDirectivesVariant(spec)],
      },
    ],
  };
}

export function createEvaluationSummary(session: EvaluationSession): EvaluationSummary {
  const failures: string[] = [];

  if (session.pairs.length === 0) {
    failures.push('No recipe prompt evaluation pairs generated.');
  }

  for (const pair of session.pairs) {
    const variantsByName = new Map(pair.variants.map((variant) => [variant.name, variant]));
    const bare = variantsByName.get('bare');
    const directives = variantsByName.get('directives');

    if (!bare || !directives) {
      failures.push(`${pair.recipeId} missing bare/directives variants.`);
      continue;
    }
    if (!directives.metadata.usesProviderDirectives || directives.recipeDirectivesChars <= 0) {
      failures.push(`${pair.recipeId} directives variant missing Recipe Provider Directives.`);
    }
    if (bare.promptChars >= directives.promptChars) {
      failures.push(`${pair.recipeId} bare prompt is not smaller than directives prompt.`);
    }
  }

  return {
    totalPairs: session.pairs.length,
    failures,
  };
}

export function writeEvaluationReport(session: EvaluationSession, outputDir: string) {
  mkdirSync(outputDir, { recursive: true });

  const jsonPath = path.join(outputDir, `${session.sessionId}.json`);
  writeFileSync(jsonPath, JSON.stringify(session, null, 2), 'utf8');
  console.log(`[eval] report: ${jsonPath}`);

  console.log(`[eval] session=${session.sessionId} pairs=${session.pairs.length}`);
  for (const pair of session.pairs) {
    const variantsByName = new Map(pair.variants.map((v) => [v.name, v]));
    const dirSize = variantsByName.get('directives')?.promptChars ?? 0;
    const bareSize = variantsByName.get('bare')?.promptChars ?? 0;

    console.log(
      `  ${pair.recipeId} (${pair.recipeTitle})` +
        ` bare=${bareSize} directives=${dirSize} recipeText=${dirSize - bareSize}`,
    );
  }
}

if (import.meta.main) {
  const outputArg = process.argv.find((a) => a.startsWith('--out='))?.split('=')[1];
  const recipeFilter = process.argv.reduce<string[]>((acc, a) => {
    if (a.startsWith('--recipe=')) acc.push(a.split('=')[1]);
    return acc;
  }, []);
  const isDryRun = process.argv.includes('--dry-run') || !outputArg;
  const shouldVerify = process.argv.includes('--verify');

  let session: EvaluationSession;
  try {
    session = evaluateRecipePrompts(recipeFilter);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  const summary = createEvaluationSummary(session);

  if (isDryRun) {
    console.log(`[eval] dry-run session=${session.sessionId} pairs=${session.pairs.length}`);
  } else {
    writeEvaluationReport(session, outputArg!);
  }

  if (shouldVerify) {
    console.log(`[eval] verify pairs=${summary.totalPairs} failures=${summary.failures.length}`);
    for (const failure of summary.failures) console.error(`- ${failure}`);
    if (summary.failures.length > 0) process.exitCode = 1;
  }
}
