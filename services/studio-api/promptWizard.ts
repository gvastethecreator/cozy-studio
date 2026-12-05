import { request } from './http';

/** One call to the Prompt Wizard routes. Cozy's local guard applies; the header marks the Wizard. */
export function requestPromptWizard<T>(
  path: string,
  { body, signal }: { body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  return request<T>(`/api/prompt-wizard${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'X-Requested-With': 'PromptWizard' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    cache: 'no-store',
  });
}

/**
 * The Wizard's data lives outside its module prefix, so it can be seen and erased while the
 * module is off.
 */
const PROMPT_WIZARD_DATA = '/api/workflow-modules/prompt-wizard/data';

export function getPromptWizardData(): Promise<{ present: boolean }> {
  return request(PROMPT_WIZARD_DATA, { cache: 'no-store' });
}

/** Backs up the library, checks the copy and deletes the file. */
export function erasePromptWizardData(): Promise<{ erased: boolean; backupPath: string | null }> {
  return request(`${PROMPT_WIZARD_DATA}/erase`, { method: 'POST' });
}
