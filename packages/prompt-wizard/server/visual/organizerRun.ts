import { MAX_CATALOG_COLLECTION_NAME } from '../../../shared/src/catalogCollections';
import type { OrganizerPlan, OrganizerProgressEventPayload } from '../../../shared/src/organizer';
import type { PromptWizardEvent } from '../../../shared/src/types';
import {
  VISUAL_ANALYSIS_SCHEMA_VERSION,
  type AnalysisProviderId,
  type VisualAnalysisRequest,
} from '../../domain/analysis/contracts';
import { analysisDeadlines } from '../../domain/analysis/limits';
import type { ClaudeCodeEffort } from '../../domain/analysis/providers';
import { ORGANIZER_BATCH_SIZE } from '../../domain/analysis/schema';
import { normalizeScopedAnalysisOutput } from '../../domain/analysis/validation';
import { buildAnalysisInstructions } from '../../services/ai/analysisRequest';
import type { CozyCatalogAccess, OrganizerCatalogImageSummary } from '../local/cozyCatalog';
import type { LibraryHolder } from '../local/libraryHolder';
import { mergeOrganizerResults, slugTag, type OrganizerImageResult } from '../local/organizer';
import { parseStrictJson } from '../strictJson';
import type { VisualAnalysisRuntime } from './analysisRuntime';
import { validateAnalysisImage } from './requestValidation';

/** Contact-sheet layout: 4 x 3 cells of 384 px stay under the 1568 px analysis edge. */
export const ORGANIZER_SHEET = { columns: 4, cell: 384 } as const;

/** The agent the user picked for analysis, as the Wizard's settings hold it. */
export interface OrganizerAgent {
  providerId: AnalysisProviderId;
  model?: string;
  effort?: ClaudeCodeEffort;
  timeoutMs?: number;
}

export interface OrganizerRunDeps {
  library: LibraryHolder;
  catalog: CozyCatalogAccess;
  runtime: VisualAnalysisRuntime;
  publish: (event: PromptWizardEvent) => void;
  log: (level: 'info' | 'warn', message: string) => void;
  /** The route's failure code for a thrown run error (`analysis_timeout`, `client_auth_required`…). */
  failureCode: (error: unknown) => string;
}

/** Batches of one workspace each, in scope order, at most `ORGANIZER_BATCH_SIZE` images. */
export function organizerBatches(images: OrganizerCatalogImageSummary[]) {
  const byWorkspace = new Map<string, OrganizerCatalogImageSummary[]>();
  for (const image of images) {
    const list = byWorkspace.get(image.workspaceId) ?? [];
    list.push(image);
    byWorkspace.set(image.workspaceId, list);
  }
  const batches: { workspaceId: string; images: OrganizerCatalogImageSummary[] }[] = [];
  for (const [workspaceId, list] of byWorkspace) {
    for (let offset = 0; offset < list.length; offset += ORGANIZER_BATCH_SIZE) {
      batches.push({ workspaceId, images: list.slice(offset, offset + ORGANIZER_BATCH_SIZE) });
    }
  }
  return batches;
}

/**
 * The in-app Cozy Organizer run. The agent the user picked for analysis looks at the scope
 * in batches: each batch is one numbered contact sheet of the images' copies, sent with scope
 * `organizer` (instruction from `buildAnalysisInstructions`, flat per-image schema). Progress goes
 * out as `prompt_wizard.organizer_progress`. The merge pass then folds the names and the plan is
 * saved as `pending_review`. Nothing is written to the Library here.
 *
 * A batch whose answer does not validate is skipped (its images go to `skippedImageIds`); a
 * failure of the agent itself (sign-in, rate limit, deadline, process) stops the run as `failed`.
 * Cancel aborts the agent and saves the plan as `cancelled`.
 */
