import { useEffect, useRef } from 'react';

interface UseGenerationQueueControllerProps {
  isGenerating: boolean;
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
  isGenerating,
  isQueueOpen,
  setIsQueueOpen,
}: UseGenerationQueueControllerProps) {
  const wasGeneratingRef = useRef(isGenerating);

  useEffect(() => {
    const justStartedGenerating = isGenerating && !wasGeneratingRef.current;
    wasGeneratingRef.current = isGenerating;

    if (justStartedGenerating && !isQueueOpen && window.innerWidth >= OVERLAY_WIDTH) {
      setIsQueueOpen(true);
    }
  }, [isGenerating, isQueueOpen, setIsQueueOpen]);
}
