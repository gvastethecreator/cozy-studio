// Kept free of imports: Cozy's server entry reads these idle timeouts for every request, also when
// the Prompt Wizard module is off and none of its server code is loaded.

export const PROMPT_WIZARD_API_ROOT = '/api/prompt-wizard/v1';
export const PROVIDER_INSPECTION_MS = 25_000;
export const VISUAL_ANALYSIS_MS = 190_000;

export function getPromptWizardRequestIdleTimeout(method: string, pathname: string) {
  if (method === 'GET' && pathname === `${PROMPT_WIZARD_API_ROOT}/visual/providers`) {
    return PROVIDER_INSPECTION_MS / 1000 + 5;
  }
  if (method === 'POST' && pathname === `${PROMPT_WIZARD_API_ROOT}/visual/analyze`) {
    return VISUAL_ANALYSIS_MS / 1000 + 10;
  }
  if (method === 'POST' && pathname === `${PROMPT_WIZARD_API_ROOT}/library`) return 65;
  return undefined;
}
