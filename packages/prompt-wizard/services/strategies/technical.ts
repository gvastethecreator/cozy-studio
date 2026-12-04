import { PromptStrategy } from './interfaces';

// 1. JSON STRATEGY (Strict Key-Value)
export class JsonStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: JSON DATA STRUCTURE (STRICT)**
    CRITICAL: The 'content' field MUST be a valid, minified JSON string.
    - DO NOT write a sentence.
    - DO NOT use Markdown code blocks inside the string.
    - DO NOT output natural language prose.
    
    Required Structure (Stringified):
    {
      "subject": "Detailed subject description",
      "environment": "Context and background",
      "lighting": "Lighting setup and temperature",
      "camera": "Lens and angle",
      "style": "Artistic style",
      "colors": "Palette description"
    }
    `;
  }

  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return 'Values should be precise technical descriptors. Use arrays for lists of elements if needed.';
  }

  adaptForVisualization(rawContent: string): string {
    try {
      const clean = rawContent
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .trim();
      const json = JSON.parse(clean);
      return Object.values(json)
        .map((v) => (Array.isArray(v) ? v.join(', ') : v))
        .join(', ');
    } catch {
      return rawContent;
    }
  }
}

// 2. YAML STRATEGY
export class YamlStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: YAML STRUCTURE**
    The 'content' field MUST be a valid YAML string.
    Use keys like 'subject:', 'environment:', 'lighting:', 'tech_specs:'.
    Do NOT write a sentence.
    `;
  }

  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return 'Use lists for multiple attributes.';
  }

  adaptForVisualization(rawContent: string): string {
    return rawContent.replace(/[a-z_]+:/g, '').trim();
  }
}

// 3. REACT/TAILWIND CODE STRATEGY
export class ReactTailwindStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: REACT + TAILWIND COMPONENT**
    - Output: A single TSX file content as a string.
    - Framework: React 19 + Tailwind CSS 4.
    - Icons: Use 'lucide-react' imports.
    - Images: Use placeholder URLs (e.g., 'https://placehold.co/400') if needed.
    - Style: Atomic components, clean code, responsive classes.
    - Focus: Replicate the UI layout and aesthetic of the input image strictly.
    `;
  }

  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return '**PIXEL PERFECT**: Pay close attention to padding, margins, rounded corners, and shadow depths. Replicate the visual hierarchy exactly.';
  }

  adaptForVisualization(_rawContent: string): string {
    return 'UI Code Component (Visualization not supported for raw code)';
  }
}

// 4. STRUCTURED (Generic Technical)
export class StructuredStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: TECHNICAL STRUCTURED LIST**
    - Format: Use Markdown headers and bullet points within the string.
    - Sections: [SUBJECT], [ENV], [LIGHT], [CAM], [STYLE].
    - Style: Concise, telegraphic style. No filler words.
    `;
  }

  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return 'Focus on technical accuracy. Mention specific visual artifacts (chromatic aberration, vignette, grain).';
  }

  adaptForVisualization(rawContent: string): string {
    return rawContent;
  }
}
