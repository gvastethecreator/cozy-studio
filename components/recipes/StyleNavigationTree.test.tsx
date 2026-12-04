/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StyleNavigationTree } from './StyleNavigationTree';

it('moves focus through expanded packs and categories without selecting until Enter', () => {
  const choose = vi.fn();
  const nodes = [
    {
      id: 'packs',
      label: 'Installed packs',
      children: [
        {
          id: 'pack',
          label: 'Lighting',
          children: [{ id: 'category', label: 'Studio', count: '3', onActivate: choose }],
        },
      ],
    },
  ];
  const { rerender } = render(
    <StyleNavigationTree label="Styles" nodes={nodes} selectedId={null} />,
  );
  const root = screen.getByRole('treeitem', { name: 'Installed packs' });
  root.focus();
  fireEvent.keyDown(root, { key: 'ArrowRight' });
  fireEvent.keyDown(root, { key: 'ArrowRight' });
  const pack = screen.getByRole('treeitem', { name: 'Lighting' });
  expect(document.activeElement).toBe(pack);
  fireEvent.keyDown(pack, { key: 'ArrowRight' });
  fireEvent.keyDown(pack, { key: 'ArrowRight' });
  const category = screen.getByRole('treeitem', { name: 'Studio, 3' });
  expect(document.activeElement).toBe(category);
  expect(choose).not.toHaveBeenCalled();
  fireEvent.keyDown(category, { key: 'Enter' });
  expect(choose).toHaveBeenCalledOnce();
  rerender(<StyleNavigationTree label="Styles" nodes={nodes} selectedId="category" />);
  expect(category.getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(category, { key: 'ArrowLeft' });
  fireEvent.keyDown(pack, { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(pack);
  expect(pack.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('treeitem', { name: 'Studio, 3' })).toBeNull();
});
