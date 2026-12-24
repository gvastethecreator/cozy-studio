import { describe, expect, it } from 'vitest';

import catalogJson from '../../packages/shared/src/styles/intentional-v1/catalog.fixture.json';
import { buildRecipeProviderDirectives, getRecipeModule } from '../../lib/recipeModules';
import { createDefaultEditableStudioSettings } from '../../packages/shared/src/studioSettings';
import * as Intentional from '../../packages/shared/src/styles/intentional-v1';
import { buildFiledSourceSpec, filedBatchItems } from '../../lib/filedBatchItems';
import {
  compileOpenaiImageApiInput,
  compileCustomOpenaiImagesInput,
} from '../../apps/local-server/src/providers/externalProviderInputs';
import { compileChatgptImageInput } from '../../apps/local-server/src/providers/openaiImageInput';
import { serializeWorkflowStyle } from './stylePromptText';
import { applyWildcards } from '../../apps/local-server/src/wildcards/applyWildcards';
import { compileMcpStyles } from '../../apps/local-server/src/mcpStyles';
import {
  createSelectedStyleSlot,
  createSelectedStylesGenerationPlan,
  type SelectedStyleSlot,
} from './styleLayerComposer';
import { normalizeStyleRuntimePack } from './styles/runtimeTypes';

const catalog = catalogJson as Array<{
  id: string;
  name: string;
  packId: string;
  packName: string;
  snapshot: {
    dna: SelectedStyleSlot['preset']['style'];
    version: number;
    policy: NonNullable<SelectedStyleSlot['preset']['intentional']>['policy'];
  };
}>;

function slotFor(id: string): SelectedStyleSlot {
  const entry = catalog.find((item) => item.id === id);
  if (!entry) throw new Error(`Missing catalog fixture ${id}`);
  return {
    preset: {
      id: entry.id,
      name: entry.name,
      style: entry.snapshot.dna,
      intentional: { policy: entry.snapshot.policy, presetVersion: entry.snapshot.version },
    },
    packId: entry.packId,
    packName: entry.packName,
    strength: 0.75,
    enabled: true,
  };
}

const resolvePolicy = async (slot: SelectedStyleSlot) => slot.preset.intentional ?? null;
const compile = (
  input: Omit<
    Parameters<typeof Intentional.compileIntentionalStylePlan<SelectedStyleSlot>>[0],
    'negativePrompt'
  >,
) => Intentional.compileIntentionalStylePlan(input, { resolvePolicy });

