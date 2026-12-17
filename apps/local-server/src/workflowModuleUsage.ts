import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import {
  hiddenWorkflowModules,
  UNPUBLISHED_WORKFLOWS_ENV,
  WORKFLOW_MODULES,
  type WorkflowModuleId,
} from '../../../packages/shared/src/workflowModules';

/** The unpublished modules of this server: all of them unless the developer switch is on. */
export function serverHiddenWorkflowModules() {
  return hiddenWorkflowModules(process.env[UNPUBLISHED_WORKFLOWS_ENV]);
}

/** Run folders under `<library>/state/` that only one module writes. */
const MODULE_RUN_FOLDERS: Partial<Record<WorkflowModuleId, string>> = {
  'animation-sequence': 'animation-sequence',
  'sprite-atlas': 'sprite-atlas',
};

/**
 * Whether the user's data shows that they used a module: a job or an image of one of its
 * workflows, or a saved run of its own. A module that starts off stays on for such a person.
 */
export function isWorkflowModuleInUse(
  id: WorkflowModuleId,
  sources: { db: Database; libraryDirs: readonly string[] },
): boolean {
  const workflowModule = WORKFLOW_MODULES.find((entry) => entry.id === id);
  if (!workflowModule) return false;
  const ids = [...new Set<string>([...workflowModule.recipeIds, ...workflowModule.workflows])];
  if (ids.length > 0) {
    const marks = ids.map(() => '?').join(', ');
    const used = (sql: string) => {
      try {
        return sources.db.query(sql).get(...ids, ...ids) != null;
      } catch {
        return false;
      }
    };
    if (
      used(
        `SELECT 1 FROM jobs WHERE recipe_id IN (${marks})
           OR json_extract(source_spec_json, '$.recipeId') IN (${marks}) LIMIT 1`,
      )
    ) {
      return true;
    }
    try {
      if (
        sources.db
          .query(`SELECT 1 FROM catalog_images WHERE recipe_id IN (${marks}) LIMIT 1`)
          .get(...ids) != null
      ) {
        return true;
      }
    } catch {
      // A missing table means no data of this kind.
    }
  }
  const folder = MODULE_RUN_FOLDERS[id];
  if (!folder) return false;
  return sources.libraryDirs.some((dir) => {
    const runs = path.join(dir, 'state', folder);
    try {
      return existsSync(runs) && readdirSync(runs).length > 0;
    } catch {
      return false;
    }
  });
}
