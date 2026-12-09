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
const timers = new Map<string, ReturnType<typeof setTimeout>>();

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
): string {
  const id = Math.random().toString(36).slice(2, 11);
  toasts = [...toasts, { id, message: msg, type, duration, action, placement }];
  if (placement !== 'status') {
    playUiSound(TOAST_SOUNDS[type], { dropIfLocked: true });
  }
  emit();
  if (duration > 0 && typeof window !== 'undefined') {
    const timer = setTimeout(() => {
      removeToastFromStore(id);
    }, duration);
    timers.set(id, timer);
  }
  return id;
}

export function removeToastFromStore(id: string) {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
  const next = toasts.filter((toast) => toast.id !== id);
  if (next.length === toasts.length) return;
  toasts = next;
  emit();
}
