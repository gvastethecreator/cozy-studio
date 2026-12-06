import { useEffect, useState } from 'react';
import { useAnalysisStore } from '../store/analysisStore';

/** 102 s → 1:42. */
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.max(0, Math.round(seconds) % 60)).padStart(2, '0')}`;

/**
 * The time since the analysis started. It ticks here, on its own, so a second passing repaints
 * only this number and not the view or the store's other readers.
 */
export function ElapsedClock() {
  const startTime = useAnalysisStore((state) => state.startTime);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [startTime]);
  return <span className="font-mono">{clock((now - startTime) / 1000)}</span>;
}