export async function runOrganizerAgent(
  deps: OrganizerRunDeps,
  input: {
    plan: OrganizerPlan;
    images: OrganizerCatalogImageSummary[];
    vocabulary: {
      existingTagsByWorkspace: Record<string, string[]>;
      existingCollectionsByWorkspace: Record<string, string[]>;
    };
    agent: OrganizerAgent;
    signal: AbortSignal;
  },
): Promise<OrganizerPlan> {
  const { plan, images, vocabulary, agent, signal } = input;
  const startedAt = performance.now();
  const batches = organizerBatches(images);
  const total = batches.length;
  const progress = (phase: OrganizerProgressEventPayload['phase'], done: number) =>
    deps.publish({
      type: 'prompt_wizard.organizer_progress',
      payload: {
        planId: plan.id,
        phase,
        done,
        total,
        elapsedMs: Math.round(performance.now() - startedAt),
      },
    });
  const save = (next: OrganizerPlan) =>
    deps.library.run((opened) => opened.saveOrganizerPlan(next));
  const finish = async (next: OrganizerPlan) => {
    const saved = await save(next);
    const revision = await deps.library.run((opened) => opened.revision());
    deps.publish({ type: 'prompt_wizard.library_changed', payload: { revision } });
    return saved;
  };

  const results: OrganizerImageResult[] = [];
  const skipped = new Set<string>();
  let current = plan;
  progress('reading', 0);
  try {
    for (let index = 0; index < batches.length; index += 1) {
      signal.throwIfAborted();
      const batch = batches[index]!;
      const sheet = await deps.catalog.organizerContactSheet!(
        batch.images.map((image) => image.id),
        ORGANIZER_SHEET,
      );
      const placedSet = new Set(sheet.placed);
      for (const image of batch.images) if (!placedSet.has(image.id)) skipped.add(image.id);
      if (sheet.placed.length > 0) {
        progress('analyzing', index);
        const instructions = buildAnalysisInstructions({
          scope: 'organizer',
          organizer: {
            cells: sheet.placed.length,
            existingTags: vocabulary.existingTagsByWorkspace[batch.workspaceId] ?? [],
            existingCollections: vocabulary.existingCollectionsByWorkspace[batch.workspaceId] ?? [],
            guidance: plan.guidance,
          },
        });
        const request: VisualAnalysisRequest = {
          schemaVersion: VISUAL_ANALYSIS_SCHEMA_VERSION,
          providerId: agent.providerId,
          scope: 'organizer',
          options: { generateTechnicalReport: false, generateGeneralPrompts: false },
          image: validateAnalysisImage({
            mimeType: sheet.mimeType,
            base64: Buffer.from(sheet.bytes).toString('base64'),
          }),
          systemInstruction: instructions.systemInstruction,
          outputSchema: instructions.outputSchema,
          ...(agent.model ? { model: agent.model } : {}),
          ...(agent.effort ? { effort: agent.effort } : {}),
          ...(agent.timeoutMs ? { timeoutMs: agent.timeoutMs } : {}),
        };
        const deadline = AbortSignal.timeout(
          analysisDeadlines(agent.providerId, agent.timeoutMs).routeMs,
        );
        const raw = await deps.runtime.analyze(request, AbortSignal.any([signal, deadline]));
        signal.throwIfAborted();
        let answer: ReturnType<typeof normalizeScopedAnalysisOutput> | null = null;
        try {
          answer = normalizeScopedAnalysisOutput(
            typeof raw === 'string' ? parseStrictJson(raw) : raw,
            'organizer',
          );
        } catch {
          deps.log('warn', `organizer batch ${index + 1}/${total} skipped (report_invalid)`);
        }
        const answered = new Set<string>();
        if (answer?.scope === 'organizer') {
          for (const entry of answer.images) {
            const id = sheet.placed[entry.cell - 1];
            if (!id || answered.has(id)) continue;
            answered.add(id);
            const own = batch.images.find((image) => image.id === id)!;
            const ownTags = new Set(own.tags);
            const tags = [
              ...new Set(entry.tags.map(slugTag).filter((tag): tag is string => Boolean(tag))),
            ].filter((tag) => !ownTags.has(tag));
            const collection =
              entry.collection && entry.collection.length <= MAX_CATALOG_COLLECTION_NAME
                ? entry.collection
                : null;
            results.push({ id, workspaceId: batch.workspaceId, tags, collection });
          }
        }
        for (const id of sheet.placed) if (!answered.has(id)) skipped.add(id);
      }
      current = await save({
        ...current,
        progress: { done: index + 1, total },
        updatedAt: new Date().toISOString(),
      });
      progress('analyzing', index + 1);
    }
  } catch (error) {
    const cancelled = signal.aborted;
    progress(cancelled ? 'cancelled' : 'failed', current.progress?.done ?? 0);
    const code = cancelled ? 'analysis_cancelled' : deps.failureCode(error);
    deps.log(cancelled ? 'info' : 'warn', `organizer run stopped (${code})`);
    return finish({
      ...current,
      status: cancelled ? 'cancelled' : 'failed',
      progress: null,
      error: code,
      updatedAt: new Date().toISOString(),
    });
  }

  progress('merging', total);
  const merged = mergeOrganizerResults(results, vocabulary);
  const done = await finish({
    ...current,
    status: 'pending_review',
    groups: merged.groups,
    unchangedIds: merged.unchangedIds,
    skippedImageIds: [...skipped],
    progress: null,
    updatedAt: new Date().toISOString(),
  });
  progress('done', total);
  deps.log(
    'info',
    `organizer run finished · ${agent.providerId} · ${total} batches · ${((performance.now() - startedAt) / 1000).toFixed(1)}s`,
  );
  return done;
}
