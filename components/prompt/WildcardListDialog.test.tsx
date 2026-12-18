/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import React from 'react';
import { WildcardListDialog } from './WildcardListDialog';
import type { WildcardSelection } from './wildcardImport';
import type { WildcardImportResult } from '../../packages/shared/src/wildcards/types';
import { importWildcardFiles } from '../../services/studio-api/wildcards';

const control = vi.hoisted(() => ({
  pending: [] as { resolve: (selection: WildcardSelection | null) => void }[],
  saves: [] as { resolve: (result: WildcardImportResult) => void }[],
}));
vi.mock('./wildcardImport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./wildcardImport')>()),
  selectionFromDrop: vi.fn(
    () =>
      new Promise<WildcardSelection | null>((resolve) => {
        control.pending.push({ resolve });
      }),
  ),
}));
vi.mock('../../services/studio-api/wildcards', () => ({
  getWildcardListText: vi.fn(),
  importWildcardFiles: vi.fn(
    () =>
      new Promise<WildcardImportResult>((resolve) => {
        control.saves.push({ resolve });
      }),
  ),
  saveWildcardList: vi.fn(),
}));

function selection(name: string): WildcardSelection {
  const file = new File(['one\n'], name, { type: 'text/plain' });
  return { name, folder: false, bytes: file.size, files: [{ path: name, file }] };
}

afterEach(() => {
  cleanup();
  control.pending.length = 0;
  control.saves.length = 0;
});

function renderImport() {
  render(
    <WildcardListDialog
      action={{ kind: 'import' }}
      sources={[]}
      onClose={() => {}}
      onSaved={() => {}}
    />,
  );
  const surface = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!surface) throw new Error('dialog content missing');
  return surface;
}

async function settleDrop(index: number, name: string) {
  await act(async () => {
    control.pending[index].resolve(selection(name));
    await Promise.resolve();
  });
}

it('applies only the latest drop when slow file reads answer out of order', async () => {
  const surface = renderImport();
  const transfer = {} as DataTransfer;
  fireEvent.drop(surface, { dataTransfer: transfer });
  fireEvent.drop(surface, { dataTransfer: transfer });
  expect(control.pending).toHaveLength(2);
  // The second read is faster and lands first.
  await act(async () => {
    control.pending[1].resolve(selection('second-list.txt'));
    await Promise.resolve();
  });
  await screen.findByText('second-list.txt');
  // The slower first read must not overwrite the newer pick.
  await act(async () => {
    control.pending[0].resolve(selection('first-list.txt'));
    await Promise.resolve();
  });
  await new Promise((done) => setTimeout(done, 30));
  expect(screen.queryByText('first-list.txt')).toBeNull();
  expect(screen.getByText('second-list.txt')).toBeTruthy();
});

it('keeps a manual picker choice when an older drop answers later', async () => {
  const surface = renderImport();
  fireEvent.drop(surface, { dataTransfer: {} as DataTransfer });
  const chooser = document.querySelector<HTMLInputElement>('[data-slot="file-upload-input"]');
  if (!chooser) throw new Error('file input missing');
  const chosen = new File(['one\n'], 'chosen-list.txt', { type: 'text/plain' });
  Object.defineProperty(chosen, 'webkitRelativePath', { value: '' });
  fireEvent.change(chooser, { target: { files: [chosen] } });
  await screen.findByText('chosen-list.txt');
  await settleDrop(0, 'dropped-list.txt');
  await new Promise((done) => setTimeout(done, 30));
  expect(screen.getByText('chosen-list.txt')).toBeTruthy();
  expect(screen.queryByText('dropped-list.txt')).toBeNull();
});

it('does not apply or restart a slow drop once closing reaches the discard prompt', async () => {
  const surface = renderImport();
  const transfer = {} as DataTransfer;
  fireEvent.change(screen.getByLabelText('New collection name'), { target: { value: 'keep-me' } });
  fireEvent.drop(surface, { dataTransfer: transfer });
  expect(control.pending).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByText('Discard unsaved changes?');
  fireEvent.drop(surface, { dataTransfer: transfer });
  expect(control.pending).toHaveLength(1);
  await settleDrop(0, 'late-list.txt');
  await new Promise((done) => setTimeout(done, 30));
  expect(screen.queryByText('late-list.txt')).toBeNull();
});

it('ignores a slow drop when the import save starts', async () => {
  const surface = renderImport();
  const transfer = {} as DataTransfer;
  fireEvent.drop(surface, { dataTransfer: transfer });
  await settleDrop(0, 'first-list.txt');
  await screen.findByText('first-list.txt');
  fireEvent.drop(surface, { dataTransfer: transfer });
  expect(control.pending).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  await screen.findByText('Importing…');
  expect(vi.mocked(importWildcardFiles)).toHaveBeenCalledOnce();
  await settleDrop(1, 'second-list.txt');
  await new Promise((done) => setTimeout(done, 30));
  expect(screen.getByText('first-list.txt')).toBeTruthy();
  expect(screen.queryByText('second-list.txt')).toBeNull();
  await act(async () => {
    control.saves[0].resolve({
      source: 'user.first-list',
      listCount: 1,
      entryCount: 1,
      unresolvedCalls: 0,
    });
    await Promise.resolve();
  });
});
