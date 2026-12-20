/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { CreateWorkflowPicker } from './CreateWorkflowPicker';
import type { CodeExtensionListItem } from '../../packages/shared/src/extensionApi/api';

vi.mock('../../lib/recipeRouteModules', () => ({ preloadRecipeComponent: vi.fn() }));
vi.mock('../../lib/studioViewportRouteSurfaces', () => ({
  preloadStudioViewportSurface: vi.fn(),
}));
const extensions: CodeExtensionListItem[] = [];
const labels = (title: string) => ({ en: { title, description: title } });
const workshop = {
  id: 'example.fixture-workflow',
  state: 'enabled',
  workflows: [
    {
      recipeId: 'example.fixture-workflow/sketch',
      labels: labels('Sketch'),
      category: 'character',
      card: 'assets/sketch.webp',
      aliases: ['fixture-outline', 'fixture-shading'],
      views: [
        {
          mode: 'outline',
          alias: 'fixture-outline',
          labels: labels('Outline'),
          card: 'assets/outline.webp',
        },
        {
          mode: 'shading',
          alias: 'fixture-shading',
          labels: labels('Shading'),
          card: 'assets/shading.webp',
        },
      ],
    },
    {
      recipeId: 'example.fixture-workflow/board',
      labels: labels('Board'),
      category: 'story',
      card: 'assets/board.webp',
    },
  ],
} as CodeExtensionListItem;

vi.mock('../../lib/codeExtensionState', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/codeExtensionState')>()),
  useCodeExtensions: () => extensions,
}));

beforeAll(async () => {
  // Keep Vite's cold module compilation outside the interaction wait.
  await import('../recipes/RecipeDiscoveryList');
});

afterEach(() => {
  cleanup();
  extensions.length = 0;
});

describe('CreateWorkflowPicker', () => {
  it('keeps Default selected and does not navigate when Default is chosen', async () => {
    const onSelectRecipe = vi.fn();
    const onPreviewRecipe = vi.fn();

    render(
      <CreateWorkflowPicker onSelectRecipe={onSelectRecipe} onPreviewRecipe={onPreviewRecipe} />,
    );

    const trigger = screen.getByRole('button', { name: 'Workflow: Default' });
    expect(within(trigger).getByText('Workflow')).toBeTruthy();
    expect(within(trigger).getByText('Default')).toBeTruthy();
    fireEvent.click(trigger);
    const listbox = screen.getByRole('listbox', { name: 'Workflows' });
    expect(listbox).toBeTruthy();
    expect(screen.getByRole('dialog').className).toContain('custom-scrollbar');
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0].querySelector('img.create-workflow-card-art')?.getAttribute('src')).toMatch(
      /workflow-cards\/default\.webp/,
    );
    expect(screen.queryByRole('option', { name: /open styles/i })).toBeNull();

    fireEvent.click(await screen.findByRole('option', { name: 'Default' }));
    expect(onSelectRecipe).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox', { name: 'Workflows' })).toBeNull();
  });

  it('navigates to an enabled extension workflow', async () => {
    extensions.push(workshop);
    const onSelectRecipe = vi.fn();
    const onPreviewRecipe = vi.fn();

    render(
      <CreateWorkflowPicker onSelectRecipe={onSelectRecipe} onPreviewRecipe={onPreviewRecipe} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Workflow: Default' }));
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(5);
    const scenes = options.map((option) => {
      const art = option.querySelector('img.create-workflow-card-art');
      expect(art?.getAttribute('width')).toBe('640');
      expect(art?.getAttribute('height')).toBe('480');
      expect(art?.getAttribute('alt')).toBe('');
      return art?.getAttribute('src');
    });
    expect(new Set(scenes).size).toBe(options.length);
    expect(scenes.slice(1)).toEqual(
      ['sketch', 'outline', 'shading', 'board'].map((name) =>
        expect.stringContaining('/api/ext/example.fixture-workflow/assets/' + name + '.webp'),
      ),
    );
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'fixture-outline' } });
    expect(screen.getAllByRole('option')).toEqual([
      screen.getByRole('option', { name: 'Open outline' }),
    ]);
    fireEvent.change(search, { target: { value: 'Character' } });
    expect(
      screen.getAllByRole('option').map((option) => option.getAttribute('aria-label')),
    ).toEqual(['Open sketch', 'Open outline', 'Open shading']);
    fireEvent.click(screen.getByRole('option', { name: /open sketch/i }));

    expect(onSelectRecipe).toHaveBeenCalled();
    const [recipeId] = onSelectRecipe.mock.calls[0];
    expect(recipeId).toBe('example.fixture-workflow/sketch');
  });

  it('returns to Default through the optional default handler', async () => {
    const onSelectDefault = vi.fn();

    render(
      <CreateWorkflowPicker
        selectedLabel="Sketch"
        onSelectRecipe={vi.fn()}
        onSelectDefault={onSelectDefault}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Workflow: Sketch' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Default' }));
    expect(onSelectDefault).toHaveBeenCalledTimes(1);
  });
  it('marks an alias selected and supports keyboard navigation and focus return', async () => {
    extensions.push(workshop);
    render(
      <CreateWorkflowPicker
        selectedId="fixture-outline"
        selectedLabel="Outline"
        onSelectRecipe={vi.fn()}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Workflow: Outline' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const selected = await screen.findByRole('option', { name: 'Open outline' });
    expect(screen.getByRole('group', { name: 'Character' }).contains(selected)).toBe(true);
    expect(selected.getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(selected));
    expect(screen.getByRole('dialog').getAttribute('data-entry')).toBe('css');
    fireEvent.keyDown(selected, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Open shading' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(selected);
    fireEvent.keyDown(selected, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Open board' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    fireEvent.click(trigger);
    expect(await screen.findByRole('listbox', { name: 'Workflows' })).toBeTruthy();
    fireEvent.pointerDown(document.body, { button: 0, pointerId: 1, isPrimary: true });
    fireEvent.pointerUp(document.body, { button: 0, pointerId: 1, isPrimary: true });
    fireEvent.click(document.body);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
});
