import { useEffect, useRef } from 'react';

interface UseGenerationQueueControllerProps {
  /** Studio made jobs for a run. A run that still asks or was refused does not count. */
  hasStarted: boolean;
  isQueueOpen: boolean;
  setIsQueueOpen: (isOpen: boolean) => void;
}

/** Below this width Activity lies over the page (see `.studio-operations-rail`). */
const OVERLAY_WIDTH = 640;

/**
 * Open Queue once when a generation transitions from idle to active. On a narrow screen it would
 * cover the work, so there it waits for its button.
 */
export function useGenerationQueueController({
  hasStarted,
  isQueueOpen,
  setIsQueueOpen,
}: UseGenerationQueueControllerProps) {
  const wasStartedRef = useRef(hasStarted);

  useEffect(() => {
    const justStarted = hasStarted && !wasStartedRef.current;
    wasStartedRef.current = hasStarted;

    if (justStarted && !isQueueOpen && window.innerWidth >= OVERLAY_WIDTH) {
      setIsQueueOpen(true);
    }
  }, [hasStarted, isQueueOpen, setIsQueueOpen]);
}
