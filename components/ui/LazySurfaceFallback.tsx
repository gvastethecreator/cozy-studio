import { CozyMascot } from '../CozyMascot';
import React, { useEffect, useState } from 'react';

import { cn } from '../../lib/utils';

interface LazySurfaceFallbackProps {
  label: string;
  className?: string;
  /** Grace period before showing the spinner so cached/fast transitions do not flash. */
  delayMs?: number;
}

export const LazySurfaceFallback: React.FC<LazySurfaceFallbackProps> = ({
  label,
  className = 'absolute inset-0 grid place-items-center studio-scrim studio-muted',
  delayMs = 180,
}) => {
  const [visible, setVisible] = useState(delayMs <= 0);

  useEffect(() => {
    if (delayMs <= 0) return;
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs]);

  if (!visible) {
    return <output aria-live="polite" aria-label={label} className="sr-only" />;
  }

  return (
    <output aria-live="polite" className={cn('studio-muted', className)}>
      <div className="flex flex-col items-center gap-2 text-[10px] font-medium tracking-wide">
        <CozyMascot size={112} state="working" />
        <span>{label}</span>
      </div>
    </output>
  );
};
