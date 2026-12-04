export interface PromptStrategy {
  /**
   * Returns the strict formatting instructions for the AI System Prompt.
   * This instruction tells the model HOW to structure the response (syntax).
   */
  getFormatInstruction(): string;

  /**
   * Returns specific quality enforcement rules for this format.
   * This instruction tells the model WHAT quality criteria to apply (semantics/physics).
   */
  getStyleGuidelines(enableHighFidelity: boolean): string;

  /**
   * Adapts the raw output (which might be JSON, Code, or have tags) into a
   * clean string suitable for the prompt shown in Cozy Studio.
   */
  adaptForVisualization(rawContent: string): string;
}
