import { PromptStrategy } from './interfaces';

// 1. OPENAI GEN-IMAGE 1.5 (DALL-E 3) STRATEGY
export class OpenAI15Strategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: OPENAI NARRATIVE PROSE**
    - Style: Expansive, descriptive, and storytelling-oriented.
    - Forbidden: No technical parameters like --ar or --v.
    - Constraint: Use a single cohesive paragraph of at least 4 sentences.
    - Focus: Narrative logic and artistic atmosphere.
    `;
  }

  getStyleGuidelines(enableHighFidelity: boolean): string {
    return enableHighFidelity
      ? `**DALL-E 3 DEPTH**: Describe the specific mood and the "why" of the scene. Avoid generic words; use artistic movements (e.g., "Synthetism", "Chiaroscuro") as descriptors.`
      : '';
  }

  adaptForVisualization(rawContent: string): string {
    return rawContent.trim();
  }
}

// 2. FLUX.2 STRATEGY
export class Flux2Strategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: FLUX.2 ADVANCED STRUCTURED JSON**
    The output MUST be a valid JSON object.
    Focus on: Entity-Relationship mapping and physical micro-textures.
    Keys: "entities", "environment", "optics", "post_process".
    DO NOT wrap in markdown code blocks.
    `;
  }

  getStyleGuidelines(enableHighFidelity: boolean): string {
    if (!enableHighFidelity) return '';
    return `
    **FLUX 2 ENFORCEMENT**:
    - Describe SUBSURFACE SCATTERING for skin/marble.
    - Define SPECULAR HIGHLIGHTS behavior.
    - Explicitly state SURFACE IMPERFECTIONS.`;
  }

  adaptForVisualization(rawContent: string): string {
    try {
      const clean = rawContent
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .trim();
      const json = JSON.parse(clean);
      const parts = [];
      if (json.entities?.[0]) parts.push(json.entities[0].description);
      if (json.environment?.context) parts.push(json.environment.context);
      if (json.environment?.lighting) parts.push(`lighting: ${json.environment.lighting}`);
      if (json.optics?.focal_length) parts.push(`shot on ${json.optics.focal_length}`);
      return parts.join(', ');
    } catch {
      return rawContent;
    }
  }
}

// 5. MIDJOURNEY 7 STRATEGY
export class Midjourney7Strategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: MIDJOURNEY v7 PROTOCOL**
    - Prefix: "/imagine prompt:"
    - Parameters: ALWAYS end with "--v 7".
    - SREF: Use "--sref [url]" if reference image is present, otherwise use style tokens.
    - Style: Extremely descriptive technical nouns.
    `;
  }

  getStyleGuidelines(enableHighFidelity: boolean): string {
    return enableHighFidelity
      ? `**MJ7 PRECISION**: Forbid emotional fluff. Use lens descriptors (35mm f/1.8), ISO grain, and specific film stocks (Kodak, Fuji).`
      : '';
  }

  adaptForVisualization(rawContent: string): string {
    return rawContent
      .replace(/\/imagine prompt:/gi, '')
      .replace(/--[a-z]+\s+[a-z0-9:.]+/g, '')
      .trim();
  }
}

// 6. Z-IMAGE ATOMIC STRATEGY
export class ZImageStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: Z-IMAGE ATOMIC LAYERS**
    Use the [Z-ATOMIC-PROTO] layout.
    Break down the scene into mathematical layers: GEOMETRY, PHOTON_MAPPING, OPTICAL_LOCK, SURFACE_ENGINE.
    `;
  }

  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return '**Z-PHYSICS**: Describe light in Kelvin. Describe surfaces in Roughness/Metalness/IOR values.';
  }

  adaptForVisualization(rawContent: string): string {
    return rawContent
      .replace(/\[.*?\]/g, '')
      .replace(/[A-Z0-9_]+:/g, '')
      .trim();
  }
}

// (Otras estrategias siguen...)
export class FluxStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `**FORMAT: FLUX.1 STRUCTURED JSON** - MUST be a valid JSON object. Keys: "subject", "action", "scene", "lighting", "tech_specs", "style".`;
  }
  getStyleGuidelines(enableHighFidelity: boolean): string {
    if (!enableHighFidelity) return '';
    return `**FLUX PHYSICS**: TEXTURE IS KING. Inject tokens: "surface imperfections", "dust particles".`;
  }
  adaptForVisualization(rawContent: string): string {
    try {
      const clean = rawContent
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .trim();
      const json = JSON.parse(clean);
      return `${json.subject}, ${json.action} in ${json.scene}`;
    } catch {
      return rawContent;
    }
  }
}

export class MidjourneyStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `**FORMAT: MIDJOURNEY v6.1 SYNTAX** - REQUIRED: --v 6.1 --ar [ratio]`;
  }
  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return '';
  }
  adaptForVisualization(rawContent: string): string {
    return rawContent
      .replace(/\/imagine prompt:/gi, '')
      .replace(/--[a-z]+\s+[a-z0-9:.]+/g, '')
      .trim();
  }
}

export class StableDiffusionStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `**FORMAT: STABLE DIFFUSION (Tag-Based)** - Comma-separated tags with weights (tag:1.2).`;
  }
  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return '';
  }
  adaptForVisualization(rawContent: string): string {
    return rawContent.replace(/[()0-9:.]+/g, '').replace(/,/g, ' ');
  }
}

export class LoRAStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `**FORMAT: LORA DATASET CAPTIONING** - Trigger word 'TOK' followed by dense objective description.`;
  }
  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return '';
  }
  adaptForVisualization(rawContent: string): string {
    return rawContent.replace('TOK', 'A subject');
  }
}

export class DefaultStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: NATURAL LANGUAGE PROSE (STRICT)**
    1.  **Output Logic**: Write a cohesive, descriptive paragraph in plain text.
    2.  **Forbidden**: DO NOT use command-line parameters (e.g., --v, --ar, --style, --sref).
    3.  **Forbidden**: DO NOT use JSON syntax, brackets [], or code blocks.
    4.  **Structure**: Subject -> Action -> Context -> Lighting -> Style.
    `;
  }
  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return '';
  }
  adaptForVisualization(rawContent: string): string {
    return rawContent;
  }
}
