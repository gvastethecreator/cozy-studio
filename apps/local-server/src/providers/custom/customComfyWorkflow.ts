import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isCustomProviderId } from '../../../../../packages/shared/src/customProviders';
import { resolveLibraryPath } from '../../library';

/**
 * The workflow of a custom `comfy-workflow` provider: a Studio-managed copy in
 * `.studio/providers/<id>/workflow.json` next to the database (ADR 0017). Descriptors, jobs and
 * agent answers never carry it.
 */
export function customWorkflowPath(providerId: string, resolve = resolveLibraryPath) {
  if (!isCustomProviderId(providerId)) throw new Error('Invalid custom provider id.');
  return resolve('.studio', 'providers', providerId, 'workflow.json');
}

/** The saved workflow, or null when the file is missing or not JSON. */
export function readCustomWorkflow(providerId: string, resolve = resolveLibraryPath): unknown {
  try {
    return JSON.parse(readFileSync(customWorkflowPath(providerId, resolve), 'utf8')) as unknown;
  } catch {
    return null;
  }
}

export function writeCustomWorkflow(
  providerId: string,
  workflow: unknown,
  resolve = resolveLibraryPath,
) {
  const file = customWorkflowPath(providerId, resolve);
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(workflow, null, 2)}\n`);
  renameSync(temporary, file);
}

export function removeCustomWorkflow(providerId: string, resolve = resolveLibraryPath) {
  rmSync(path.dirname(customWorkflowPath(providerId, resolve)), { recursive: true, force: true });
}
