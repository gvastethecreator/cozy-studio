import type { StoreErrorCode } from '../../../../packages/shared/src/store';

export class StoreError extends Error {
  constructor(
    readonly code: StoreErrorCode,
    message: string,
    /** The request surely never left this computer, so the store did not act on it. */
    readonly unsent = false,
  ) {
    super(message);
    this.name = 'StoreError';
  }
}

/** The HTTP status the local API answers with for each reason. */
export const STORE_ERROR_STATUS = {
  offline: 502,
  signed_out: 401,
  expired: 401,
  denied: 403,
  missing: 404,
  sealed: 409,
  changed: 409,
  limited: 429,
  unavailable: 502,
  invalid: 400,
  untrusted: 422,
  damaged: 422,
  incompatible: 422,
  space: 507,
  occupied: 409,
  credentials: 500,
  busy: 503,
  cancelled: 409,
  failed: 500,
} as const satisfies Record<StoreErrorCode, number>;
