/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { Attachment } from '../types';
import { ReferenceTray } from './ReferenceTray';

const attachment: Attachment = {
  id: 'ref-1',
  name: 'hero.png',
  dataUrl: 'data:image/png;base64,aaaa',
  strength: 1,
};

describe('ReferenceTray', () => {
  it('keeps save failure recovery visible outside thumbnail actions', () => {
    const retry = vi.fn(async () => {});
    render(
      <ReferenceTray
        attachments={[attachment]}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onFiles={vi.fn()}
        density="thumbs"
        persistenceErrors={{ [attachment.id]: 'Save failed. Keep a copy.' }}
        onRetryPersistence={retry}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('Save failed');
    fireEvent.click(screen.getByRole('button', { name: 'Retry saving' }));
    expect(retry).toHaveBeenCalledWith(attachment.id);
    expect(screen.getByRole('link', { name: 'Save a copy' }).getAttribute('download')).toBe(
      'hero.png',
    );
    // The block reads like the other failed states: the name is the title and the full reason
    // survives in the tooltip of the clamped body.
    const alert = screen.getByRole('alert');
    expect(alert.querySelector('[data-tooltip="hero.png"]')?.textContent).toBe('hero.png');
    expect(alert.querySelector('[data-tooltip="Save failed. Keep a copy."]')?.className).toContain(
      'line-clamp-2',
    );
  });
  it('removes a thumbnail from the Create references panel', () => {
    const onRemove = vi.fn();
    render(
      <div className="create-tools">
        <div className="create-reference-list">
          <ReferenceTray
            attachments={[attachment]}
            onEdit={vi.fn()}
            onRemove={onRemove}
            onFiles={vi.fn()}
            density="thumbs"
          />
        </div>
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove hero.png' }));
    expect(onRemove).toHaveBeenCalledWith('ref-1');
  });

  it('clears a preview failure when the same reference gets a new source', () => {
    const view = render(
      <ReferenceTray
        attachments={[attachment]}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onFiles={vi.fn()}
      />,
    );
    fireEvent.error(view.container.querySelector('img')!);
    expect(screen.getByText('Preview unavailable · replace this image')).toBeTruthy();
    // The persisted copy replaces the blob under the same id: it never failed to load.
    view.rerender(
      <ReferenceTray
        attachments={[{ ...attachment, dataUrl: '/library/refs/hero.webp' }]}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onFiles={vi.fn()}
      />,
    );
    expect(screen.queryByText('Preview unavailable · replace this image')).toBeNull();
  });

  it('clears the failure when the same source later loads', () => {
    render(
      <ReferenceTray
        attachments={[attachment]}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onFiles={vi.fn()}
      />,
    );
    const image = document.querySelector('img')!;
    fireEvent.error(image);
    const preview = image.closest('button')!;
    expect(preview.getAttribute('aria-description')).toBe(
      'Preview unavailable · replace this image',
    );
    expect(screen.getByText('Preview unavailable · replace this image')).toBeTruthy();
    // Removed and re-added under the same deterministic id and source: the key matches, but
    // the new img element loads fine, so the failure must clear.
    fireEvent.load(image);
    expect(preview.hasAttribute('aria-description')).toBe(false);
    expect(screen.queryByText('Preview unavailable · replace this image')).toBeNull();
  });
});
