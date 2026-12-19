import { useCallback, useEffect, useRef, useState } from 'react';

interface UseImageInputSurfaceProps {
  onFiles: (files: File[]) => void;
  onUnsupported?: () => void;
  enabled?: boolean;
}

function filterImageFiles(files: Iterable<File>) {
  return Array.from(files).filter((file) => file.type.startsWith('image/'));
}

// Text and link drags carry no files: the drop hint is only for files. `types` stays readable
// in protected mode, when the files themselves are not.
function isFileDrag(event: DragEvent | React.DragEvent) {
  return event.dataTransfer?.types.includes('Files') === true;
}

/**
 * Centralize browser paste and drag/drop image ingestion so the shell can opt
 * into image input without owning low-level DOM event plumbing.
 */
export function useImageInputSurface({
  onFiles,
  onUnsupported,
  enabled = true,
}: UseImageInputSurfaceProps) {
  const [isDragging, setIsDragging] = useState(false);
  const dragDepth = useRef(0);

  useEffect(() => {
    const clearDrag = () => {
      dragDepth.current = 0;
      setIsDragging(false);
    };
    if (!enabled) {
      clearDrag();
      return;
    }
    const dragEnter = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      dragDepth.current += 1;
      setIsDragging(true);
    };
    const dragLeave = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      // No target means the drag left the window (or a hovered node was removed mid-drag and its
      // leave never paired): do not wait for the count to reach zero.
      if (event.relatedTarget === null) {
        clearDrag();
        return;
      }
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setIsDragging(false);
    };
    // Capture pairs at the window: crossing a child or a reference tray leaves one element but
    // enters another, so only the last paired leave hides the overlay.
    window.addEventListener('dragenter', dragEnter, true);
    window.addEventListener('dragleave', dragLeave, true);
    // Nested reference trays consume drops before the shell's bubble handler.
    window.addEventListener('drop', clearDrag, true);
    window.addEventListener('dragend', clearDrag, true);
    return () => {
      window.removeEventListener('dragenter', dragEnter, true);
      window.removeEventListener('dragleave', dragLeave, true);
      window.removeEventListener('drop', clearDrag, true);
      window.removeEventListener('dragend', clearDrag, true);
    };
  }, [enabled]);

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

  const handleDragOver = useCallback((event: React.DragEvent) => {
    // Every drag is cancelled here: without it a link or text dropped on the shell would make the
    // browser navigate away from Studio. Only file drags light the overlay.
    event.preventDefault();
    event.stopPropagation();
    if (!isFileDrag(event)) return;
    // Some drag sources begin with dragover here; a normal file drag already counted dragenter.
    if (dragDepth.current === 0) dragDepth.current = 1;
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      dragDepth.current = 0;
      setIsDragging(false);

      const files = filterImageFiles(event.dataTransfer.files as Iterable<File>);
      if (files.length < event.dataTransfer.files.length) onUnsupported?.();
      if (files.length > 0) {
        onFiles(files);
      }
    },
    [onFiles, onUnsupported],
  );

  return {
    isDragging: enabled && isDragging,
    handleDragOver: enabled ? handleDragOver : undefined,
    handleDragLeave: enabled ? handleDragLeave : undefined,
    handleDrop: enabled ? handleDrop : undefined,
  };
}
