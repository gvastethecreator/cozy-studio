import { describe, expect, it } from 'vite-plus/test';

import {
  collectStyleLandingFolderPreferredKeys,
  packIdFromThumbnailAssetKey,
  presetIdFromThumbnailAssetKey,
  resolveThumbnailAssetPackId,
  selectStyleLandingFolderImageKeys,
} from './styleThumbnailProjection';

describe('style thumbnail projection helpers', () => {
  it('assigns split anime preset files to the manifest pack, not the id prefix', () => {
    const packIdByPresetId = new Map([
      ['SPXE-001', 'fixture_pack'],
      ['SPXE-034', 'fixture_pack'],
      ['SPXM-026', 'fixture_pack'],
    ]);

    expect(presetIdFromThumbnailAssetKey('SPXE-001-01')).toBe('SPXE-001');
    expect(presetIdFromThumbnailAssetKey('SPXE-001-grok')).toBe('SPXE-001');
    expect(resolveThumbnailAssetPackId('SPXE-001', packIdByPresetId)).toBe('fixture_pack');
    expect(resolveThumbnailAssetPackId('SPXE-001-01', packIdByPresetId)).toBe('fixture_pack');
    expect(resolveThumbnailAssetPackId('SPXE-001-grok', packIdByPresetId)).toBe('fixture_pack');
    expect(resolveThumbnailAssetPackId('SPXE-034', packIdByPresetId)).toBe('fixture_pack');
    expect(resolveThumbnailAssetPackId('SPXM-026', packIdByPresetId)).toBe('fixture_pack');
    expect(resolveThumbnailAssetPackId('fixture_pack_a', packIdByPresetId)).toBe(
      'fixture_pack',
    );
    expect(packIdFromThumbnailAssetKey('SPXE-001')).toBe('fixture_pack');
  });

  it('keeps landing folder keys unique and limited to available assets', () => {
    expect(
      selectStyleLandingFolderImageKeys(
        collectStyleLandingFolderPreferredKeys({
          featuredPresetIds: ['SPXA-028', 'SPXA-028', 'SPZB-001'],
          categoryKeys: ['fixture_pack_a'],
          presetIds: ['SPXA-029', 'SPXA-030'],
        }),
        new Set(['SPXA-028', 'fixture_pack_a', 'SPXA-029']),
        3,
      ),
    ).toEqual(['SPXA-028', 'fixture_pack_a', 'SPXA-029']);
  });
});
