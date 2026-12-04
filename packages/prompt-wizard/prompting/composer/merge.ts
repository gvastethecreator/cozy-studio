import { PromptSpec } from '../dsl/types';

export class GeneticMergeEngine {
  /**
   * Combina dos PromptSpecs para crear un híbrido optimizado.
   */
  static merge(parentA: PromptSpec, parentB: PromptSpec): PromptSpec {
    // La intención del primer padre suele mandar
    const child: PromptSpec = {
      ...parentA,
      id: `merge-${Date.now()}`,
      version: '1.0',
      context: {
        ...parentA.context,
        text: `${parentA.context.text} | FUSION: ${parentB.context.text}`,
      },
      constraints: {
        ...parentA.constraints,
        ...parentB.constraints, // B sobreescribe A en restricciones (son más recientes en el flujo de UI)
      },
    };

    // Fusión de slots técnicos
    if (parentA.slots && parentB.slots) {
      child.slots = { ...parentA.slots, ...parentB.slots };
    }

    // Fusión de estilos
    const stylesA = parentA.constraints.styles || [];
    const stylesB = parentB.constraints.styles || [];
    child.constraints.styles = Array.from(new Set([...stylesA, ...stylesB])).slice(0, 5);

    return child;
  }
}
