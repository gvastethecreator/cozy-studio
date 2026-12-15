import { Button } from '@/components/ui/button';
import React, { useEffect, useState } from 'react';
import {
  IconX as X,
  IconAlertCircleFilled as AlertCircle,
  IconCircleCheckFilled as CheckCircle,
  IconInfoCircleFilled as Info,
  IconAlertTriangleFilled as AlertTriangle,
} from '@tabler/icons-react';
import type { ToastMessage } from '../hooks/useToasts';
import { MotionDiv } from '../lib/gsapMotion';
import { t } from '../lib/i18n';

interface ToastProps {
  toast: ToastMessage;
  onDismiss: (id: string) => void;
}

const icons = {
  error: <AlertCircle className="size-5 text-[color:var(--wb-danger)]" />,
  success: <CheckCircle className="size-5 text-[color:var(--wb-success)]" />,
  info: <Info className="size-5 text-[color:var(--wb-info)]" />,
  warning: <AlertTriangle className="size-5 text-[color:var(--wb-warning)]" />,
};

const progressColors = {
  error: 'bg-[color:var(--wb-danger)]',
  success: 'bg-[color:var(--wb-success)]',
  info: 'bg-[color:var(--wb-info)]',
  warning: 'bg-[color:var(--wb-warning)]',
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
    <MotionDiv
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.2 }}
      className={`relative w-full max-w-md bg-[color:var(--wb-panel)]/95 backdrop-blur-xl rounded-xl shadow-(--shadow-overlay) p-3 border border-[color:var(--wb-line)] studio-toast overflow-hidden`}
      role={toast.type === 'error' ? 'alert' : 'status'}
      aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
    >
      <div className="flex items-center gap-3">
        <div className="flex-shrink-0 mt-0.5">{icons[toast.type]}</div>
        <div className="min-w-0 flex-grow flex flex-col justify-center min-h-[1.5rem]">
          <p className="text-sm text-[color:var(--wb-ink)] font-normal leading-snug">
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
          aria-label={t('settings.inputNotice.dismiss')}
          className="pointer-events-auto size-(--control-height-sm) shrink-0 rounded-md text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)] hover:bg-[color:color-mix(in_srgb,var(--wb-ink)_10%,transparent)] transition-colors flex-shrink-0"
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
    </MotionDiv>
  );
};

export default Toast;
