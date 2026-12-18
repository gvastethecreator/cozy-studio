/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import {
  CreditSpendDeclinedError,
  registerCreditSpendConfirmer,
  withCreditSpendConfirmation,
} from './creditSpendConfirmation';
import {
  registerWildcardCombinationConfirmer,
  WildcardCombinationsDeclinedError,
  withWildcardConfirmation,
} from './wildcardConfirmation';
import { StudioApiError } from './studio-api/http';

function creditRequired() {
  return new StudioApiError('Confirm the credit spend', {
    status: 409,
    code: 'chatgpt_credits_confirmation_required',
  });
}

function deferred() {
  let resolve!: (value: boolean) => void;
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => vi.restoreAllMocks());

it('asks one batch at a time, in order, when generations overlap', async () => {
  const calls: string[] = [];
  const gates: { resolve: (value: boolean) => void }[] = [];
  const unregister = registerCreditSpendConfirmer((request) => {
    calls.push(request.batch?.imageModel ?? 'none');
    const gate = deferred();
    gates.push(gate);
    return gate.promise;
  });
  try {
    const send = (label: string) => async (confirmCreditSpend: boolean) => {
      if (!confirmCreditSpend) throw creditRequired();
      return label;
    };
    const first = withCreditSpendConfirmation(send('first'), { images: 1, imageModel: 'one' });
    const second = withCreditSpendConfirmation(send('second'), { images: 1, imageModel: 'two' });
    const third = withCreditSpendConfirmation(send('third'), { images: 1, imageModel: 'three' });
    await vi.waitFor(() => expect(calls).toEqual(['one']));
    // The first dialog is still open: the later batches wait instead of replacing it.
    await new Promise((done) => setTimeout(done, 20));
    expect(calls).toEqual(['one']);
    gates[0].resolve(true);
    await vi.waitFor(() => expect(calls).toEqual(['one', 'two']));
    gates[1].resolve(false);
    await expect(second).rejects.toBeInstanceOf(CreditSpendDeclinedError);
    await vi.waitFor(() => expect(calls).toEqual(['one', 'two', 'three']));
    gates[2].resolve(true);
    await expect(first).resolves.toBe('first');
    await expect(third).resolves.toBe('third');
  } finally {
    for (const gate of gates) gate.resolve(false);
    unregister();
  }
});

it('serializes wildcard combination dialogs the same way', async () => {
  let open = 0;
  const seen: number[] = [];
  const gates: { resolve: (value: boolean) => void }[] = [];
  const unregister = registerWildcardCombinationConfirmer((request) => {
    open += 1;
    expect(open).toBe(1);
    seen.push(request.jobs);
    const gate = deferred();
    gates.push(gate);
    return gate.promise.finally(() => {
      open -= 1;
    });
  });
  try {
    const send = (jobs: number) => Promise.resolve(jobs);
    const first = withWildcardConfirmation({ jobs: 2, providerId: 'dry_run' }, send);
    const second = withWildcardConfirmation({ jobs: 5, providerId: 'dry_run' }, send);
    await vi.waitFor(() => expect(seen).toEqual([2]));
    gates[0].resolve(false);
    await expect(first).rejects.toBeInstanceOf(WildcardCombinationsDeclinedError);
    await vi.waitFor(() => expect(seen).toEqual([2, 5]));
    gates[1].resolve(true);
    await expect(second).resolves.toBe(5);
  } finally {
    for (const gate of gates) gate.resolve(false);
    unregister();
  }
});
