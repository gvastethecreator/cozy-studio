import {
  CHATGPT_CREDIT_CONFIRMATION_REQUIRED,
  type ChatgptUsageStatus,
} from '../packages/shared/src/chatgptUsage';
import { t } from '../lib/i18n';
import { StudioApiError } from './studio-api/http';

/** What the batch makes, when the caller knows it: the dialog then shows an estimated total. */
export interface CreditSpendBatch {
  images: number;
  imageModel?: string;
}

/** Asks the user whether a ChatGPT batch may spend credits; resolves true to spend. */
export type CreditSpendConfirmer = (request: {
  usage: ChatgptUsageStatus | null;
  message: string;
  batch?: CreditSpendBatch;
}) => Promise<boolean>;

let confirmer: CreditSpendConfirmer | null = null;

/** The UI registers its dialog here; services call it when Studio asks before spending. */
export function registerCreditSpendConfirmer(next: CreditSpendConfirmer) {
  confirmer = next;
  return () => {
    if (confirmer === next) confirmer = null;
  };
}

// One dialog at a time, in the order the batches asked. Concurrent callers (a batch click starts
// several jobs at once) used to overwrite the open dialog and silently cancel every earlier one.
let confirmationQueue: Promise<unknown> = Promise.resolve();

function enqueueConfirmation(request: {
  usage: ChatgptUsageStatus | null;
  message: string;
  batch?: CreditSpendBatch;
}): Promise<boolean> {
  const ask = confirmationQueue.then(() => (confirmer ? confirmer(request) : false));
  confirmationQueue = ask.then(
    () => undefined,
    () => false,
  );
  return ask;
}

export class CreditSpendDeclinedError extends Error {
  constructor() {
    super(t('credits.confirm.declined'));
    this.name = 'CreditSpendDeclinedError';
  }
}

function readUsage(payload: Record<string, unknown> | null): ChatgptUsageStatus | null {
  const usage = payload?.usage;
  return usage && typeof usage === 'object' ? (usage as ChatgptUsageStatus) : null;
}

/**
 * Sends a request once without credit consent. When Studio answers that the jobs would spend
 * ChatGPT credits, asks the user once and repeats the request with consent.
 */
export async function withCreditSpendConfirmation<T>(
  send: (confirmCreditSpend: boolean) => Promise<T>,
  batch?: CreditSpendBatch,
): Promise<T> {
  try {
    return await send(false);
  } catch (error) {
    if (
      !(error instanceof StudioApiError) ||
      error.code !== CHATGPT_CREDIT_CONFIRMATION_REQUIRED ||
      !confirmer
    )
      throw error;
    const confirmed = await enqueueConfirmation({
      usage: readUsage(error.payload),
      message: error.message,
      batch,
    });
    if (!confirmed) throw new CreditSpendDeclinedError();
    return send(true);
  }
}
