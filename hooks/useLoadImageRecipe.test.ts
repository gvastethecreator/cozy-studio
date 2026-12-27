import { afterEach, describe, expect, it, vi } from 'vitest';
import manifest from '../apps/local-server/test-fixtures/extensions/example.fixture-workflow/extension.json';
import schema from '../apps/local-server/test-fixtures/extensions/example.fixture-workflow/schemas/sketch.params.json';
import * as catalog from '../services/studio-api/extensions';
import { restoredWorkflowGuide } from '../lib/workflowSources';
import * as state from '../lib/codeExtensionState';
import { buildImageRecipeRestorePlan, formatImageRecipeRestoreWarning } from './useLoadImageRecipe';

const workflow = { ...manifest.code.contributes.workflows[1]!, paramsVersion: 2, schema };
const extension = (state: string) =>
  [{ id: manifest.id, title: manifest.title, state, workflows: [workflow] }] as never;
const saved = { extensionId: manifest.id, version: manifest.version, paramsVersion: 1 };
const inspection = (recipe: Record<string, unknown>, references: unknown[] = []) =>
  ({
    references,
    recipe: {
      prompt: 'a lamp',
      negativePrompt: null,
      styles: [],
      aspectRatio: null,
      imageSize: null,
      background: null,
      recipeId: workflow.recipeId,
      workflow: saved,
      controls: { power: 3, mode: 'outline' },
      ...recipe,
    },
  }) as never;
const config = { prompt: '', attachments: [], aspectRatio: '1:1' } as never;

