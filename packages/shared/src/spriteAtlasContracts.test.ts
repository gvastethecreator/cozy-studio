import { describe, expect, it } from 'vitest';

import {
  createSpriteAtlasContract,
  createSpriteAtlasContractParams,
  createSpriteAtlasPresetSummaries,
} from './spriteAtlasContracts';

describe('spriteAtlasContracts', () => {
  it('builds a normalized contract from preset params', () => {
    const contract = createSpriteAtlasContract({
      presetId: 'tileset-topdown',
      stylePreset: 'illustration',
      backgroundRemoval: 'auto',
      columns: 12,
    });

    expect(contract).toMatchObject({
      presetId: 'tileset-topdown',
      assetKind: 'tileset',
      extractionMode: 'slots',
      workflowLane: 'tileset',
      frameSemantics: 'tiles',
      stylePreset: 'illustration',
      backgroundRemoval: 'alpha',
      columns: 12,
      transparent: true,
    });
    expect(contract.rows.map((row) => row.id)).toEqual([
      'terrain',
      'paths',
      'water',
      'walls',
      'decor',
    ]);
    expect(
      contract.rows.map(({ id, repeatMode, tileRole }) => ({
        id,
        repeatMode,
        tileRole: !!tileRole,
      })),
    ).toEqual([
      { id: 'terrain', repeatMode: 'self', tileRole: false },
      { id: 'paths', repeatMode: 'adjacency', tileRole: true },
      { id: 'water', repeatMode: 'self', tileRole: false },
      { id: 'walls', repeatMode: 'adjacency', tileRole: true },
      { id: 'decor', repeatMode: 'overlay', tileRole: false },
    ]);
    expect(createSpriteAtlasContract(createSpriteAtlasContractParams(contract))).toEqual(contract);
  });

  it('assigns lanes from the preset instead of one shared sheet type', () => {
    expect(createSpriteAtlasContract({ presetId: 'ui-avatar' })).toMatchObject({
      workflowLane: 'animation',
      frameSemantics: 'temporal',
    });
    expect(createSpriteAtlasContract({ presetId: 'asset-pack' })).toMatchObject({
      workflowLane: 'true-grid',
      frameSemantics: 'variants',
    });
    expect(createSpriteAtlasContract({ presetId: 'custom-atlas' })).toMatchObject({
      workflowLane: 'static-items',
      frameSemantics: 'items',
    });
    // A preset style in words is not one of the listed names, so the request carries it as custom.
    const written = createSpriteAtlasContract({ presetId: 'texture-pack' });
    expect(written).toMatchObject({
      stylePreset: 'custom',
      customStyle: expect.stringContaining('seamless material textures'),
    });
    expect(createSpriteAtlasContract({ presetId: 'texture-pack', stylePreset: 'custom' })).toEqual(
      written,
    );
    expect(written.rows[0]).toMatchObject({
      repeatMode: 'self',
    });
    const loops = Object.fromEntries(
      createSpriteAtlasContract({ presetId: 'platformer-character' }).rows.map((row) => [
        row.id,
        row.loop,
      ]),
    );
    expect(loops).toMatchObject({
      idle: true,
      run: true,
      jump: false,
      attack: false,
      death: false,
    });
  });

  it('falls back to safe defaults for unsupported enum params', () => {
    const contract = createSpriteAtlasContract({
      presetId: 'nope',
      frameBudget: 'tiny',
      backgroundRemoval: 'erase',
      qaMode: 'extreme',
    });

    expect(contract.presetId).toBe('platformer-character');
    expect(contract.frameBudget).toBe('preset');
    expect(contract.backgroundRemoval).toBe('alpha');
    expect(contract.qaMode).toBe('standard');
    expect(contract.workflowLane).toBe('animation');
    expect(contract.frameSemantics).toBe('temporal');
    expect(createSpriteAtlasContract({}).backgroundRemoval).toBe('alpha');
    expect(createSpriteAtlasContract({ transparent: false }).transparent).toBe(false);
    expect(createSpriteAtlasContract({ backgroundRemoval: 'chroma' }).backgroundRemoval).toBe(
      'chroma',
    );
    expect(createSpriteAtlasContract({ backgroundRemoval: 'rembg' }).backgroundRemoval).toBe(
      'alpha',
    );
  });

  it('exposes preset summaries for recipe and backend discovery', () => {
    const summaries = createSpriteAtlasPresetSummaries();

    expect(summaries.map((summary) => summary.id)).toContain('platformer-character');
    expect(summaries.find((summary) => summary.id === 'asset-pack')).toMatchObject({
      assetKind: 'asset',
      rows: 5,
    });
  });
});
