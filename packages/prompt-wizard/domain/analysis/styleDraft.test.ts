import { describe, expect, it } from 'vitest';
import { USER_STYLE_SUPPORTED_TASKS } from '../../../shared/src/userStyles';
import { createStyleDraft } from './styleDraft';

describe('analysis as a Cozy style draft (N1)', () => {
  it('fills the four transferable fields and all five tasks, and asks to analyze old reports again', () => {
    const result = createStyleDraft({
      sessionName: 'Luz sobre papel',
      detectedTags: ['Papel', 'estudio'],
      transferableStyle: {
        color_and_tone: ' Warm cream neutrals with soft amber accents. ',
        lighting_and_shadow: 'Diffuse side light from the left, gentle falloff.',
        camera_and_composition: 'Eye-level, centered subject, wide margins.',
        texture_and_material: 'Matte paper fibers, no specular highlights.',
      },
    });
    expect(result?.draft).toMatchObject({
      name: 'Luz sobre papel',
      category: 'Prompt Wizard',
      tags: ['papel', 'estudio', 'prompt-wizard'],
      visualDna: {
        color_and_tone: 'Warm cream neutrals with soft amber accents.',
        lighting_and_shadow: 'Diffuse side light from the left, gentle falloff.',
        camera_and_composition: 'Eye-level, centered subject, wide margins.',
        texture_and_material: 'Matte paper fibers, no specular highlights.',
      },
    });
    expect(result?.draft.supportedTasks).toEqual([...USER_STYLE_SUPPORTED_TASKS]);
    expect(result?.draft.supportedTasks).toHaveLength(5);
    expect(result?.missingVisualDna).toHaveLength(4);
    expect(createStyleDraft({ sessionName: 'Antigua' })).toBeNull();
  });
});
