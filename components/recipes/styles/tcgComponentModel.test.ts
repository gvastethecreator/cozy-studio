import { describe, expect, it } from 'vitest';
import {
  buildTcgRecipeArtPrompt,
  resolveTcgRecipe,
  type TcgComponentAtlas,
} from './tcgComponentModel';
import { getRequiredTcgArtworkCount, getRequiredTcgMasks } from './tcgCardRenderer';

const FIXTURE_ATLAS: TcgComponentAtlas = {
  presetIdPrefix: 'FIX-',
  styles: [{ id: 'TCG-S001' }, { id: 'TCG-S002', presetId: 'FIX-CUSTOM-002' }],
  finishes: [
    {
      id: 'TCG-F001',
      name: 'Matte Foil',
      summary: 'Soft metallic sheen.',
      masks: ['foilMask'],
    },
    {
      id: 'TCG-F003',
      name: 'Stamped Foil',
      summary: 'Stamped emblem finish.',
      masks: ['stampMask'],
    },
  ],
  layouts: [
    { id: 'TCG-L001', name: 'Classic Frame', summary: 'Single artwork frame.' },
    { id: 'TCG-L005', name: 'Pop-Out Frame', summary: 'Subject breaks frame edge.' },
  ],
  recipes: [
    {
      id: 'TCG-R001',
      name: 'Starter Crossover',
      summary: 'Combines two fixture styles.',
      secondaryScope: 'Background accent',
      finishId: 'TCG-F001',
      layoutId: 'TCG-L001',
      primaryStyleId: 'TCG-S001',
      secondaryStyleId: 'TCG-S002',
      promptDraft: 'Painterly focal composition.',
    },
  ],
};

describe('TCG component catalog', () => {
  it('resolves a declarative component atlas to presets and executable layout requirements', () => {
    const resolved = resolveTcgRecipe(FIXTURE_ATLAS, 'TCG-R001');
    expect(resolved.primaryPresetId).toBe('FIX-101');
    expect(resolved.secondaryPresetId).toBe('FIX-CUSTOM-002');
    expect(getRequiredTcgArtworkCount(resolved.layout.id)).toBe(1);
    expect(
      getRequiredTcgMasks(resolved.finish.id, resolved.layout.id, FIXTURE_ATLAS.finishes),
    ).toEqual(['foilMask']);
    expect(
      buildTcgRecipeArtPrompt(FIXTURE_ATLAS, 'TCG-R001', 'A red fox crossing a bridge'),
    ).toContain('A red fox crossing a bridge');
    expect(getRequiredTcgMasks('TCG-F003', 'TCG-L005', FIXTURE_ATLAS.finishes)).toEqual([
      'stampMask',
      'subjectMask',
      'occlusionMask',
    ]);
  });
});