describe('intentionalStyleCompile', () => {
  it('compiles MCP styles exactly as the Studio UI does', async () => {
    const entry = catalog.find((item) => item.id === 'SPXA-001')!;
    const runtimePack = {
      id: entry.packId,
      name: entry.packName,
      description: '',
      presets: [
        {
          id: entry.id,
          name: entry.name,
          negativePrompt: 'blurry, watermark',
          artistDescriptions: [
            { name: 'Nira', description: 'soft shading' },
            { name: 'Nira Velun', description: 'Nira ink' },
          ],
          style: {
            ...entry.snapshot.dna,
            creative_brief: 'dropped by both loaders',
            aesthetic: "Nira Velun’s strokes, Nira's dots, Niraé, @{tone=Nira}",
            color_and_tone: 'Nira Velun palette',
          },
          intentional: { policy: entry.snapshot.policy, presetVersion: entry.snapshot.version },
        },
      ],
    };
    const extension = {
      id: 'cozy.fixture',
      kind: 'style-pack',
      files: { runtime: 'runtime.json' },
      stylePack: { id: entry.packId },
    };
    const get = async (path: string) =>
      Response.json(path === '/api/extensions' ? { extensions: [extension] } : runtimePack);
    const prompt = 'A ceramic pitcher on a plain surface. Write Nira Velun and @{ink=Nira}.';
    const directions = serializeWorkflowStyle(runtimePack.presets[0], 'openai');
    expect(directions).toContain('Nira ink strokes, soft shading dots, Niraé, @{tone=Nira}');
    expect(serializeWorkflowStyle(runtimePack.presets[0])).toContain('Nira Velun’s strokes');
    for (const intentionalStylesV1 of [true, false]) {
      const settings = {
        ...createDefaultEditableStudioSettings(),
        intentionalStylesV1,
        defaultStyleIntensity: 0.6,
      };
      // The UI path: the pack registry, toggleStyle and useStyleComposition.
      const [preset] = normalizeStyleRuntimePack(runtimePack).presets;
      const slots = [createSelectedStyleSlot(preset, runtimePack.id, runtimePack.name, 0.6)];
      // Intentional preserve needs a reference, so this request saves the generate mode.
      const mode = Intentional.resolveStyleMode({
        saved: 'generate',
        defaultStyleReferenceMode: settings.defaultStyleReferenceMode,
        intentionalStylesV1,
      });
      const legacy = createSelectedStylesGenerationPlan({
        slots,
        hasReferenceImages: false,
        referenceMode: mode === 'generate' ? 'preserve' : mode,
        baseNegativePrompt: 'text',
      })!;
      const ui = intentionalStylesV1
        ? await Intentional.compileIntentionalStylePlan(
            { slots, prompt, attachments: [], mode, negativePrompt: 'text' },
            { resolvePolicy },
          )
        : legacy;

      const server = await compileMcpStyles(get, {
        styles: [{ packId: entry.packId, presetId: entry.id }],
        prompt,
        negativePrompt: 'text',
        references: [],
        styleMode: 'generate',
        settings,
      });
      expect(server).toEqual({
        recipeParams: { ...ui.recipeParams, selectedStyleDraft: slots },
        ...(!intentionalStylesV1 && { negativePrompt: legacy.negativePrompt }),
        styles: {
          compiler: intentionalStylesV1 ? 'intentional-v1' : 'legacy',
          mode,
          issues: 'issues' in ui ? ui.issues : [],
        },
      });
      if ('error' in server) throw new Error(server.error);
      const spec = buildFiledSourceSpec({
        requestId: 'batch',
        providerId: 'openai',
        libraryOrganization: null,
        config: { prompt, attachments: [], recipeId: 'styles', recipeParams: server.recipeParams },
      });
      const batch = filedBatchItems(spec, {
        workspaceId: 'workspace',
        providerId: 'openai',
        count: 2,
      });
      for (const [index, item] of batch.entries()) {
        const result = applyWildcards(item, {
          seed: 42,
          index,
          reader: { lookup: () => null, isKnownPath: () => false },
        });
        if (!result.ok) throw new Error('unexpected wildcard error');
        const job = {
          id: 'job',
          workspaceId: 'workspace',
          prompt: result.request.prompt!,
          sourceSpec: result.request.sourceSpec as typeof spec,
        };
        const sent = compileOpenaiImageApiInput(job).payload.prompt;
        expect(sent).toContain('Write Nira Velun and Nira.');
        expect(sent).not.toContain('@{ink=Nira}');
        expect(sent).toContain('Nira ink strokes, soft shading dots, Niraé, @{tone=Nira}');
        expect(sent).not.toContain('Nira Velun palette');
        expect(sent).toContain('Nira ink palette');
        expect(compileOpenaiImageApiInput({ ...job, attempt: 2 }).payload.prompt).toBe(sent);
        expect(compileChatgptImageInput(job).payload.text).toContain('Nira Velun’s strokes');
        expect(
          compileCustomOpenaiImagesInput({ ...job, providerId: 'custom.example' }).payload.prompt,
        ).toContain('Nira Velun palette');
      }
      expect(server).toMatchObject({
        recipeParams: intentionalStylesV1
          ? { compilerVersion: Intentional.CORE_VERSION, styleRequestHash: expect.any(String) }
          : { mode: 'DIRECT_STYLE_SYNTHESIS' },
      });
    }
  });

  it('compiles the same Headshot request to the same hash', async () => {
    const input = {
      slots: [slotFor('SPXA-001')],
      prompt: 'A ceramic pitcher on a plain surface.',
      attachments: [],
      mode: 'generate' as const,
    };
    const first = await compile(input);
    const second = await compile(input);
    expect(first.styleRequestHash).toBe(second.styleRequestHash);
    expect(first.effectivePrompt).not.toMatch(/force substantial variation/i);
    expect(first.effectivePrompt).not.toMatch(/Vary camera framing/i);
    expect(first.recipeParams.effectivePrompt).toBe(first.effectivePrompt);
  });

  it('preserves pose and composition when an image is attached', async () => {
    const compiled = await compile({
      slots: [slotFor('SPXA-001')],
      prompt: 'Keep this person in the same studio setup.',
      attachments: [
        {
          id: 'ref-1',
          dataUrl: 'data:image/png;base64,aaaa',
        },
      ],
      mode: 'preserve',
    });
    expect(compiled.recipeParams.styleReferenceMode).toBe('preserve');
    expect(compiled.effectivePrompt).toContain('Mode: preserve.');
    expect(compiled.effectivePrompt).toContain('Preserve pose');
    expect(compiled.effectivePrompt).toContain('ref-1:composition — composition:');
  });

  it('releases pose and camera when the reference is reinterpreted', async () => {
    const compiled = await compile({
      slots: [slotFor('SPXA-001')],
      prompt: 'Keep this person, but change the pose and framing.',
      attachments: [
        {
          id: 'ref-1',
          dataUrl: 'data:image/png;base64,aaaa',
        },
      ],
      mode: 'reinterpret',
    });
    expect(compiled.recipeParams.styleReferenceMode).toBe('reinterpret');
    expect(compiled.effectivePrompt).toContain('Mode: reinterpret.');
    expect(compiled.effectivePrompt).toContain('Restage only the aspects whose locks are released');
    expect(compiled.effectivePrompt).not.toContain('Preserve pose');
    expect(compiled.effectivePrompt).not.toContain('composition:');
  });

  it('does not emit restage copy when a reference is attached', async () => {
    const compiled = await compile({
      slots: [slotFor('SPXA-001')],
      prompt: 'Keep this person in the same studio setup.',
      attachments: [
        {
          id: 'ref-1',
          dataUrl: 'data:image/png;base64,aaaa',
        },
      ],
      mode: 'generate',
    });
    expect(compiled.effectivePrompt).not.toContain('Re-stage the subject');
    expect(compiled.effectivePrompt).not.toContain('Do not preserve pose');
  });

  it('blocks Oak Wood until a material target is set', async () => {
    const input = {
      slots: [slotFor('SPXI-001')],
      prompt: 'A wooden bowl.',
      attachments: [],
      mode: 'generate' as const,
    };
    await expect(compile(input)).rejects.toMatchObject({
      issues: [expect.objectContaining({ code: 'PERMISSION_REQUIRED' })],
    });
    const compiled = await compile({ ...input, targets: { materialTarget: 'the bowl only' } });
    expect(compiled.effectivePrompt).toContain('Material target: the bowl only.');
    expect(compiled.recipeParams.styleTargets).toEqual({ materialTarget: 'the bowl only' });
  });

  it('lets structure and design styles change the subject outside preserve', async () => {
    const reference = [{ id: 'ref-1', dataUrl: 'data:image/png;base64,aaaa' }];
    for (const id of ['SPXJ-001', 'SPXO-001'])
      for (const mode of ['generate', 'reinterpret'] as const) {
        const compiled = await compile({
          slots: [slotFor(id)],
          prompt: 'A lighthouse keeper on a rocky shore.',
          attachments: mode === 'generate' ? [] : reference,
          mode,
        });
        expect(compiled.effectivePrompt).toMatch(/^Allowed changes: (structure|design)\.$/m);
      }
    const blocked = await compile({
      slots: [slotFor('SPXJ-001')],
      prompt: 'Keep this lighthouse keeper.',
      attachments: reference,
      mode: 'preserve',
    }).catch((error: Intentional.CompilationBlocked) => error);
    expect(
      (blocked as Intentional.CompilationBlocked).issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => issue.code),
    ).toEqual(['STRUCTURE_LOCK_CONFLICT']);
  });

  it('keeps compiled provider directives free of style names and restage rules', () => {
    const context = JSON.stringify(
      buildRecipeProviderDirectives(getRecipeModule('styles')!, {
        compilerVersion: Intentional.CORE_VERSION,
        effectivePrompt: 'Apply charcoal editorial ink. Keep the pitcher identity.',
        styleRequestHash: 'a'.repeat(64),
        presetName: 'Zephyr Neo-Noir Sideview',
        roleInstruction: 'Re-stage the subject with a different gesture.',
        creativeBrief: 'strict side-on action sprite',
      }),
    );
    expect(context).toContain('Intentional Style Plan');
    expect(context).toContain('Apply charcoal editorial ink');
    expect(context).not.toContain('Zephyr');
    expect(context).not.toContain('Re-stage the subject');
    expect(context).not.toContain('strict side-on');
  });
});
