interface PromptWizardRequest {
  body?: unknown;
  token?: string;
  signal: AbortSignal;
}

export function requestPromptWizard(path: string, { body, token, signal }: PromptWizardRequest) {
  return fetch(`/api/prompt-wizard${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'X-Requested-With': 'PromptWizard',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
  });
}
