/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import DropZoneOverlay from '../components/DropZoneOverlay';
import { useImageInputSurface } from './useImageInputSurface';

afterEach(cleanup);

const fileDrag = { dataTransfer: { types: ['Files'], files: [] } };

it('clears the drop hint when a nested reference tray consumes the drop or the drag ends', () => {
  const onFiles = vi.fn();
  const onTrayDrop = vi.fn();
  function InputSurface() {
    const { isDragging, handleDragOver, handleDragLeave, handleDrop } = useImageInputSurface({
      onFiles,
    });
    return (
      <div onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
        <DropZoneOverlay isVisible={isDragging} />
        <div
          data-testid="reference-tray"
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onTrayDrop();
          }}
        >
          <span data-testid="tray-child" />
        </div>
      </div>
    );
  }
  render(<InputSurface />);
  const tray = screen.getByTestId('reference-tray');
  // The overlay stays mounted for the fade. A nested drop and dragend must both hide it.
  const overlay = screen.getByText('Drop images to add them').closest('[aria-hidden]');
  expect(overlay?.classList.contains('opacity-0')).toBe(true);
  fireEvent.dragOver(tray, fileDrag);
  expect(overlay?.classList.contains('opacity-100')).toBe(true);
  const child = screen.getByTestId('tray-child');
  fireEvent.dragEnter(child, fileDrag);
  // Crossing from the child back into the tray pairs enter and leave; the overlay stays.
  fireEvent.dragLeave(child, { ...fileDrag, relatedTarget: tray });
  expect(overlay?.classList.contains('opacity-100')).toBe(true);
  // Leaving the window itself has no target and ends the drag state at once.
  fireEvent.dragLeave(tray, { ...fileDrag, relatedTarget: null });
  expect(overlay?.classList.contains('opacity-0')).toBe(true);
  fireEvent.dragOver(tray, fileDrag);
  expect(overlay?.classList.contains('opacity-100')).toBe(true);
  fireEvent.drop(tray, fileDrag);
  expect(overlay?.classList.contains('opacity-0')).toBe(true);
  expect(onTrayDrop).toHaveBeenCalledOnce();
  expect(onFiles).not.toHaveBeenCalled();

  fireEvent.dragOver(tray, fileDrag);
  expect(overlay?.classList.contains('opacity-100')).toBe(true);
  fireEvent.dragEnd(tray, fileDrag);
  expect(overlay?.classList.contains('opacity-0')).toBe(true);
});

it('cancels drags that carry no files without showing the drop hint', () => {
  const onFiles = vi.fn();
  const onUnsupported = vi.fn();
  function InputSurface() {
    const { isDragging, handleDragOver, handleDragLeave, handleDrop } = useImageInputSurface({
      onFiles,
      onUnsupported,
    });
    return (
      <div
        data-testid="surface"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <DropZoneOverlay isVisible={isDragging} />
      </div>
    );
  }
  render(<InputSurface />);
  const overlay = screen.getByText('Drop images to add them').closest('[aria-hidden]');
  const surface = screen.getByTestId('surface');
  const textDrag = { dataTransfer: { types: ['text/plain'], files: [] } };
  fireEvent.dragEnter(surface, textDrag);
  // Still cancelled, so a dropped link cannot navigate the browser away from Studio.
  expect(fireEvent.dragOver(surface, textDrag)).toBe(false);
  expect(overlay?.classList.contains('opacity-0')).toBe(true);
  fireEvent.drop(surface, textDrag);
  expect(onUnsupported).not.toHaveBeenCalled();
  const image = new File(['image'], 'sky.png', { type: 'image/png' });
  fireEvent.drop(surface, { dataTransfer: { files: [image, new File(['text'], 'notes.txt')] } });
  expect(onUnsupported).toHaveBeenCalledOnce();
  expect(onFiles).toHaveBeenCalledWith([image]);
  fireEvent.paste(surface, { clipboardData: { files: [new File(['text'], 'notes.txt'), image] } });
  expect(onUnsupported).toHaveBeenCalledTimes(2);
  expect(onFiles).toHaveBeenNthCalledWith(2, [image]);
});
