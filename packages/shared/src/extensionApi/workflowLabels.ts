import { isRecord } from '../types';
import type { CodeExtensionWorkflow } from './manifest';

// The last label Studio saw for each workflow id (ADR 0019 → D-e), so the Library filter, job
// names, load recipe and agents can still name a workflow after its extension is gone. It holds
// text only: no code, no paths, no secrets.

export const MAX_WORKFLOW_LABELS = 200;
const MAX_TITLE_CHARS = 80;

export interface WorkflowLabel {
  title: { en: string; es?: string };
  extensionId: string;
  extensionTitle: string;
  /** Epoch milliseconds the manifest was last seen; the oldest entries go first. */
  seenAt: number;
}

export type WorkflowLabels = Record<string, WorkflowLabel>;

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX_TITLE_CHARS) : null;

/** Keeps only well-formed entries, at most `MAX_WORKFLOW_LABELS`, newest first. */
export function readWorkflowLabels(raw: unknown): WorkflowLabels {
  if (!isRecord(raw)) return {};
  const entries: [string, WorkflowLabel][] = [];
  for (const [recipeId, value] of Object.entries(raw)) {
    if (!isRecord(value) || !isRecord(value.title) || recipeId.length > 160) continue;
    const en = text(value.title.en);
    const extensionId = text(value.extensionId);
    const extensionTitle = text(value.extensionTitle);
    const seenAt =
      typeof value.seenAt === 'number' && Number.isFinite(value.seenAt) ? value.seenAt : 0;
    if (!en || !extensionId || !extensionTitle) continue;
    const es = text(value.title.es);
    entries.push([
      recipeId,
      { title: { en, ...(es ? { es } : {}) }, extensionId, extensionTitle, seenAt },
    ]);
  }
  entries.sort((a, b) => b[1].seenAt - a[1].seenAt);
  return Object.fromEntries(entries.slice(0, MAX_WORKFLOW_LABELS));
}

/**
 * The cache with the seen workflows added. Returns the same object when nothing changed, so the
 * caller writes the file only when it has to.
 */
export function recordWorkflowLabels(
  labels: WorkflowLabels,
  seen: readonly {
    extensionId: string;
    extensionTitle: string;
    workflow: Pick<CodeExtensionWorkflow, 'recipeId' | 'labels'>;
  }[],
  now: number,
): WorkflowLabels {
  let changed = false;
  const next: WorkflowLabels = { ...labels };
  for (const { extensionId, extensionTitle, workflow } of seen) {
    const en = text(workflow.labels.en.title);
    if (!en) continue;
    const es = text(workflow.labels.es?.title);
    const previous = next[workflow.recipeId];
    const same =
      previous?.title.en === en &&
      previous.title.es === (es ?? undefined) &&
      previous.extensionId === extensionId &&
      previous.extensionTitle === (text(extensionTitle) ?? extensionTitle);
    if (same) continue;
    next[workflow.recipeId] = {
      title: { en, ...(es ? { es } : {}) },
      extensionId,
      extensionTitle: text(extensionTitle) ?? extensionId,
      seenAt: now,
    };
    changed = true;
  }
  return changed ? readWorkflowLabels(next) : labels;
}

/** The label of a workflow id. The id can come from an image file, so only own keys count. */
export function findWorkflowLabel(labels: WorkflowLabels, recipeId: string): WorkflowLabel | null {
  return Object.hasOwn(labels, recipeId) ? labels[recipeId] : null;
}

/** The cached title in a language, English when it has none. */
export function workflowLabelTitle(label: WorkflowLabel, language: string) {
  return (language === 'es' ? label.title.es : undefined) ?? label.title.en;
}
