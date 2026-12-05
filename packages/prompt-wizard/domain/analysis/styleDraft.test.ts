import { describe, expect, it } from 'vitest';
import { USER_STYLE_SUPPORTED_TASKS } from '../../../shared/src/userStyles';
import { createStyleDraft } from './styleDraft';

const v2Style = {
  color_and_tone: ' Warm cream neutrals with soft amber accents. ',
  lighting_and_shadow: 'Diffuse side light from the left, gentle falloff.',
  camera_and_composition: 'Eye-level, centered subject, wide margins.',
  texture_and_material: 'Matte paper fibers, no specular highlights.',
};

describe('analysis as a Cozy style draft (version 3 style fields)', () => {
  it('fills the transferable fields, marks the v3 ones as suggested and leaves missing ones empty', () => {
    const v2 = createStyleDraft({
      sessionName: 'Luz sobre papel',
      detectedTags: ['Papel', 'estudio'],
      transferableStyle: v2Style,
    });
    expect(v2?.draft).toMatchObject({
      name: 'Luz sobre papel',
      category: 'Prompt Wizard',
      tags: ['papel', 'estudio', 'prompt-wizard'],
      visualDna: {
        color_and_tone: 'Warm cream neutrals with soft amber accents.',
        lighting_and_shadow: 'Diffuse side light from the left, gentle falloff.',
        camera_and_composition: 'Eye-level, centered subject, wide margins.',
        texture_and_material: 'Matte paper fibers, no specular highlights.',
        // A v2 report: pending and empty, never Cozy's generic text.
        aesthetic: '',
        subject_treatment: '',
        atmosphere_and_mood: '',
        rendering_and_quality: '',
      },
    });
    expect(v2?.draft.supportedTasks).toEqual([...USER_STYLE_SUPPORTED_TASKS]);
    expect(v2?.missingVisualDna).toEqual([
      'aesthetic',
      'subject_treatment',
      'atmosphere_and_mood',
      'rendering_and_quality',
    ]);
    expect(v2?.suggestedFields).toEqual([]);

    const v3 = createStyleDraft({
      sessionName: 'Luz sobre papel',
      transferableStyle: {
        ...v2Style,
        aesthetic: 'Quiet editorial still life.',
        subject_treatment: 'One object, isolated, shown whole.',
        atmosphere_and_mood: 'Calm, unhurried, tactile.',
        rendering_and_quality: ' Fine grain, soft roll-off in the highlights. ',
      },
    });
    expect(v3?.missingVisualDna).toEqual([]);
    expect(v3?.suggestedFields).toEqual([
      'aesthetic',
      'subject_treatment',
      'atmosphere_and_mood',
      'rendering_and_quality',
    ]);
    expect(v3?.draft.visualDna.rendering_and_quality).toBe(
      'Fine grain, soft roll-off in the highlights.',
    );
    expect(createStyleDraft({ sessionName: 'Antigua' })).toBeNull();
  });
});
