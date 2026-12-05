import type { PromptElement, PromptResult, Session } from '../../types/session';
import type { AnalysisResult } from './contracts';

const pieceKey = (element: Pick<PromptElement, 'kind' | 'label'>) =>
  `${element.kind}\u0000${element.label.trim().toLocaleLowerCase()}`;

/**
 * The pieces of a new analysis are joined with the stored ones by kind and name. A piece that
 * exists keeps its id, prompt, selection and images, and takes the new box and confidence. Stored
 * pieces the analysis no longer proposes stay when the user added them or they have images; the
 * rest are dropped. New pieces are added.
 */
function mergeElements(stored: PromptElement[], proposed: PromptElement[]): PromptElement[] {
  const byKey = new Map(stored.map((element) => [pieceKey(element), element]));
  const matched = new Set<PromptElement>();
  const merged = proposed.map((element) => {
    const existing = byKey.get(pieceKey(element));
    if (!existing || matched.has(existing)) return element;
    matched.add(existing);
    const { box_2d, confidence } = element;
    return {
      ...existing,
      ...(box_2d ? { box_2d } : {}),
      ...(confidence !== undefined ? { confidence } : {}),
    };
  });
  const kept = stored.filter(
    (element) =>
      !matched.has(element) && (element.origin === 'user' || element.generations.length > 0),
  );
  return [...kept, ...merged];
}

/** A prompt the user made their own: edited, saved as a favorite, generated or compared. */
const isTouched = (prompt: PromptResult) =>
  prompt.editedAt !== undefined ||
  Boolean(prompt.isFavorite) ||
  Boolean(prompt.comparison) ||
  (prompt.cozyGenerations?.length ?? 0) > 0 ||
  Boolean(prompt.generatedImage) ||
  (prompt.images?.length ?? 0) > 0 ||
  (prompt.generatedImages?.length ?? 0) > 0;

/**
 * A new analysis replaces the prompts of the old one the user did not touch, so two analyses
 * leave the prompts of one. Touched prompts stay. An analysis without prompts (technical report
 * only) changes none.
 */
function mergeResults(stored: PromptResult[], proposed: PromptResult[]): PromptResult[] {
  return proposed.length ? [...stored.filter(isTouched), ...proposed] : stored;
}

/**
 * Puts a validated report into its session. The same step for a direct analysis, a manual
 * exchange and the `wizard_save_report` tool. Tags accumulate; prompts the user did not touch are
 * replaced; pieces are joined by kind and name. The session keeps its name (named from its Cozy prompt or file);
 * the agent's title only names a session that has none. `measured` is untouched.
 */
export function applyAnalysisResult(
  session: Session,
  result: AnalysisResult,
  now = Date.now(),
): Session {
  return {
    ...session,
    name: session.name.trim() ? session.name : result.sessionTitle || session.name,
    technicalAnalysis: result.technicalAnalysis ?? session.technicalAnalysis,
    thinkingProcess: undefined,
    visualAnalysis: result.visualAnalysis,
    sceneComposition: result.sceneComposition ?? session.sceneComposition,
    analysisProvenance: result.provenance,
    results: mergeResults(session.results, result.results),
    detectedTags: [...new Set([...(session.detectedTags ?? []), ...result.detectedTags])],
    elements: mergeElements(session.elements ?? [], result.elements),
    isAnalyzed: true,
    updatedAt: now,
  };
}
