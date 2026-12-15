import {
  errorServerText,
  serverText,
  type ServerText,
} from '../../../../packages/shared/src/serverMessages';

// The credential store keeps only the English `lastError`. This remembers which text it was,
// so a status read can name it; after a restart only the fixed messages still have one.
const texts = new Map<string, ServerText>([
  ['Missing refresh token. Sign in again.', serverText('auth.missingRefreshToken')],
  ['Provider rejected the access token.', serverText('auth.tokenRejected')],
  ['Sign in failed.', serverText('auth.signInFailed')],
  ['Token refresh timed out.', serverText('auth.refreshTimeout')],
  ['Token refresh could not reach the provider.', serverText('auth.refreshUnreachable')],
  [
    'Codex token refresh is rate-limited. Credentials are still valid.',
    serverText('auth.codexRefreshRateLimited'),
  ],
  ['ChatGPT login timed out after 15 minutes.', serverText('auth.chatgptTimeout')],
  ['xAI login timed out.', serverText('auth.xaiTimeout')],
  ['Google login timed out after 15 minutes.', serverText('auth.googleTimeout')],
]);

export function rememberAuthError(message: string, error: unknown) {
  const text = errorServerText(error);
  if (text) texts.set(message, text);
}

export function authErrorText(message: string | null) {
  return message ? texts.get(message) : undefined;
}
