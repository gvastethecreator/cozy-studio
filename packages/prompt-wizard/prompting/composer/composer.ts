import { PromptSpec, Intent, OutputTrace } from '../dsl/types';
import { TEMPLATE_REGISTRY, INTENT_TEMPLATE_MAP } from '../templates/registry';
import { RESTRICTED_TOKENS } from '../../constants/appConstants';

export class PromptComposer {
  /**
   * Procesa el Spec y genera la instrucción final para el LLM.
   */
  static compose(spec: PromptSpec): { systemPrompt: string; trace: OutputTrace } {
    const templateId = INTENT_TEMPLATE_MAP[spec.intent] || 'tpl_t2i_base_v1';
    const template = TEMPLATE_REGISTRY[templateId];

    const appliedMethods = spec.methodologyStack || ['constraint-first', 'anti-bloat'];
    const locksApplied: string[] = [];

    // 1. Lock Injection Logic (Anti-Slop 2025)
    let physicsDirectives = '';
    if (spec.constraints?.enableHighFidelity) {
      physicsDirectives = `
[HARDWARE & PHYSICS LOCKS]
- CAMERA LOCK: Must define focal length (e.g. 35mm) and specific aperture (f/stop).
- LIGHTING LOCK: Must define key/fill ratio and light source temperature in Kelvin.
- MATERIAL LOCK: Describe surface roughness and IOR (Index of Refraction) for materials.
        `;
      locksApplied.push('camera-lock', 'lighting-lock', 'material-lock');
    }

    // 2. Video/Temporal Specific Logic
    let temporalDirectives = '';
    if (spec.intent === Intent.T2V || spec.intent === Intent.I2V) {
      temporalDirectives = `
[TEMPORAL DYNAMICS & MOTION LOCKS]
- MOTION INTENSITY: Set to ${spec.constraints?.motionIntensity || 'medium'}.
- CAMERA DIRECTIVE: Forbid "gelatin" motion. Use stable vectors for ${spec.constraints?.cameraPreset || 'Cinematic Dolly'}.
- ANCHOR & RELEASE: First describe the static image state (Anchor), then describe the delta of movement (Release).
- OBJECT PERMANENCE: Ensure entities do not morph or flicker during action.
        `;
      locksApplied.push('motion-anchor', 'temporal-consistency');
    }

    // 3. Slot Filling Logic
    let processedPrompt = template;
    const contextText = spec.context?.text || '';
    const slotValues = {
      ...spec.slots,
      goal_one_line: contextText.split('.')[0] || 'Generación de activo visual',
      subject: contextText,
      aspect_ratio: spec.constraints?.aspectRatio || '1:1',
      style_profile_tokens: spec.constraints?.styles?.join(', ') || 'neutral',
      render_quality: spec.constraints?.enableHighFidelity
        ? 'High-end PBR render'
        : 'Standard digital',
      avoid_list: RESTRICTED_TOKENS.join(', '),
      constraints_extra: `${physicsDirectives}\n${temporalDirectives}`,
    };

    const slotsFilled: string[] = [];
    Object.entries(slotValues).forEach(([key, val]) => {
      const placeholder = `{${key}}`;
      if (processedPrompt.includes(placeholder)) {
        processedPrompt = processedPrompt.replace(new RegExp(placeholder, 'g'), String(val));
        slotsFilled.push(key);
      }
    });

    // 4. Methodology Stack
    let methodologyInstructions = '';
    if (appliedMethods.includes('anti-bloat')) {
      methodologyInstructions += `
[METHODOLOGY: ANTI-BLOAT]
- Prohibido usar: ${RESTRICTED_TOKENS.slice(0, 10).join(', ')}.
- No repitas adjetivos. Usa 1 adjetivo técnico por cada 3 sustantivos.
- Describe física (lente, luz, material), no emociones.`;
    }

    if (appliedMethods.includes('temporal-prediction')) {
      methodologyInstructions += `
[METHODOLOGY: TEMPORAL PREDICTION]
- Analiza la imagen y predice qué acción es físicamente más probable que ocurra en el siguiente segundo.
- Genera prompts de video que enfaticen la inercia y la gravedad real.`;
    }

    const finalInstruction = `
${processedPrompt}

${methodologyInstructions}

[OUTPUT CONTRACT]
Devolver un objeto JSON que siga el esquema definido para el intent ${spec.intent}.
Incluir campo "visualAnalysis.temporal" con subcampos: "camera_movement", "pacing", "event_sequence", "motion_intensity", "temporal_physics" y un array de "segments".
No incluir texto introductorio fuera del JSON.
    `;

    return {
      systemPrompt: finalInstruction,
      trace: {
        templateId,
        appliedMethods,
        slotsFilled,
        conflictsResolved: [],
        tokenEstimate: finalInstruction.length / 4,
        locks: locksApplied,
      } as any,
    };
  }
}
