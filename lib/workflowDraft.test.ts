import { expect, it } from 'vitest';
import { DEFAULT_GENERATION_CONFIG } from '../constants';
import { workflowOutputBackground } from '../packages/shared/src/extensionApi/workflows';
import type {
  CodeExtensionListItem,
  CodeExtensionListWorkflow,
} from '../packages/shared/src/extensionApi/api';
import { resolveGenerationBackground } from './generationBackground';
import { workflowDraft } from './workflowDraft';
import { checkedWorkflowControls, readExtensionWorkflowParams } from './workflowControls';
import { workflowAliases, setExtensionRecipes } from './recipeIds';
import { extensionDiscoveryEntries } from './recipeDiscoveryProjection';
import { resolveRecipeAliasHashSegment, resolveRecipeRouteHashSegment } from './recipeAliases';
import { getRecipeDraft } from './recipeModules/registry';

it('keeps reviewed controls per mode and shares only the subject and references', () => {
  const workflow: CodeExtensionListWorkflow = {
    recipeId: 'example.fixture-workflow/sketch',
    aliases: ['fixture-outline', 'fixture-shade'],
    labels: { en: { title: 'Sketch', description: '' } },
    paramsVersion: 1,
    parameters: 'schema.json',
    tasks: { default: 'image_generate', supported: ['image_generate'] },
    mcp: 'ui-only',
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: { type: 'string', enum: ['outline', 'shade'] },
        actionId: { type: 'string' },
        subject: { type: 'string' },
        color: { type: 'string' },
        ratio: { type: 'string' },
        strength: { type: 'number', maximum: 4 },
        additionalPrompt: { type: 'string' },
      },
    },
    views: [
      {
        mode: 'outline',
        alias: 'fixture-outline',
        actions: ['line', 'dash'],
        defaults: { strength: 1 },
      },
      {
        mode: 'shade',
        alias: 'fixture-shade',
        actions: ['fill'],
        requiresSource: true,
        sheetFillParam: 'color',
        aspectParam: 'ratio',
        defaults: { color: '#fff' },
      },
    ],
  };
  const labels = {
    en: { title: 'Outline', description: '' },
    es: { title: 'Contorno', description: '' },
  };
  const extension = {
    id: 'example.fixture-workflow',
    state: 'enabled',
    workflows: [{ ...workflow, views: workflow.views!.map((view) => ({ ...view, labels })) }],
  } as CodeExtensionListItem;
  const alias = workflowAliases([extension])[0];
  expect(alias.hashSegments).toEqual([
    'fixture-outline',
    'example.fixture-workflow/sketch/outline',
  ]);
  try {
    setExtensionRecipes([extension]);
    for (const hash of alias.hashSegments)
      expect(resolveRecipeAliasHashSegment(hash)).toMatchObject({ id: alias.id, view: 'outline' });
    expect(resolveRecipeRouteHashSegment(workflow.recipeId, alias.id)).toBe(alias.id);
    expect(getRecipeDraft(workflow.recipeId)).toBeDefined();
    expect(extensionDiscoveryEntries([extension], 'es', () => 'card')[1]).toMatchObject({
      title: 'Contorno',
      routeAliasId: alias.id,
      targetRecipeId: workflow.recipeId,
    });
  } finally {
    setExtensionRecipes([]);
  }
  expect(resolveRecipeAliasHashSegment(alias.id)).toBeNull();
  const other = {
    ...extension,
    id: 'example.other',
    workflows: [{ ...workflow, recipeId: 'fixture-outline', aliases: undefined, views: undefined }],
  };
  expect(workflowAliases([extension, other]).map((view) => view.id)).toEqual(['fixture-shade']);
  const draft = workflowDraft(workflow)!;
  const original = draft.activate(DEFAULT_GENERATION_CONFIG, 'outline');
  const edited = draft.actions!.edit(original, {
    mode: 'outline',
    actionId: 'dash',
    strength: 3,
    subject: 'owl',
    additionalPrompt: 'extra',
    batchCount: 3,
  });
  const shade = draft.activate(edited, 'shade');
  expect(shade).toMatchObject({
    prompt: '',
    batchCount: 1,
    recipeParams: { mode: 'shade', actionId: 'fill', subject: 'owl' },
  });
  expect(draft.actions!.project(shade, 'fill')).toBeNull();
  expect(draft.actions!.project(edited, 'fill')).toBeNull();
  expect(draft.actions!.project(edited, 'line')?.recipeParams?.actionId).toBe('line');
  expect(checkedWorkflowControls(workflow, { mode: 'outline', strength: 5 })).toBeNull();
  const outdated = { mode: 'outline', actionId: 'dash', strength: 5, removed: true };
  expect(readExtensionWorkflowParams(workflow, outdated)).toEqual({
    mode: 'outline',
    actionId: 'dash',
  });
  expect(checkedWorkflowControls(workflow, outdated)).toBeNull();
  const filled = draft.actions!.edit(shade, { ...shade.recipeParams, subject: 'fox' });
  const restored = draft.activate(filled, 'outline');
  expect(restored).toMatchObject({
    prompt: 'extra',
    batchCount: 3,
    recipeParams: { actionId: 'dash', strength: 3, subject: 'fox' },
  });
  expect(restored.attachments).toBe(original.attachments);
  const loaded = draft.restore(restored, {
    ...restored,
    prompt: 'compiled prompt',
    recipeParams: {
      mode: 'shade',
      actionId: 'fill',
      subject: 'fox',
      additionalPrompt: 'sunset',
      ratio: '16:9',
    },
  });
  expect(loaded).toMatchObject({ prompt: 'sunset', aspectRatio: '16:9' });
  expect(draft.activate(loaded, 'outline')).toMatchObject({ prompt: 'extra', batchCount: 3 });
  expect(workflowOutputBackground(workflow, 'auto', shade.recipeParams!)).toBe('opaque');
  expect(workflowOutputBackground(workflow, 'transparent', shade.recipeParams!)).toBe(
    'transparent',
  );
  expect(workflowOutputBackground(workflow, 'auto', restored.recipeParams!)).toBe('auto');
  const ruled: CodeExtensionListWorkflow = {
    ...workflow,
    output: {
      backgroundRules: [
        { when: { transparent: true, removal: 'matte' }, background: 'opaque', ifUnset: true },
        { when: { transparent: true }, background: 'transparent', ifUnset: true },
        { when: { fill: 'solid' }, background: 'opaque' },
      ],
    },
  };
  const controls = { transparent: true, removal: 'matte' };
  expect(workflowOutputBackground(ruled, 'auto', controls)).toBe('opaque');
  expect(workflowOutputBackground(ruled, 'auto', { transparent: true })).toBe('transparent');
  expect(workflowOutputBackground(ruled, 'auto', controls, 'workflow')).toBe('auto');
  expect(workflowOutputBackground(ruled, 'auto', { fill: 'solid' }, 'workflow')).toBe('opaque');
  expect(workflowOutputBackground(ruled, 'auto', controls, 'transparent')).toBe('transparent');
  try {
    setExtensionRecipes([
      {
        ...extension,
        workflows: [
          {
            ...ruled,
            schema: {
              type: 'object',
              additionalProperties: false,
              properties: {
                transparent: { type: 'boolean', default: true },
                removal: { type: 'string' },
              },
            },
          },
        ],
      },
    ]);
    const config = { ...DEFAULT_GENERATION_CONFIG, recipeId: ruled.recipeId, recipeParams: {} };
    expect(resolveGenerationBackground(config)).toBe('transparent');
    expect(resolveGenerationBackground({ ...config, recipeParams: controls })).toBe('opaque');
    expect(resolveGenerationBackground({ ...config, outputBackground: 'workflow' })).toBe('auto');
  } finally {
    setExtensionRecipes([]);
  }
});
