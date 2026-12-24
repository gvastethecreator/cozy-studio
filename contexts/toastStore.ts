import type { ToastMessage } from '../hooks/useToasts';
import { playUiSound, type UiSoundId } from '../services/uiSounds';

type ToastType = ToastMessage['type'];

const TOAST_SOUNDS: Record<ToastType, UiSoundId> = {
  info: 'toast-info',
  success: 'toast-success',
  warning: 'toast-warning',
  error: 'toast-error',
};

let toasts: ToastMessage[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function getToastsSnapshot(): ToastMessage[] {
  return toasts;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function addToastToStore(
  msg: string,
  type: ToastType = 'info',
  duration = 4000,
  action?: ToastMessage['action'],
  placement?: ToastMessage['placement'],
  /** Off when the control that changed already made its own sound. */
  sound = true,
): string {
  const id = Math.random().toString(36).slice(2, 11);
  toasts = [...toasts, { id, message: msg, type, duration, action, placement }];
  if (sound && placement !== 'status') {
    playUiSound(TOAST_SOUNDS[type], { dropIfLocked: true });
  }
  // The message stack owns the one timer: it pauses while the pointer or focus is on a message,
  // and closing a message there removes it here.
  emit();
  return id;
}

export function removeToastFromStore(id: string) {
  const next = toasts.filter((toast) => toast.id !== id);
  if (next.length === toasts.length) return;
  toasts = next;
  emit();
}
