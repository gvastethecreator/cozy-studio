import { describe, expect, it } from 'vitest';
import { buildImageRecipeRestorePlan } from './useLoadImageRecipe';

const workflow = {
  recipeId: 'fixture.tool',
  labels: { en: { title: 'Fixture Tool', description: 'Synthetic' } },
  paramsVersion: 2,
  schema: {
    type: 'object',
    properties: { strength: { type: 'number', default: 1 }, mode: { enum: ['a', 'b'] } },
  },
};
const extension = (state: string) =>
  [{ id: 'fixture.ext', title: 'Fixture Ext', state, workflows: [workflow] }] as never;
const inspection = (recipe: Record<string, unknown>) =>
  ({
    references: [],
    recipe: {
      prompt: 'a lamp',
      negativePrompt: null,
      styles: [],
      aspectRatio: null,
      imageSize: null,
      background: null,
      recipeId: 'fixture.tool',
      workflow: { extensionId: 'fixture.ext', version: '1.0.0', paramsVersion: 1 },
      controls: { power: 3, mode: 'a' },
      ...recipe,
    },
  }) as never;
const config = { prompt: '', attachments: [], aspectRatio: '1:1' } as never;

describe('load recipe of a workflow extension', () => {
  it('runs upgradeParams for an older image and names the keys it drops', async () => {
    const plan = await buildImageRecipeRestorePlan(inspection({}), config, {
      extensions: extension('enabled'),
      upgradeParams: async (_claim, controls) => ({ strength: controls.power, mode: 'zzz' }),
    });
    expect(plan?.config.recipeParams).toEqual({ strength: 3 });
    expect(plan?.warnings.workflow).toMatchObject({ kind: 'older', dropped: ['mode'] });
  });

  it('falls back to the keys that fit when upgradeParams throws', async () => {
    const plan = await buildImageRecipeRestorePlan(inspection({}), config, {
      extensions: extension('enabled'),
      upgradeParams: async () => {
        throw new Error('boom');
      },
    });
    expect(plan?.config.recipeParams).toEqual({ mode: 'a' });
    expect(plan?.warnings.workflow).toMatchObject({ upgradeFailure: 'boom', dropped: ['power'] });
  });

  it('offers Get for a published extension and names an unknown workflow plainly', async () => {
    const get = await buildImageRecipeRestorePlan(inspection({}), config, {
      extensions: [],
      findAvailableExtension: async () => 'Fixture Ext',
    });
    expect(get?.warnings.workflow).toMatchObject({ kind: 'get', extensionId: 'fixture.ext' });
    const unknown = await buildImageRecipeRestorePlan(inspection({}), config, {
      extensions: [],
      findAvailableExtension: async () => null,
    });
    expect(unknown?.warnings).toMatchObject({ workflow: null, missingWorkflow: 'fixture.tool' });
  });
});
