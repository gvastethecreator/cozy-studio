import { logger } from '../lib/logger';

/**
 * Extrae el bloque de pensamiento <thinking>...</thinking> del texto crudo.
 */
export const extractThinking = (text: string): string | null => {
  if (!text) return null;
  const match = text.match(/<thinking>([\s\S]*?)<\/thinking>/i);
  return match ? match[1].trim() : null;
};

/**
 * Utilidad centralizada para limpiar y parsear respuestas JSON de modelos generativos.
 * Maneja bloques de código Markdown, caracteres de control, tags de pensamiento y estructuras mal formadas.
 */
export const cleanAndParseJSON = (text: string): any => {
  if (!text) return {};

  // 1. Eliminar tags de pensamiento <thinking>...</thinking> que algunos modelos incluyen en el texto.
  let cleanText = text.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '').trim();

  // 2. Eliminar bloques de código markdown
  const jsonBlockMatch = cleanText.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (jsonBlockMatch) {
    cleanText = jsonBlockMatch[1];
  } else {
    // Fallback: Si no hay bloques de código, intentar encontrar el primer { o [
    const firstOpen = cleanText.search(/(?:[[]|{)/);
    if (firstOpen !== -1) {
      cleanText = cleanText.substring(firstOpen);
    }
  }

  // 3. Encontrar el último '}' o ']' para eliminar ruido externo al final
  let lastClose = -1;
  for (let i = cleanText.length - 1; i >= 0; i--) {
    if (cleanText[i] === '}' || cleanText[i] === ']') {
      lastClose = i;
      break;
    }
  }

  if (lastClose !== -1) {
    cleanText = cleanText.substring(0, lastClose + 1);
  } else if (!cleanText.startsWith('{') && !cleanText.startsWith('[')) {
    return { error: 'No JSON object found in response', raw: text };
  }

  // 4. Intentar parsear directo
  try {
    return JSON.parse(cleanText);
  } catch {
    // 5. Fallback: Limpieza agresiva y reparación heurística
    try {
      let sanitized = cleanText
        .replace(/[\u201C\u201D]/g, '"') // Comillas inteligentes
        .replace(/\p{Cc}+/gu, ''); // Caracteres de control

      // Eliminar comas finales (Trailing Commas)
      sanitized = sanitized.replace(/,(\s*[}\]])/g, '$1');

      return JSON.parse(sanitized);
    } catch {
      logger.error('No se pudo leer el JSON del informe.');
      return {
        technicalAnalysis: text,
        prompts: [],
        error: 'Failed to parse structured output',
        raw: text,
      };
    }
  }
};
