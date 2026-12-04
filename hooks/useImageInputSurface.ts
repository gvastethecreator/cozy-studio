import { useCallback, useEffect, useState } from 'react';

interface UseImageInputSurfaceProps {
  onFiles: (files: File[]) => void;
  enabled?: boolean;
}

function filterImageFiles(files: Iterable<File>) {
  return Array.from(files).filter((file) => file.type.startsWith('image/'));
}

/**
 * Centralize browser paste and drag/drop image ingestion so the shell can opt
 * into image input without owning low-level DOM event plumbing.
 */
export function useImageInputSurface({ onFiles, enabled = true }: UseImageInputSurfaceProps) {
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    const clearDrag = () => setIsDragging(false);
    // Nested reference trays consume drops before the shell's bubble handler.
    window.addEventListener('drop', clearDrag, true);
    window.addEventListener('dragend', clearDrag, true);
    return () => {
      window.removeEventListener('drop', clearDrag, true);
      window.removeEventListener('dragend', clearDrag, true);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const handleGlobalPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;

      const files: File[] = [];
      for (let index = 0; index < items.length; index += 1) {
        if (!items[index].type.includes('image')) continue;
        const file = items[index].getAsFile();
        if (file) files.push(file);
      }

      if (files.length > 0) {
        onFiles(files);
      }
    };

    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [enabled, onFiles]);

  const handleDragOver = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!isDragging) setIsDragging(true);
    },
    [isDragging],
  );

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDragging(false);

      const files = filterImageFiles(event.dataTransfer.files as Iterable<File>);
      if (files.length > 0) {
        onFiles(files);
      }
    },
    [onFiles],
  );

  return {
    isDragging: enabled && isDragging,
    handleDragOver: enabled ? handleDragOver : undefined,
    handleDragLeave: enabled ? handleDragLeave : undefined,
    handleDrop: enabled ? handleDrop : undefined,
  };
}
