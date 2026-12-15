import { existsSync, readFileSync } from 'node:fs';
import {
  readWorkflowLabels,
  recordWorkflowLabels,
  type WorkflowLabels,
} from '../../../packages/shared/src/extensionApi/workflowLabels';
import type { CodeExtensionWorkflow } from '../../../packages/shared/src/extensionApi/manifest';
import { atomicWrite } from './auth/store';

/**
 * The last label Studio saw for each workflow id (ADR 0019 → D-e). Titles only, 200 entries at
 * most, kept in one small file next to the extension data; an unreadable file counts as empty.
 */
export interface WorkflowLabelStore {
  read(): WorkflowLabels;
  record(
    seen: readonly {
      extensionId: string;
      extensionTitle: string;
      workflow: Pick<CodeExtensionWorkflow, 'recipeId' | 'labels'>;
    }[],
  ): void;
}

export function createWorkflowLabelStore(filePath: string): WorkflowLabelStore {
  let cache: WorkflowLabels | null = null;
  const read = () => {
    if (cache) return cache;
    try {
      cache = existsSync(filePath)
        ? readWorkflowLabels(JSON.parse(readFileSync(filePath, 'utf8')))
        : {};
    } catch {
      cache = {};
    }
    return cache;
  };
  return {
    read,
    record(seen) {
      const current = read();
      const next = recordWorkflowLabels(current, seen, Date.now());
      if (next === current) return;
      cache = next;
      try {
        atomicWrite(filePath, `${JSON.stringify(next)}\n`);
      } catch {
        /* The cache is a convenience; a failed write only loses the label after an uninstall. */
      }
    },
  };
}
