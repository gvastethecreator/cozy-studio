import { describe, expect, it } from 'vitest';
import { serverText } from '../packages/shared/src/serverMessages';
import { canRetryStudioJob, jobErrorNeedsAccount, readableJobError } from './studioJobRetry';

describe('canRetryStudioJob', () => {
  it('offers a fresh attempt only for confirmed failure or cancellation', () => {
    const job = { providerId: 'comfy' as const, execution: null };
    expect(canRetryStudioJob({ ...job, status: 'queued' })).toBe(false);
    expect(canRetryStudioJob({ ...job, status: 'running' })).toBe(false);
    expect(canRetryStudioJob({ ...job, status: 'needs_review' })).toBe(false);
    expect(canRetryStudioJob({ ...job, status: 'completed' })).toBe(false);
    expect(canRetryStudioJob({ ...job, status: 'failed' })).toBe(true);
    const missing = {
      status: 'failed' as const,
      providerId: 'neon' as const,
      execution: null,
      error: 'Google image_edit task requires an input or external_output asset',
    };
    expect(canRetryStudioJob(missing)).toBe(false);
    expect(readableJobError(missing)).toContain('neon');
    expect(canRetryStudioJob({ ...missing, error: 'Temporary provider error' })).toBe(true);
    expect(canRetryStudioJob({ ...job, status: 'cancelled' })).toBe(true);
    expect(canRetryStudioJob({ providerId: 'codex', status: 'failed', execution: null })).toBe(
      false,
    );
    expect(
      canRetryStudioJob({
        providerId: 'codex',
        status: 'failed',
        execution: {
          model: 'gpt-5.5',
          reasoningEffort: 'medium',
          providerOptions: { codex: { transport: 'codex_app_server' } },
        },
      }),
    ).toBe(true);
  });
});

describe('readableJobError', () => {
  it('names the reason a provider refused and leaves its response out', () => {
    const read = (detail: string, retryAfter?: number) => {
      const prefix = 'My server request failed after 1 attempt(s): ';
      const error = prefix + detail;
      const errorText = serverText('job.request', {
        providerLength: 'My server'.length,
        attempts: 1,
        ...(retryAfter && { retryAfter }),
        detailStart: prefix.length,
      });
      return { text: readableJobError({ status: 'failed', error, errorText }), error };
    };
    expect(read('500 Internal Server Error {"error":{"message":"Boom"}}').text).toBe(
      'My server did not answer correctly. Try again.',
    );
    expect(read('400 Bad Request {"error":{"code":"moderation_blocked"}}').text).toBe(
      'My server blocked this prompt for safety. Edit the prompt before retrying.',
    );
    expect(read('429 Too Many Requests', 18).text).toContain('18 s');
    expect(read('429 quota exceeded, see billing', 18).text).toContain('18 s');
    expect(read('429 {"code":"insufficient_quota"}', 18).text).toContain('credit limit');
    expect(read('401 Unauthorized {"error":{"code":"token_expired"}}').text).toBe(
      'The session with My server expired. Sign in again in Settings → Providers.',
    );
    const refused = read('401 Unauthorized');
    expect(refused.text).toBe('My server did not accept the API key. Check it in Settings.');
    expect(jobErrorNeedsAccount(refused.error)).toBe(true);
  });
});
