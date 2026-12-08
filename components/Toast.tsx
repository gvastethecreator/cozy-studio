import { Button } from '@/components/ui/button';
import React, { useEffect, useState } from 'react';
import {
  Xmark as X,
  WarningCircle as AlertCircle,
  CheckCircle,
  InfoCircle as Info,
  WarningTriangle as AlertTriangle,
} from 'iconoir-react';
import type { ToastMessage } from '../hooks/useToasts';

interface ToastProps {
  toast: ToastMessage;
  onDismiss: (id: string) => void;
}

const icons = {
  error: <AlertCircle className="size-5 text-red-400" />,
  success: <CheckCircle className="size-5 text-green-400" />,
  info: <Info className="size-5 text-accent-400" />,
  warning: <AlertTriangle className="size-5 text-yellow-400" />,
};

const borderColors = {
  error: 'border-red-500/50',
  success: 'border-green-500/2',
  info: 'border-accent-500/2',
  warning: 'border-yellow-500/2',
};

const progressColors = {
  error: 'bg-red-500',
  success: 'bg-green-500',
  info: 'bg-accent-500',
  warning: 'bg-yellow-500',
};

const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  const [progress, setProgress] = useState(100);
  const duration = toast.duration || (toast.type === 'error' ? 25000 : 8000); // Errors last longer by default
  // duration 0 keeps the toast until the user dismisses it.
  const persistent = toast.duration === 0;

  useEffect(() => {
    if (persistent) return;
    const startTime = Date.now();
    let animationFrame: number;

    const updateProgress = () => {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, 100 - (elapsed / duration) * 100);
      setProgress(remaining);

      if (elapsed < duration) {
        animationFrame = requestAnimationFrame(updateProgress);
      } else {
        onDismiss(toast.id);
      }
    };

    animationFrame = requestAnimationFrame(updateProgress);

    return () => {
      cancelAnimationFrame(animationFrame);
    };
  }, [toast.id, onDismiss, duration, persistent]);

  return (
    <div
      className={`relative w-full max-w-md bg-[color:var(--wb-panel)]/95 backdrop-blur-xl rounded-xl shadow-[0_8px_30px_rgb(0,0,0,0.5)] p-5 border-l-4 ${borderColors[toast.type]} studio-toast overflow-hidden`}
      role={toast.type === 'error' ? 'alert' : 'status'}
      aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
    >
      <div className="flex items-start gap-4">
        <div className="flex-shrink-0 mt-0.5">{icons[toast.type]}</div>
        <div className="flex-grow flex flex-col justify-center min-h-[1.5rem]">
          <p className="text-base text-[color:var(--wb-ink)] font-medium leading-snug">
            {toast.message}
          </p>
        </div>
        {toast.action && (
          <Button
            variant="secondary"
            type="button"
            onClick={() => {
              onDismiss(toast.id);
              void toast.action?.run();
            }}
            className="pointer-events-auto  "
          >
            {toast.action.label}
          </Button>
        )}
        <Button
          variant="ghost"
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Dismiss"
          className="pointer-events-auto p-1.5 -mr-1.5 -mt-1.5 rounded-full text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)] hover:bg-[color:color-mix(in_srgb,var(--wb-ink)_10%,transparent)] transition-colors flex-shrink-0"
        >
          <X className="size-4" />
        </Button>
      </div>
      {persistent ? null : (
        <div className="absolute bottom-0 left-0 h-1 w-full bg-[color:color-mix(in_srgb,var(--wb-ink)_12%,transparent)]">
          <div
            className={`h-full ${progressColors[toast.type]} origin-left`}
            style={{ transform: `scaleX(${progress / 100})` }}
          />
        </div>
      )}
    </div>
  );
};

export default Toast;
