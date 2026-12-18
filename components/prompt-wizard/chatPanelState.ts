// Whether the Wizard chat panel is open and what it was opened with. Cozy's shell and entry
// points write here without loading any Wizard code; the panel reads it once it has loaded.
import { useSyncExternalStore } from 'react';
import type { WizardChatOpenRequest } from '../../packages/prompt-wizard/types/chat';

export type WizardChatPanelState =
  | { open: false }
  | {
      open: true;
      /** The latest open request; `nonce` changes on each one, so the panel applies it once. */
      request: (WizardChatOpenRequest & { nonce: number }) | null;
    };

let state: WizardChatPanelState = { open: false };
let nonce = 0;
const listeners = new Set<() => void>();

function set(next: WizardChatPanelState) {
  state = next;
  for (const listener of listeners) listener();
}

/** Opens the panel; a request with context replaces the panel's chips. */
export function openWizardChatPanel(request?: WizardChatOpenRequest) {
  set({ open: true, request: request ? { ...request, nonce: ++nonce } : null });
}

export function closeWizardChatPanel() {
  if (state.open) set({ open: false });
}

export function toggleWizardChatPanel() {
  if (state.open) closeWizardChatPanel();
  else openWizardChatPanel();
}

export function useWizardChatPanel(): WizardChatPanelState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}
