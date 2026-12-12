/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import DropZoneOverlay from '../components/DropZoneOverlay';
import { useImageInputSurface } from './useImageInputSurface';

afterEach(cleanup);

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
        />
      </div>
    );
  }
  render(<InputSurface />);
  const tray = screen.getByTestId('reference-tray');
  // The overlay stays mounted for the fade. A nested drop and dragend must both hide it.
  const overlay = screen.getByText('Drop images to synthesize').closest('[aria-hidden]');
  expect(overlay?.classList.contains('opacity-0')).toBe(true);
  fireEvent.dragOver(tray);
  expect(overlay?.classList.contains('opacity-100')).toBe(true);
  fireEvent.drop(tray);
  expect(overlay?.classList.contains('opacity-0')).toBe(true);
  expect(onTrayDrop).toHaveBeenCalledOnce();
  expect(onFiles).not.toHaveBeenCalled();

  fireEvent.dragOver(tray);
  expect(overlay?.classList.contains('opacity-100')).toBe(true);
  fireEvent.dragEnd(tray);
  expect(overlay?.classList.contains('opacity-0')).toBe(true);
});
