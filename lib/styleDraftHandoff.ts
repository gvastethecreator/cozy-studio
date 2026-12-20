import type {
  UserStylePresetAssets,
  UserStylePresetDraft,
  UserStylePresetSource,
  UserStyleVisualDnaKey,
} from '../packages/shared/src/userStyles';

/**
 * A style draft made outside Styles that the Styles editor opens once. The
 * user reviews and saves it there; nothing is saved by the handoff itself.
 */
export interface StyleDraftHandoff {
  draft: UserStylePresetDraft;
  /** Visual DNA fields the draft leaves empty. The editor marks them and asks before saving. */
  pendingFields: UserStyleVisualDnaKey[];
  /** Fields the agent filled. The editor marks them until the user changes them. */
  suggestedFields?: UserStyleVisualDnaKey[];
  /**
   * Asks the draft's agent for the missing fields alone («Pedir solo esa parte»). Absent
   * when the draft crosses tabs: a function does not survive storage, and the editor hides the
   * button.
   */
  requestFields?: (
    fields: UserStyleVisualDnaKey[],
  ) => Promise<Partial<Record<UserStyleVisualDnaKey, string>>>;
  /** Takes the user back to where the draft came from, once the editor closes or saves. */
  returnTo?: { label: string; run: () => void };
  source: UserStylePresetSource;
  /** Library URLs (`/library/...`), the same value a style card uses as `<img src>`. */
  assets: UserStylePresetAssets;
}

const STORAGE_KEY = 'cozy.styleDraftHandoff';
const MAX_AGE_MS = 10 * 60 * 1000;

let pending: StyleDraftHandoff | null = null;
const listeners = new Set<() => void>();

function readStored(): StyleDraftHandoff | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    window.localStorage.removeItem(STORAGE_KEY);
    const stored = JSON.parse(raw) as { savedAt?: number; handoff?: StyleDraftHandoff };
    if (!stored.handoff || !stored.savedAt || Date.now() - stored.savedAt > MAX_AGE_MS) return null;
    return stored.handoff;
  } catch {
    return null;
  }
}

/** Leaves a draft for the next Styles editor. A newer draft replaces an unopened one. */
export function offerStyleDraft(handoff: StyleDraftHandoff, options: { crossDocument?: boolean }) {
  pending = handoff;
  if (options.crossDocument) {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ savedAt: Date.now(), handoff } satisfies {
          savedAt: number;
          handoff: StyleDraftHandoff;
        }),
      );
    } catch {
    }
  }
  for (const listener of listeners) listener();
}

/**
 * Returns the waiting draft without forgetting it: an editor that unmounts before it opens (React
 * remounts effects in development) must not lose it. Call `clearStyleDraft` once it is open.
 */
export function peekStyleDraft(): StyleDraftHandoff | null {
  pending ??= readStored();
  return pending;
}

/** Forgets the draft the editor opened. A newer draft offered meanwhile stays. */
export function clearStyleDraft(handoff: StyleDraftHandoff) {
  if (pending === handoff) pending = null;
}

/** Calls back when a draft arrives, here or from another tab of the same Cozy. */
export function subscribeStyleDraft(listener: () => void) {
  const fromOtherTab = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY && event.newValue) listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', fromOtherTab);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', fromOtherTab);
  };
}

/** The return action waits here once the editor that opened the draft closes or saves. */
export interface StyleDraftReturn {
  label: string;
  run: () => void;
  saved: boolean;
}

let styleDraftReturn: StyleDraftReturn | null = null;
const returnListeners = new Set<() => void>();
const emitReturn = () => {
  for (const listener of returnListeners) listener();
};

export function armStyleDraftReturn(target: { label: string; run: () => void }) {
  styleDraftReturn = { ...target, saved: false };
  emitReturn();
}

/** The style was saved: the bar says so. */
export function markStyleDraftReturnSaved() {
  if (styleDraftReturn && !styleDraftReturn.saved) {
    styleDraftReturn = { ...styleDraftReturn, saved: true };
    emitReturn();
  }
}

export function clearStyleDraftReturn() {
  if (!styleDraftReturn) return;
  styleDraftReturn = null;
  emitReturn();
}

export const subscribeStyleDraftReturn = (listener: () => void) => {
  returnListeners.add(listener);
  return () => void returnListeners.delete(listener);
};
export const getStyleDraftReturn = () => styleDraftReturn;
