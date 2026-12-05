import { PromptStrategy } from './interfaces';

// Video prompts live in ./video.ts (one template per generator family).

// 1. MARKETING COPY STRATEGY
export class MarketingStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: MARKETING COPY (AIDA)**
    - Structure: Attention (Hook), Interest (Details), Desire (Benefit), Action (CTA).
    - Tone: Persuasive, engaging, brand-aligned.
    - Format: Use short paragraphs and bold text for emphasis.
    `;
  }

  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return 'Focus on emotional resonance and value proposition derived from the visual.';
  }

  adaptForVisualization(rawContent: string): string {
    return rawContent;
  }
}

// 2. SCREENPLAY STRATEGY
export class ScreenplayStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: SCREENPLAY (FOUNTAIN/MD)**
    - Slugline: INT./EXT. LOCATION - DAY/NIGHT
    - Action: Present tense descriptions of visual action.
    - Character: ALL CAPS names centered (or indented).
    - Dialogue: Standard dialogue formatting.
    `;
  }

  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return 'Strict standard industry formatting. Describe only what is visible or audible.';
  }

  adaptForVisualization(rawContent: string): string {
    return rawContent;
  }
}

// 3. NARRATIVE / STORYTELLING STRATEGY
export class NarrativeStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: NARRATIVE DESCRIPTION (DALL-E 3)**
    - Format: A single, cohesive, highly descriptive paragraph.
    - Logic: Describe relationships ("A robot sitting wearily") rather than lists ("Robot, bench, weary").
    - Avoid: Technical jargon (ISO, aperture) unless it describes a visual effect (e.g. "blurred background").
    `;
  }

  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return ''; // DALL-E is less sensitive to technical tokens
  }

  adaptForVisualization(rawContent: string): string {
    return rawContent;
  }
}

// 4. DEFAULT STRATEGY
export class DefaultStrategy implements PromptStrategy {
  getFormatInstruction(): string {
    return `
    **FORMAT: NATURAL LANGUAGE PROSE (STRICT)**
    1.  **Output Logic**: Write a cohesive, descriptive paragraph in plain text.
    2.  **Forbidden**: DO NOT use command-line parameters (e.g., --v, --ar, --style, --sref).
    3.  **Forbidden**: DO NOT use JSON syntax, brackets [], or code blocks.
    4.  **Structure**: Subject -> Action -> Context -> Lighting -> Style.
    5.  **Tone**: Professional, descriptive, and evocative. Use full sentences.
    `;
  }
  getStyleGuidelines(_enableHighFidelity: boolean): string {
    return 'Focus on sensory details (texture, light quality) rather than technical camera settings if not relevant. Describe the image as if writing for a blind person, but with artistic depth.';
  }
  adaptForVisualization(rawContent: string): string {
    return rawContent;
  }
}
