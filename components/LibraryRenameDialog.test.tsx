/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CatalogRenameInput, CatalogRenamePreview } from '../packages/shared/src';
import LibraryRenameDialog from './LibraryRenameDialog';
import { previewCatalogRename, renameCatalogImages } from '../services/studio-api/catalog';

vi.mock('../contexts/GlobalContext', () => ({
  useToastUi: () => ({ addToast: vi.fn() }),
}));
vi.mock('../lib/codeExtensionState', () => ({ useCodeExtensions: () => [] }));
vi.mock('../services/studio-api/catalog', () => ({
  previewCatalogRename: vi.fn(),
  renameCatalogImages: vi.fn(),
  suggestCatalogImageNames: vi.fn(),
  undoCatalogRename: vi.fn(),
}));

afterEach(cleanup);

function preview(token: string): CatalogRenamePreview {
  return {
    rows: [
      {
        imageId: 'one',
        from: 'old.png',
        to: 'new.png',
        title: 'new',
        status: 'rename',
      },
    ],
    renameCount: 1,
    unchangedCount: 0,
    skippedCount: 0,
    suffixedCount: 0,
    planToken: token,
  };
}

it('does not apply a preview token after the rename input changes', async () => {
  const imageIds = Array.from({ length: 201 }, (_, index) => `image-${index}`);
  let resolveChanged!: (value: CatalogRenamePreview) => void;
  vi.mocked(previewCatalogRename).mockImplementation(async (input: CatalogRenameInput) => {
    if (input.template?.pattern === '{date}-{prompt}') return preview('token-old');
    return new Promise<CatalogRenamePreview>((resolve) => {
      resolveChanged = resolve;
    });
  });
  vi.mocked(renameCatalogImages).mockResolvedValue({
    operationId: 'rename-operation',
    renamedCount: 1,
    skipped: [],
    failed: [],
  });
  render(<LibraryRenameDialog imageIds={imageIds} onClose={vi.fn()} />);
  await screen.findByText('1 to rename · 0 unchanged · 0 skipped');
  const applyButton = screen.getByRole('button', { name: 'Rename' }) as HTMLButtonElement;
  expect(applyButton.disabled).toBe(false);

  fireEvent.change(screen.getByRole('textbox', { name: 'Name pattern' }), {
    target: { value: '{id}' },
  });
  expect(applyButton.disabled).toBe(true);
  fireEvent.click(applyButton);
  expect(renameCatalogImages).not.toHaveBeenCalled();

  await waitFor(() => expect(resolveChanged).toBeDefined());
  resolveChanged(preview('token-new'));
  await waitFor(() => expect(applyButton.disabled).toBe(false));
  fireEvent.click(applyButton);
  expect(renameCatalogImages).toHaveBeenCalledWith(
    expect.objectContaining({ template: expect.objectContaining({ pattern: '{id}' }) }),
    'token-new',
  );
});
