import { Effect } from 'effect';
import { providerSync } from '../providerEffect';
import { describe, expect, it } from 'vitest';

import {
  createGenerationTaskSpec,
  createRecipeProviderDirectives,
} from '../../../../../packages/shared/src/index';
import {
  CODEX_IMAGEGEN_DENOISE_INSTRUCTION,
  compileCodexImagegenInput,
  createCodexGenerationProvider,
} from './codexProvider';
import { compileChatgptImageInput } from '../openaiImageInput';
import { buildGenerationTaskSpecFromRecipe } from '../../../../../lib/recipeModules/index';
import { DEFAULT_GENERATION_CONFIG } from '../../../../../constants';
import type { CodexTurn, TurnParams, TurnResult } from '../../codex/turn';
import { SubscriptionHttpError } from '../subscriptionHttpError';

function createTurnResult(overrides: Partial<TurnResult> = {}): TurnResult {
  return {
    assets: [],
    transcript: 'transcripts/job-1/events.jsonl',
    turnId: 'turn-1',
    threadId: 'thread-1',
    durationMs: 25,
    ...overrides,
  };
}

describe('codex generation provider', () => {
  it('compiles a compact Codex provider input from the job delta', () => {
    const compiled = compileCodexImagegenInput({
      id: 'job-1',
      workspaceId: 'workspace-1',
      prompt: 'Prompt:\nsmall brass key\n\nAspect ratio: 2:3',
      execution: null,
    });

    expect(compiled.providerId).toBe('codex');
    expect(compiled.payloadKind).toBe('codex_prompt');
    expect(compiled.task).toBe('image_generate');
    expect(compiled.audit.omittedStableInstructions).toBe(true);
    expect(compiled.payload.text).toContain('Task: image_generate');
    expect(compiled.payload.text).toContain('small brass key');
    expect(compiled.payload.text.endsWith(CODEX_IMAGEGEN_DENOISE_INSTRUCTION)).toBe(true);
    expect(compiled.payload.text).not.toContain('Generate exactly one portrait image');
  });

  it('compiles from the durable source Generation Task Spec when present', () => {
    const sourceSpec = createGenerationTaskSpec({
      id: 'spec-1',
      task: 'style_preset_card',
      providerId: 'codex',
      prompt: 'glass owl on a plinth',
      negativePrompt: 'text, watermark',
      recipeId: 'styles',
      recipeParams: { presetId: 'SPXI-006' },
      stylePresetId: 'SPXI-006',
      output: {
        aspectRatio: '2:3',
        imageSize: '1024x1536',
      },
    });

    const compiled = compileCodexImagegenInput({
      id: 'job-1',
      workspaceId: 'workspace-1',
      prompt: 'Prompt text after reference processing',
      execution: null,
      providerId: 'codex',
      sourceSpec,
    });

    expect(compiled.sourceSpecId).toBe('spec-1');
    expect(compiled.task).toBe('style_preset_card');
    expect(compiled.payload.text).toContain('Task: style_preset_card');
    expect(compiled.payload.text).toContain('glass owl on a plinth');
    expect(compiled.payload.text).toContain('Avoid:');
    expect(compiled.payload.text).toContain('text, watermark');
    expect(compiled.payload.text).not.toContain('Style preset: SPXI-006');
    expect(compiled.payload.text).not.toContain('Prompt text after reference processing');
  });

  it('prefers compact recipe provider directives over legacy Recipe Context text', () => {
    const sourceSpec = createGenerationTaskSpec({
      id: 'spec-style',
      task: 'style_preset_card',
      providerId: 'codex',
      prompt: 'glass owl on a plinth',
      recipeId: 'styles',
      recipeParams: { presetId: 'SPXI-006' },
      metadata: {
        recipeContext: 'legacy context should stay out of compiled text',
        recipeProviderDirectives: createRecipeProviderDirectives({
          recipeId: 'styles',
          title: 'Styles',
          sections: [
            {
              title: 'Visual DNA',
              directives: [{ label: 'Core Aesthetic', value: 'polished glass' }],
            },
          ],
        }),
      },
    });

    const compiled = compileCodexImagegenInput({
      id: 'job-style',
      workspaceId: 'workspace-1',
      prompt: 'unused fallback prompt',
      execution: null,
      sourceSpec,
    });

    expect(compiled.payload.text).toContain('Recipe directives:');
    expect(compiled.payload.text).toContain('- Core Aesthetic: polished glass');
    expect(compiled.payload.text).not.toContain('legacy context should stay out');

    // A stored spec from before directives existed still replays its Recipe Context.
    const legacy = compileCodexImagegenInput({
      id: 'job-style-legacy',
      workspaceId: 'workspace-1',
      prompt: 'unused fallback prompt',
      execution: null,
      sourceSpec: {
        ...sourceSpec,
        metadata: { recipeContext: '--- CODEX RECIPE CONTEXT ---\nrecipe: styles' },
      },
    });
    expect(legacy.payload.text).toContain('Recipe instructions:\n--- CODEX RECIPE CONTEXT ---');
    expect(legacy.payload.text).not.toContain('Recipe directives:');
  });

  it('passes the compiled Intentional style plan into a new ChatGPT HTTP job', () => {
    const sourceSpec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-intentional-style',
      providerId: 'chatgpt',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'A blue bicycle outside a grocery.',
        recipeId: 'styles',
        recipeParams: {
          presetId: 'SPXO-081',
          presetName: 'Steampunk',
          compilerVersion: 'intentional-styles/1.0.0',
          styleRequestHash: 'test-hash',
          effectivePrompt:
            'Keep the blue bicycle. Use functional brass gearing and subordinate steam vents.',
          selectedStyles: [{ presetId: 'SPXO-081', presetName: 'Steampunk' }],
        },
      },
    });
    const compiled = compileChatgptImageInput({
      id: 'job-intentional-style',
      workspaceId: 'workspace-1',
      prompt: sourceSpec.prompt,
      execution: null,
      sourceSpec,
    });

    expect(compiled.payload.text).toContain('functional brass gearing');
    expect(compiled.payload.text).toContain('Keep the blue bicycle.');
    expect(compiled.payload.text).toContain('Recipe directives:');
    expect(compiled.payload.text).not.toContain(CODEX_IMAGEGEN_DENOISE_INSTRUCTION);
    expect(compiled.payload.text).not.toContain('Style Slot 1');
  });

  it('leaves out the Codex denoise where it fights the requested detail', () => {
    const compile = (prompt: string, recipeId: 'remaster' | null) =>
      compileCodexImagegenInput({
        id: 'job-denoise',
        workspaceId: 'workspace-1',
        prompt,
        execution: null,
        sourceSpec: createGenerationTaskSpec({
          id: 'spec-denoise',
          task: 'image_generate',
          providerId: 'codex',
          prompt,
          recipeId,
        }),
      }).payload.text;

    expect(compile('a quiet harbor at dawn', null)).toContain(CODEX_IMAGEGEN_DENOISE_INSTRUCTION);
    expect(compile('a harbor shot on grainy 35mm film', null)).not.toContain(
      CODEX_IMAGEGEN_DENOISE_INSTRUCTION,
    );
    expect(compile('Restore and remaster the provided image.', 'remaster')).not.toContain(
      CODEX_IMAGEGEN_DENOISE_INSTRUCTION,
    );
  });

  it('keeps image-guided style transfer prompts compact and free of legacy recipe context', () => {
    const sourceSpec = createGenerationTaskSpec({
      id: 'spec-style-ref',
      task: 'image_generate',
      providerId: 'codex',
      prompt: 'Apply the selected style using the provided reference image.',
      negativePrompt: 'explicit, harsh',
      recipeId: 'styles',
      recipeParams: { presetId: 'SPXA-069' },
      stylePresetId: 'SPXA-069',
      assets: [
        {
          role: 'reference',
          name: 'download.jpg',
          localPath: 'D:/AI-Studio-Library/references/job-1/download.jpg',
          strength: 0.15,
        },
      ],
      output: {
        imageSize: '1K',
        aspectRatio: '1:1',
      },
      metadata: {
        recipeContext: '--- CODEX RECIPE CONTEXT --- legacy block should stay out',
        recipeProviderDirectives: createRecipeProviderDirectives({
          recipeId: 'styles',
          title: 'Styles',
          sections: [
            {
              title: 'Application',
              directives: [
                { label: 'Target Style', value: 'Boudoir Photography' },
                { label: 'Mode', value: 'CREATIVE_REIMAGINING' },
                {
                  label: 'Role Instruction',
                  value: 'Treat the input image as a rough concept sketch only.',
                },
              ],
            },
          ],
        }),
      },
    });

    const compiled = compileCodexImagegenInput({
      id: 'job-style-ref',
      workspaceId: 'workspace-1',
      prompt: 'Image-guided generation',
      execution: null,
      sourceSpec,
    });

    expect(compiled.payload.text).toContain(
      'Prompt:\nApply the selected style using the provided reference image.',
    );
    expect(compiled.payload.text).toContain('Recipe directives:');
    expect(compiled.payload.text).toContain('- Target Style: Boudoir Photography');
    expect(compiled.payload.text).toContain('Avoid:\nexplicit, harsh');
    expect(compiled.payload.text).toContain(
      'Reference image file: D:/AI-Studio-Library/references/job-1/download.jpg (download.jpg, strength 0.15)',
    );
    expect(compiled.payload.text).toContain('Image size: 1K');
    expect(compiled.payload.text).toContain('Aspect ratio: 1:1');
    expect(compiled.payload.text.endsWith(CODEX_IMAGEGEN_DENOISE_INSTRUCTION)).toBe(true);
    expect(compiled.payload.text).not.toContain('CODEX RECIPE CONTEXT');
    expect(compiled.payload.text).not.toContain('Recipe instructions:');
    expect(compiled.payload.text).not.toContain('Image-guided generation');
    expect(compiled.payload.text).not.toContain('Recipe Module');
    expect(compiled.payload.text).not.toContain('Preset ID');
    expect(compiled.payload.text).not.toContain('SPXA-069');
    expect(compiled.payload.text).not.toContain('Recipe: styles');
    expect(compiled.payload.text).not.toContain('Style preset:');
    expect(compiled.payload.text).not.toContain('ImageGen output size');
    expect(compiled.payload.imageInputs).toEqual([
      {
        type: 'localImage',
        path: 'D:/AI-Studio-Library/references/job-1/download.jpg',
      },
    ]);

    // ChatGPT receives the image itself. Its text names the image by order, not by local path.
    const chatgpt = compileChatgptImageInput({
      id: 'job-style-ref-chatgpt',
      workspaceId: 'workspace-1',
      prompt: 'Image-guided generation',
      execution: null,
      sourceSpec,
    });
    expect(chatgpt.payload.text).toContain(
      'Attached images, in order:\n1. download.jpg (reference)',
    );
    expect(chatgpt.payload.text).not.toContain('D:/AI-Studio-Library');
    expect(chatgpt.payload.imageInputs).toEqual(compiled.payload.imageInputs);
  });

  it('includes persisted local asset paths from the durable Generation Task Spec', () => {
    const sourceSpec = createGenerationTaskSpec({
      id: 'spec-refs',
      task: 'image_generate',
      providerId: 'codex',
      prompt: 'Create a dramatic cinematic frame.',
      assets: [
        {
          role: 'input',
          name: 'source.png',
          localPath: 'D:/AI-Studio-Library/references/job-1/source.png',
          strength: 1,
        },
        {
          role: 'reference',
          name: 'moodboard.png',
          localPath: 'D:/AI-Studio-Library/references/job-1/moodboard.png',
          strength: 0.4,
        },
      ],
    });

    const compiled = compileCodexImagegenInput({
      id: 'job-refs',
      workspaceId: 'workspace-1',
      prompt: 'Prompt text after backend reference persistence',
      execution: null,
      sourceSpec,
    });

    expect(compiled.payload.text).toContain('Local assets:');
    expect(compiled.payload.text).toContain(
      'Input image file: D:/AI-Studio-Library/references/job-1/source.png',
    );
    expect(compiled.payload.text).toContain(
      'Reference image file: D:/AI-Studio-Library/references/job-1/moodboard.png (moodboard.png, strength 0.40)',
    );
    expect(compiled.payload.imageInputs).toEqual([
      {
        type: 'localImage',
        path: 'D:/AI-Studio-Library/references/job-1/source.png',
      },
      {
        type: 'localImage',
        path: 'D:/AI-Studio-Library/references/job-1/moodboard.png',
      },
    ]);
  });

  it('adds a variation brief when the source spec requests fresher output diversity', () => {
    const sourceSpec = createGenerationTaskSpec({
      id: 'spec-var',
      task: 'image_generate',
      providerId: 'codex',
      prompt: 'retro sci-fi heroine portrait',
      metadata: {
        variationBrief: 'Treat this as a fresh interpretation of the brief.',
      },
    });

    const compiled = compileCodexImagegenInput({
      id: 'job-var',
      workspaceId: 'workspace-1',
      prompt: 'fallback',
      execution: null,
      sourceSpec,
    });

    expect(compiled.payload.text).toContain('Variation brief:');
    expect(compiled.payload.text).toContain('fresh interpretation');
  });

  it('adds structured quality intent before recipe directives', () => {
    const sourceSpec = createGenerationTaskSpec({
      id: 'spec-quality',
      task: 'image_generate',
      providerId: 'codex',
      prompt: 'glass owl on a plinth',
      quality: {
        qualityPresetId: 'product_or_ui_asset',
        subject: 'glass owl',
        composition: 'centered three-quarter product view',
        constraints: ['clean silhouette'],
      },
      metadata: {
        recipeProviderDirectives: createRecipeProviderDirectives({
          recipeId: 'styles',
          title: 'Styles',
          sections: [
            {
              title: 'Visual DNA',
              directives: [{ label: 'Core Aesthetic', value: 'polished glass' }],
            },
          ],
        }),
      },
    });

    const compiled = compileCodexImagegenInput({
      id: 'job-quality',
      workspaceId: 'workspace-1',
      prompt: 'fallback',
      execution: null,
      sourceSpec,
    });

    expect(compiled.payload.text).toContain('Quality preset:\nproduct_or_ui_asset');
    expect(compiled.payload.text).toContain('- Subject: glass owl');
    expect(compiled.payload.text).toContain('- Constraint: clean silhouette');
    expect(compiled.payload.text.indexOf('Quality intent:')).toBeLessThan(
      compiled.payload.text.indexOf('Recipe directives:'),
    );
  });

  it('delegates execution to the Codex Product Runtime with compiled input text', async () => {
    const calls: TurnParams[] = [];
    const turn: CodexTurn = {
      runTurn(params) {
        return providerSync(() => {
          calls.push(params);
          return createTurnResult({
            assets: [{ type: 'file', sourcePath: 'out.png', mimeType: 'image/png' }],
          });
        });
      },
    };
    const provider = createCodexGenerationProvider({
      turn,
      isHttpReady: () => true,
      canUseCli: () => true,
    });

    const result = await Effect.runPromise(
      Effect.scoped(
        provider.run({
          id: 'job-2',
          checkpointRemoteExecution: () => {},
          workspaceId: 'workspace-1',
          prompt: 'Prompt:\nsmall brass key',
          execution: {
            model: 'gpt-5.4',
            reasoningEffort: 'low',
            providerOptions: { codex: { transport: 'codex_app_server' } },
          },
        }),
      ),
    );

    expect(result.assets).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      jobId: 'job-2',
      prompt: 'Prompt:\nsmall brass key',
    });
    expect(calls[0].compiledInput?.payload.text).toContain('Task: image_generate');
    await expect(
      Effect.runPromise(
        Effect.scoped(
          provider.run({
            id: 'job-2',
            workspaceId: 'workspace-1',
            prompt: 'fixture',
            execution: calls[0].execution,
            remoteExecution: { providerId: 'codex', phase: 'submitting', startedAt: 1 },
          }),
        ),
      ),
    ).rejects.toThrow(/already have received/);
    expect(calls).toHaveLength(1);
  });

  it('keeps the accepted HTTP route even when the adapter reports a fallback-eligible error', async () => {
    const calls: string[] = [];
    const turn: CodexTurn = {
      runTurn() {
        return providerSync(() => {
          calls.push('cli');
          return createTurnResult({
            assets: [{ type: 'file', sourcePath: 'out.png', mimeType: 'image/png' }],
          });
        });
      },
    };
    const provider = createCodexGenerationProvider({
      turn,
      isHttpReady: () => true,
      canUseCli: () => true,
      runHttp: () =>
        providerSync(() => {
          calls.push('http');
          throw new SubscriptionHttpError('no image', {
            code: 'empty_response',
            fallbackAllowed: true,
          });
        }),
    });
    await expect(
      Effect.runPromise(
        Effect.scoped(
          provider.run({
            id: 'job-fallback',
            workspaceId: 'workspace-1',
            prompt: 'Prompt:\nkey',
            execution: {
              model: 'gpt-5.5',
              reasoningEffort: 'provider_default',
              providerOptions: { codex: { transport: 'subscription_http' } },
            },
          }),
        ),
      ),
    ).rejects.toThrow('no image');
    expect(calls).toEqual(['http']);
  });
});
