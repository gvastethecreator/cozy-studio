import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Database } from 'bun:sqlite';

/** The unpublished modules of this server: all of them unless the developer switch is on. */

/** Run folders under `<library>/state/` that only one module writes. */
const MODULE_RUN_FOLDERS: Partial<Record<WorkflowModuleId, string>> = {
  'animation-sequence': 'animation-sequence',
  'sprite-atlas': 'sprite-atlas',
};

/**
 * Whether the user's data shows that they used a module: a job or an image of one of its
 * workflows, or a saved run of its own. A module that starts off stays on for such a person.
 */
