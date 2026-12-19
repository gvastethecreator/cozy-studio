import { existsSync, readdirSync } from 'node:fs';
import type { Database } from 'bun:sqlite';
import { resolveLibraryPathFromRoot } from './library';

/** The unpublished modules of this server: all of them unless the developer switch is on. */

interface UsageSources {
  db: Database;
  libraryDirs: readonly string[];
}

/**
 * Whether the user's data shows that they used a module: a job or an image of one of its
 * workflows, or a saved run of its own. A module that starts off stays on for such a person.
 */

/** The upgrade reader supplies historical IDs even after their modules leave the registry. */
export function hasWorkflowUsage(ids: readonly string[], sources: UsageSources): boolean {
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
           OR json_extract(CASE WHEN json_valid(source_spec_json) THEN source_spec_json END, '$.recipeId') IN (${marks}) LIMIT 1`,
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
  const folder = ids.find((id) => id === 'animation-sequence' || id === 'sprite-atlas');
  if (!folder) return false;
  return sources.libraryDirs.some((dir) => {
    const runs = resolveLibraryPathFromRoot(dir, 'state', folder);
    try {
      return existsSync(runs) && readdirSync(runs).length > 0;
    } catch {
      return false;
    }
  });
}
