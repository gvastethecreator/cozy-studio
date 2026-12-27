/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { DEFAULT_GENERATION_CONFIG } from '../constants';
import ImageCarousel from './ImageCarousel';
import { openCatalogImageFolder } from '../services/studio-api/catalog';

const toast = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock('../contexts/GlobalContext', () => ({
  useToastUi: () => toast,
}));
vi.mock('../contexts/WorkspaceContext', () => ({
  useWorkspaceState: () => ({ activeWorkspaceId: 'default' }),
}));
vi.mock('../services/studio-api/catalog', () => ({
  CATALOG_ORGANIZATION_CHANGED: 'studio:catalog-organization-changed',
  CATALOG_TAG_APPEARANCE_CHANGED: 'studio:catalog-tag-appearance-changed',
  listCatalogTags: vi.fn().mockResolvedValue([]),
  listCatalogCollections: vi.fn().mockResolvedValue([]),
  getCatalogCollectionSelection: vi.fn().mockResolvedValue([]),
  openCatalogImageFolder: vi.fn().mockResolvedValue(undefined),
}));

// Pay Vite's first transform of the lazy menu chain here, so findByRole only waits for the render.
beforeAll(async () => {
  await import('./ui/menu');
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  Reflect.deleteProperty(document, 'fullscreenEnabled');
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('keeps the canvas while hiding details, navigates from a fitted image and pans a zoomed one', async () => {
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
  const resizeCallbacks = new Map<Element, () => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: () => void) {}
      observe(element: Element) {
        resizeCallbacks.set(element, this.callback);
      }
      disconnect() {}
    },
  );
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scroll,
  });
  const images = ['first', 'second'].map((id) => ({
    id,
    src: `/library/${id}.png`,
    batchId: 'batch',
    createdAt: 0,
    config: {
      ...DEFAULT_GENERATION_CONFIG,
      prompt: 'Saved prompt',
      attachments: [{ id: 'reference', name: 'source.png', dataUrl: '/source.png', strength: 1 }],
    },
  }));
  const select = vi.fn();
  const loadConfig = vi.fn();
  render(
    <ImageCarousel
      activeImage={images[0]}
      allImages={images}
      activeGenerationConfig={null}
      onClose={vi.fn()}
      onDelete={vi.fn()}
      onRegenerate={vi.fn()}
      onAddToContext={vi.fn()}
      onLoadConfig={loadConfig}
      onToggleFavorite={vi.fn()}
      onActiveImageChange={select}
    />,
  );
  const canvas = screen.getByRole('group', { name: /Image controls: .* to zoom, arrows to pan/ });
  const fullscreenSurface = canvas.closest<HTMLElement>('.carousel-viewer')!;
  const requestFullscreen = vi.fn().mockResolvedValue(undefined);
  Object.assign(fullscreenSurface, { requestFullscreen });
  expect(fullscreenSurface.tagName).toBe('DIV');
  expect(fullscreenSurface.closest('[role=dialog]')).toBe(
    screen.getByRole('dialog', { name: 'Image viewer' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' }));
  expect(requestFullscreen).toHaveBeenCalledOnce();
  const compare = screen.getByRole('button', { name: 'Compare with original' });
  Object.assign(compare, { setPointerCapture: vi.fn() });
  fireEvent.pointerDown(compare, { pointerId: 1, isPrimary: true, button: 0 });
  expect(compare.getAttribute('aria-pressed')).toBe('true');
  expect(fireEvent.contextMenu(compare)).toBe(false);
  fireEvent.pointerCancel(compare, { pointerId: 1 });
  expect(compare.getAttribute('aria-pressed')).toBe('false');
  const strip = screen.getByRole('toolbar', { name: 'Image thumbnails' });
  const activeThumbnail = screen.getByRole('button', { name: 'Open image 1 of 2' });
  scroll.mockClear();
  act(resizeCallbacks.get(strip)!);
  expect(scroll).not.toHaveBeenCalled();
  Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 320 });
  act(resizeCallbacks.get(strip)!);
  expect(scroll.mock.contexts.at(-1)).toBe(activeThumbnail);
  expect(scroll).toHaveBeenLastCalledWith({
    behavior: 'instant',
    block: 'nearest',
    inline: 'center',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Hide image details' }));
  expect(screen.queryByRole('complementary', { name: 'Image details' })).toBeNull();
  expect(screen.getByRole('group', { name: /Image controls: .* to zoom, arrows to pan/ })).toBe(
    canvas,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Show image details' }));
  expect(screen.getByRole('complementary', { name: 'Image details' })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Reuse prompt and settings' }));
  expect(loadConfig).toHaveBeenLastCalledWith(images[0].config, { imageId: images[0].id });
  fireEvent.click(screen.getByRole('button', { name: 'Reuse with the original references' }));
  expect(loadConfig).toHaveBeenLastCalledWith(images[0].config, {
    imageId: images[0].id,
    restoreOriginalReferences: true,
  });
  fireEvent.keyDown(screen.getByRole('button', { name: 'Next image' }), { key: 'ArrowRight' });
  // Studio hears about a step once the user stops, or at once when the viewer closes.
  await waitFor(() => expect(select).toHaveBeenCalledWith('second'));
  select.mockClear();
  // A fitted image gives the arrows to navigation; once zoomed, they pan instead.
  fireEvent.keyDown(canvas, { key: 'ArrowLeft' });
  await waitFor(() => expect(select).toHaveBeenCalledOnce());
  expect(
    screen.getByRole('button', { name: 'Open image 1 of 2' }).getAttribute('aria-pressed'),
  ).toBe('true');
  select.mockClear();
  fireEvent.keyDown(canvas, { key: '+' });
  fireEvent.keyDown(canvas, { key: 'ArrowLeft' });
  expect(
    screen.getByRole('button', { name: 'Open image 1 of 2' }).getAttribute('aria-pressed'),
  ).toBe('true');
  vi.stubGlobal('navigator', { clipboard: undefined });
  fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }));
  expect(toast.addToast).toHaveBeenCalledWith(
    'Clipboard is not available in this browser.',
    'error',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close image viewer' }));
  expect(select).toHaveBeenCalledWith('second');
});

it('opens full actions for an inactive thumbnail without changing selection or navigating with menu arrows', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
  const images = ['first', 'second'].map((id) => ({
    id,
    src: `/library/${id}.png`,
    sourceUrl: `/library/original-${id}.png`,
    thumbnail: `/library/thumb-${id}.webp`,
    localPath: `C:/Studio/original-${id}.png`,
    batchId: 'batch',
    createdAt: 0,
    origin: 'imported' as const,
    detailLevel: 'detail' as const,
    config: { ...DEFAULT_GENERATION_CONFIG, prompt: id === 'first' ? '' : 'Saved prompt' },
  }));
  const favorite = vi.fn();
  const select = vi.fn();
  const remove = vi.fn();
  render(
    <ImageCarousel
      activeImage={images[0]}
      allImages={images}
      activeGenerationConfig={null}
      onClose={vi.fn()}
      onDelete={remove}
      onRegenerate={vi.fn()}
      onAddToContext={vi.fn()}
      onLoadConfig={vi.fn()}
      onToggleFavorite={favorite}
      onActiveImageChange={select}
    />,
  );
  // The size the Library already loaded fills the canvas until the original has loaded.
  const canvas = screen.getByRole('group', { name: /Image controls: .* to zoom, arrows to pan/ });
  const canvasSources = () =>
    Array.from(canvas.querySelectorAll('img'), (image) => image.getAttribute('src'));
  expect(canvasSources()).toEqual([
    `${images[0].sourceUrl}?variant=thumb&max=320`,
    images[0].sourceUrl,
  ]);
  fireEvent.load(canvas.querySelector(`img[src="${images[0].sourceUrl}"]`)!);
  expect(canvasSources()).toEqual([images[0].sourceUrl]);
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Open image 2 of 2' }), {
    clientX: 77,
    clientY: 88,
  });
  await screen.findByRole('menuitem', { name: 'Add favorite' });
  await waitFor(() =>
    expect(screen.getByRole('menu', { name: 'Image actions' }).style.left).toBe('77px'),
  );
  expect(screen.getByRole('menu', { name: 'Image actions' }).style.top).toBe('88px');
  for (const name of [
    'Use as reference',
    'Reuse prompt and settings',
    'Generate variation',
    'Download',
    'Move to Trash',
  ]) {
    expect(screen.getByRole('menuitem', { name })).toBeDefined();
  }
  // Copies and the file have their own submenus, so the menu itself stays short.
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }));
  await screen.findByRole('menuitem', { name: 'Copy image' });
  fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Copy prompt' }), { key: 'ArrowRight' });
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('menuitem', { name: 'File' }));
  const original = await screen.findByRole('menuitem', { name: 'Open image in new tab' });
  expect(original.getAttribute('href')).toBe(
    new URL(images[1].sourceUrl, window.location.href).href,
  );
  expect(original.getAttribute('target')).toBe('_blank');
  expect(original.getAttribute('rel')).toBe('noopener noreferrer');
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open containing folder' }));
  expect(openCatalogImageFolder).toHaveBeenCalledWith('second');
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  focus.mockRestore();
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Open image 2 of 2' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Add favorite' }));
  expect(favorite).toHaveBeenCalledWith('second');
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Open image 2 of 2' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to Trash' }));
  expect(remove).toHaveBeenCalledWith('second');
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Open image 1 of 2' }));
  await screen.findByRole('menuitem', { name: 'Copy image' });
  expect(screen.queryByRole('menuitem', { name: 'Copy prompt' })).toBeNull();
  expect(screen.queryByRole('menuitem', { name: 'Reuse prompt and settings' })).toBeNull();
  expect(select).not.toHaveBeenCalled();
});