describe('load recipe of a workflow extension', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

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
    expect(plan?.config.recipeParams).toEqual({ mode: 'outline' });
    expect(plan?.warnings.workflow).toMatchObject({ upgradeFailure: 'boom', dropped: ['power'] });
  });

  it('offers the recorded field choice even when the prompt had no picks', async () => {
    const template = '{gold|silver}';
    const owner = {
      ...workflow,
      instructionFields: ['detail'],
      schema: { ...schema, properties: { ...schema.properties, detail: { type: 'string' } } },
    };
    const plan = await buildImageRecipeRestorePlan(
      inspection({
        workflow: { ...saved, paramsVersion: 2 },
        controls: { detail: template },
        wildcards: {
          picks: [],
          fields: [
            {
              path: 'detail',
              template,
              resolved: 'gold',
              picks: [{ token: template, value: 'gold', depth: 0 }],
            },
          ],
        },
      }),
      config,
      {
        extensions: [
          { id: manifest.id, title: manifest.title, state: 'enabled', workflows: [owner] },
        ] as never,
      },
    );
    expect(plan?.config.recipeParams?.detail).toBe(template);
    expect(plan?.samePicks?.recipeParams?.detail).toBe('gold');
  });

  it('keeps matching settings and filters newer ones without trying to upgrade', async () => {
    const upgradeParams = vi.fn();
    const deps = { extensions: extension('enabled'), upgradeParams };
    const controls = { strength: 3, mode: 'shade' };
    const equal = await buildImageRecipeRestorePlan(
      inspection({ workflow: { ...saved, paramsVersion: 2 }, controls }),
      config,
      deps,
    );
    expect(equal?.config).toMatchObject({ recipeId: workflow.recipeId, recipeParams: controls });
    expect(equal?.warnings.workflow).toBeNull();
    const layout = await buildImageRecipeRestorePlan(
      inspection({
        workflow: { ...saved, paramsVersion: 2 },
        controls: { ...controls, presetId: 'layout' },
        styles: [{ presetId: 'layout', packId: null }],
      }),
      config,
      deps,
    );
    expect(layout?.warnings.missingStylePresets).toEqual([]);
    const partial = await buildImageRecipeRestorePlan(
      inspection({ workflow: { ...saved, paramsVersion: 2 }, controls: { ...controls, power: 5 } }),
      config,
      deps,
    );
    expect(partial?.config.recipeParams).toEqual(controls);
    expect(formatImageRecipeRestoreWarning(partial!.warnings)).toBe('Not restored: power.');
    const newer = await buildImageRecipeRestorePlan(
      inspection({ workflow: { ...saved, paramsVersion: 3 } }),
      config,
      deps,
    );
    expect(newer?.config.recipeParams).toEqual({ mode: 'outline' });
    expect(newer?.warnings.workflow).toMatchObject({ kind: 'newer', dropped: ['power'] });
    expect(upgradeParams).not.toHaveBeenCalled();
  });

  it('keeps a restored guide with its original input and out of shared references', async () => {
    const editor = { ...workflow, paramsVersion: 1, sourcePixels: 'input-and-guide' };
    const owner = { id: manifest.id, state: 'enabled', workflows: [editor] };
    const deps = { extensions: [owner] as never, workspaceId: 'here' };
    const ref = (role: string) => ({
      role,
      catalogImage: { id: role, workspaceId: 'here', publicUrl: '/library/' + role + '.png' },
    });
    const guide = ref('reference');
    const plan = await buildImageRecipeRestorePlan(
      inspection({}, [ref('input'), guide]),
      config,
      deps,
    );
    expect(plan?.config.attachments).toMatchObject([{ catalogImageId: 'input' }]);
    const input = { ...plan!.config.attachments[0]! };
    const claim = { extension: owner, workflow: editor } as never;
    expect(restoredWorkflowGuide(input, claim)?.catalogImageId).toBe('reference');
    expect(
      restoredWorkflowGuide({ ...input, catalogImageId: 'replacement' }, claim),
    ).toBeUndefined();
    const other = ref('input');
    other.catalogImage.workspaceId = 'elsewhere';
    const missing = await buildImageRecipeRestorePlan(inspection({}, [other, guide]), config, deps);
    expect(missing?.config.attachments).toEqual([]);
    expect(missing?.warnings.unmatchedReferences).toEqual(['Input', 'Guide']);
  });

  it('opens Default with shared settings and offers Enable before looking for a download', async () => {
    const offers = vi.spyOn(catalog, 'workflowOffers');
    const style = { packId: 'example.pack-a', presetId: 'fixture', enabled: true };
    const ref = { catalogImage: { id: 'ref', publicUrl: '/library/ref.png' } };
    const plan = await buildImageRecipeRestorePlan(
      inspection(
        {
          workflow: null,
          imageSize: '2K',
          aspectRatio: '16:9',
          styles: [style, { ...style, packId: 'example.absent' }],
        },
        [ref, { catalogImage: null }],
      ),
      config,
      {
        extensions: extension('disabled'),
        loadPack: async (id) =>
          id === style.packId
            ? ({ id, name: 'Fixture', presets: [{ id: style.presetId }] } as never)
            : null,
      },
    );
    expect(offers).not.toHaveBeenCalled();
    expect(plan?.config).toMatchObject({
      recipeId: null,
      prompt: 'a lamp',
      imageSize: '2K',
      aspectRatio: '16:9',
      attachments: [{ catalogImageId: 'ref' }],
      recipeParams: { selectedStyleDraft: [{ packId: style.packId }] },
    });
    expect(plan?.config.recipeParams).not.toHaveProperty('power');
    expect(plan?.warnings).toMatchObject({
      workflow: { kind: 'off', extensionId: manifest.id },
      missingStylePacks: ['example.absent'],
      unmatchedReferences: ['Reference'],
    });
  });

  it('offers Get after uninstall by saved id or exact official recipe id, and names offline workflows', async () => {
    vi.spyOn(catalog, 'listAvailableExtensions').mockResolvedValue({
      sources: [{ extensions: [{ id: manifest.id, title: manifest.title }] }],
    } as never);
    const get = await buildImageRecipeRestorePlan(inspection({}), config, { extensions: [] });
    expect(get?.warnings.workflow).toMatchObject({ kind: 'get', extensionId: manifest.id });

    const legacy = inspection({ recipeId: 'fixture-sketch', workflow: null });
    const offers = vi.spyOn(catalog, 'workflowOffers').mockResolvedValue({
      state: 'ready',
      available: [
        { id: 'example.fixture-sketch', recipeIds: ['fixture-sketch-extra'] },
        { id: manifest.id, title: manifest.title, recipeIds: ['fixture-sketch'] },
      ],
    } as never);
    const found = await buildImageRecipeRestorePlan(legacy, config, { extensions: [] });
    expect(offers).toHaveBeenCalledWith(true);
    expect(found?.warnings.workflow).toMatchObject({ kind: 'get', extensionId: manifest.id });
    offers.mockRejectedValue(new Error('offline'));
    const unknown = await buildImageRecipeRestorePlan(legacy, config, { extensions: [] });
    expect(unknown?.warnings).toMatchObject({ workflow: null, missingWorkflow: 'fixture-sketch' });
    vi.spyOn(state, 'cachedWorkflowLabel').mockReturnValue({
      title: { en: 'Saved sketch' },
      extensionId: manifest.id,
      extensionTitle: manifest.title,
      seenAt: 1,
    });
    const cached = await buildImageRecipeRestorePlan(legacy, config, { extensions: [] });
    expect(cached?.warnings).toMatchObject({ workflow: null, missingWorkflow: 'Saved sketch' });
  });
});
