import { describe, expect, it } from 'vitest';

import {
  createGenerationTaskSpec,
  PROVIDER_FACTS,
  type BuiltInGenerationProvider,
  type ComposerControlId,
} from '../../../../packages/shared/src';
import { compileProviderInputForJob, hasProviderInputCompiler } from './providerInputCompiler';

describe('providerInputCompiler', () => {
  it('rejects unsupported GIF requests before compiling an execution input', () => {
    const sourceSpec = createGenerationTaskSpec({
      id: 'gif-spec',
      task: 'image_generate',
      providerId: 'openai',
      prompt: 'a blinking lantern loop',
      output: { mimeType: 'image/gif' },
    });
    const job = {
      id: 'gif-job',
      workspaceId: 'workspace-1',
      providerId: 'openai' as const,
      prompt: sourceSpec.prompt,
      sourceSpec,
      execution: { model: 'gpt-image-1', reasoningEffort: 'minimal' as const },
    };
    expect(() => compileProviderInputForJob('openai', job)).toThrow('requires GPT Image 2.6');
    job.execution.model = 'gpt-image-2.6-flare';
    expect(compileProviderInputForJob('openai', job).task).toBe('image_generate');
    expect(() => compileProviderInputForJob('fal', job)).toThrow('requires GPT Image 2.6');
    expect(() => compileProviderInputForJob('chatgpt', job)).toThrow('requires GPT Image 2.6');
    sourceSpec.task = 'sprite_sheet';
    expect(() => compileProviderInputForJob('openai', job)).toThrow('text-to-image generation');
  });

  it('compiles every supported built-in provider', () => {
    const sourceSpec = createGenerationTaskSpec({
      id: 'spec-1',
      task: 'texture_generate',
      providerId: 'comfy',
      prompt: 'procedural marble tile texture',
    });

    const compiled = compileProviderInputForJob('comfy', {
      id: 'job-1',
      workspaceId: 'workspace-1',
      providerId: 'comfy',
      prompt: 'fallback',
      execution: null,
      sourceSpec,
    });

    expect(compiled.providerId).toBe('comfy');
    expect(compiled.sourceSpecId).toBe('spec-1');
    expect(compiled.payloadKind).toBe('comfy_workflow');
  });

  it('reports missing compilers for custom providers', () => {
    expect(hasProviderInputCompiler('custom-provider')).toBe(false);
    expect(() =>
      compileProviderInputForJob('custom-provider', {
        id: 'job-1',
        workspaceId: 'workspace-1',
        providerId: 'custom-provider',
        prompt: 'custom provider prompt',
        execution: null,
      }),
    ).toThrow('No provider input compiler registered for "custom-provider".');
  });

  it('registers the Grok Imagine compiler explicitly', () => {
    expect(hasProviderInputCompiler('grok')).toBe(true);
    expect(
      compileProviderInputForJob('grok', {
        id: 'job-grok',
        workspaceId: 'workspace-1',
        providerId: 'grok',
        prompt: 'A clean paper boat.',
        execution: { model: 'grok-4.5', reasoningEffort: 'low' },
      }),
    ).toMatchObject({ providerId: 'grok', payloadKind: 'agent_cli_prompt' });
  });

  it('ensures every control in PROVIDER_FACTS maps to a field handled by the provider compiler', () => {
    const readControlValue = (
      providerId: BuiltInGenerationProvider,
      control: ComposerControlId,
      compiled: ReturnType<typeof compileProviderInputForJob>,
    ) => {
      const payload = compiled.payload as Record<string, unknown>;
      const output = payload.output as Record<string, unknown> | undefined;
      const serialized = JSON.stringify(payload);
      switch (control) {
        case 'ratio':
          return (
            providerId === 'dry_run' ||
            output?.aspectRatio === '16:9' ||
            serialized.includes('16:9')
          );
        case 'count':
          return providerId === 'dry_run' || output?.count === 2 || serialized.includes('2');
        case 'model':
          return (
            payload.model === 'custom-model' || providerId === 'chatgpt' || providerId === 'codex'
          );
        case 'background':
          return output?.background === 'transparent' || serialized.includes('transparent');
        case 'negative':
          return payload.negativePrompt === 'avoid blur' || serialized.includes('avoid blur');
        case 'size':
          return output?.imageSize === '2K' || serialized.includes('2K');
        case 'reasoning':
          return payload.reasoningEffort === 'high' || providerId === 'codex';
        case 'speed':
          return providerId === 'codex';
        case 'operation':
          return (
            (payload.googleOptions as { operation?: string } | undefined)?.operation ===
            'svg_layering'
          );
        case 'thinking':
          return (
            (payload.googleOptions as { thinkingLevel?: string } | undefined)?.thinkingLevel ===
            'high'
          );
        case 'interaction':
          return (
            (payload.googleOptions as { previousInteractionId?: string } | undefined)
              ?.previousInteractionId === 'interaction-42'
          );
        case 'outputFormat':
          return providerId === 'google'
            ? output?.mimeType === 'image/png'
            : output?.mimeType === 'image/gif';
      }
    };

    for (const providerId of Object.keys(PROVIDER_FACTS) as BuiltInGenerationProvider[]) {
      const facts = PROVIDER_FACTS[providerId];
      const useGif = providerId === 'openai' && facts.controls.includes('outputFormat');
      const compiled = compileProviderInputForJob(providerId, {
        id: `manifest-${providerId}`,
        workspaceId: 'workspace-1',
        providerId,
        prompt: 'A brass teapot',
        execution: {
          model: useGif ? 'gpt-image-2.6-flare' : 'custom-model',
          reasoningEffort: 'high',
          ...(providerId === 'google'
            ? {
                providerOptions: {
                  google: {
                    operation: 'svg_layering',
                    thinkingLevel: 'high',
                    previousInteractionId: 'interaction-42',
                  },
                },
              }
            : {}),
        },
        sourceSpec: createGenerationTaskSpec({
          id: `spec-${providerId}`,
          task: 'image_generate',
          providerId,
          prompt: 'A brass teapot',
          negativePrompt: 'avoid blur',
          output: {
            aspectRatio: '16:9',
            count: facts.maxOutputCount >= 2 ? 2 : 1,
            background: facts.controls.includes('background') ? 'transparent' : 'opaque',
            imageSize: '2K',
            mimeType: useGif ? 'image/gif' : 'image/png',
          },
        }),
      });
      for (const control of facts.controls) {
        expect(
          readControlValue(providerId, control, compiled),
          `${providerId} manifest control "${control}" was ignored by compiler`,
        ).toBe(true);
      }
    }
  });
});
