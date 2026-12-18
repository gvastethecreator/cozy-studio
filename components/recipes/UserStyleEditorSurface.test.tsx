/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { UserStyleEditorSurface } from './UserStyleEditorSurface';
import { createEmptyUserStyleDraft } from './userStyleDraftBuilders';
import { createUserStylePreset, draftUserStylePreset } from '../../services/studio-api/userStyles';

vi.mock('../../services/studio-api/userStyles', () => ({
  createUserStylePreset: vi.fn(async (input) => ({ ...input, id: 'saved-style' })),
  updateUserStylePreset: vi.fn(),
  archiveUserStylePreset: vi.fn(),
  duplicateUserStylePreset: vi.fn(),
  draftUserStylePreset: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps edits across sections, previews DNA and saves the complete custom style', async () => {
  const onSaved = vi.fn();
  render(
    <UserStyleEditorSurface
      sessionId={1}
      mode="create"
      initialDraft={createEmptyUserStyleDraft()}
      initialSource={null}
      onClose={() => {}}
      onSaved={onSaved}
      onArchived={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Midnight Ink' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Visual DNA' }));
  fireEvent.change(screen.getByLabelText('Aesthetic'), { target: { value: 'Bold black ink' } });
  expect(screen.getByLabelText('Style draft preview').textContent).toContain('Bold black ink');
  for (const [key, label] of [
    ['ArrowRight', 'References'],
    ['ArrowLeft', 'Visual DNA'],
    ['End', 'Assistant'],
    ['ArrowRight', 'Identity'],
    ['ArrowLeft', 'Assistant'],
    ['Home', 'Identity'],
  ]) {
    fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key });
    const tab = screen.getByRole('tab', { name: label });
    expect(document.activeElement).toBe(tab);
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByRole('tab').filter((item) => item.tabIndex === 0)).toEqual([tab]);
  }
  expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Midnight Ink');
  fireEvent.click(screen.getByRole('button', { name: 'Save style' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(createUserStylePreset).toHaveBeenCalledWith(
    expect.objectContaining({
      name: 'Midnight Ink',
      visualDna: expect.objectContaining({ aesthetic: 'Bold black ink' }),
    }),
  );
});

it('opens a modal, handles Escape and releases the scroll lock on close', async () => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  const onClose = vi.fn();
  const previousOverflow = document.documentElement.style.overflow;
  const { unmount } = render(
    <div>
      <header aria-label="Studio toolbar">
        <button type="button">Open Library</button>
      </header>
      <main>
        <UserStyleEditorSurface
          sessionId={1}
          mode="create"
          initialDraft={createEmptyUserStyleDraft()}
          initialSource={null}
          onClose={onClose}
          onSaved={() => {}}
          onArchived={() => {}}
        />
      </main>
      <footer aria-label="Studio status">Studio status</footer>
    </div>,
  );
  const dialog = screen.getByRole('dialog');
  expect(dialog.hasAttribute('data-open')).toBe(true);
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  await waitFor(() => expect(document.documentElement.style.overflow).toBe('hidden'));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close style editor' }));
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  unmount();
  expect(document.contains(dialog)).toBe(false);
  expect(document.documentElement.style.overflow).toBe(previousOverflow);
});

it('keeps edits made while an assistant answer is in flight', async () => {
  let finishAssist!: (value: {
    draft: ReturnType<typeof createEmptyUserStyleDraft>;
    warnings: string[];
    source: 'local_fallback';
  }) => void;
  vi.mocked(draftUserStylePreset).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishAssist = resolve;
      }),
  );
  render(
    <UserStyleEditorSurface
      sessionId={1}
      mode="create"
      initialDraft={createEmptyUserStyleDraft()}
      initialSource={null}
      onClose={() => {}}
      onSaved={() => {}}
      onArchived={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('tab', { name: 'Assistant' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply assistant draft' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Identity' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'User-named style' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Visual DNA' }));
  fireEvent.change(screen.getByLabelText('Aesthetic'), {
    target: { value: 'User-written ink texture' },
  });

  const answer = createEmptyUserStyleDraft();
  answer.name = 'Assistant name';
  answer.category = 'Assistant category';
  answer.visualDna = { ...answer.visualDna, aesthetic: 'Assistant chrome texture' };
  await act(async () => {
    finishAssist({ draft: answer, warnings: [], source: 'local_fallback' });
    await Promise.resolve();
  });

  expect(screen.getByLabelText('Aesthetic')).toHaveProperty('value', 'User-written ink texture');
  fireEvent.click(screen.getByRole('tab', { name: 'Identity' }));
  expect(screen.getByLabelText('Name')).toHaveProperty('value', 'User-named style');
  expect(screen.getByLabelText('Category')).toHaveProperty('value', 'Assistant category');
});

it('blocks saving while a missing-field request runs and keeps text typed during it', async () => {
  const draft = createEmptyUserStyleDraft();
  draft.visualDna = { ...draft.visualDna, aesthetic: '' };
  let finishRequest!: (value: { aesthetic: string }) => void;
  render(
    <UserStyleEditorSurface
      sessionId={1}
      mode="create"
      initialDraft={draft}
      initialSource={null}
      pendingFields={['aesthetic']}
      requestFields={() =>
        new Promise((resolve) => {
          finishRequest = resolve;
        })
      }
      onClose={() => {}}
      onSaved={() => {}}
      onArchived={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('tab', { name: 'Visual DNA' }));
  fireEvent.click(screen.getByRole('button', { name: 'Ask only for this part' }));
  const save = screen.getByRole('button', { name: 'Save style' }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/^Aesthetic/), {
    target: { value: 'Written while asking' },
  });

  await act(async () => {
    finishRequest({ aesthetic: 'Agent answer' });
    await Promise.resolve();
  });

  expect(screen.getByLabelText(/^Aesthetic/)).toHaveProperty('value', 'Written while asking');
  expect((screen.getByRole('button', { name: 'Save style' }) as HTMLButtonElement).disabled).toBe(
    false,
  );
});
