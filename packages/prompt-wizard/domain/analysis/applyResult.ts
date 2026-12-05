import type { Session } from '../../types/session';
import type { AnalysisResult } from './contracts';

/**
 * Puts a validated report into its session. The same step for a direct analysis, a manual
 * exchange and the `wizard_save_report` tool. Prompts and tags accumulate; pieces the user added
 * or already generated stay, and the new analysis replaces the rest. `measured` is untouched.
 */
export function applyAnalysisResult(
  session: Session,
  result: AnalysisResult,
  now = Date.now(),
): Session {
  const keptElements = (session.elements ?? []).filter(
    (element) => element.origin === 'user' || element.generations.length > 0,
  );
  return {
    ...session,
    name: result.sessionTitle || session.name,
    technicalAnalysis: result.technicalAnalysis ?? session.technicalAnalysis,
    thinkingProcess: undefined,
    visualAnalysis: result.visualAnalysis,
    sceneComposition: result.sceneComposition ?? session.sceneComposition,
    analysisProvenance: result.provenance,
    results: [...session.results, ...result.results],
    detectedTags: [...new Set([...(session.detectedTags ?? []), ...result.detectedTags])],
    elements: [...keptElements, ...result.elements],
    isAnalyzed: true,
    updatedAt: now,
  };
}
