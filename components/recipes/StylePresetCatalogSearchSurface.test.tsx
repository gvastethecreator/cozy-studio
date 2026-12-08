/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadStylePresetCatalogSearchIndex } from './stylePresetCatalogSearchData';
import { createStylePresetCatalogSearchIndexFromRuntimePacks } from './stylePresetManifests';
import type { StyleRuntimePack } from './styles/runtimeTypes';
import { StylePresetCatalogSearchSurface } from './StylePresetCatalogSearchSurface';

vi.mock('./stylePresetCatalogSearchData', () => ({
  STYLE_PRESET_CATALOG_SEARCH_PACK_SUMMARIES: [
    { id: 'fixture_pack', name: 'First pack', presetCount: 100 },
    { id: 'fixture_pack', name: 'Second pack', presetCount: 1 },
  ],
  loadStylePresetCatalogSearchIndex: vi.fn(),
}));
vi.mock('../../lib/styleThumbnailCatalog', () => ({
  getStyleThumbnail: () => null,
  getStyleCategoryImage: () => null,
  STYLE_CATEGORY_PREVIEWS: {},
}));

const pack = (id: string): StyleRuntimePack => ({
  id,
  name: id,
  description: '',
  presets: [
    {
      id: `${id}-preset`,
      name: 'Boudoir',
      category: 'Portrait',
      negativePrompt: '',
      style: {
        aesthetic: '',
        subject_treatment: '',
        color_and_tone: '',
        lighting_and_shadow: '',
        texture_and_material: '',
        camera_and_composition: '',
        atmosphere_and_mood: '',
        rendering_and_quality: '',
      },
    },
  ],
});
const mount = () =>
  render(
    <StylePresetCatalogSearchSurface
      onClose={vi.fn()}
      onSelectPreset={vi.fn()}
      onApplyPreset={vi.fn()}
    />,
  );
const ready = () => waitFor(() => expect(screen.queryByText('Loading catalog…')).toBeNull());

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.mocked(loadStylePresetCatalogSearchIndex)
    .mockReset()
    .mockImplementation(async (ids) =>
      createStylePresetCatalogSearchIndexFromRuntimePacks(ids.map(pack)),
    );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Style catalog loading', () => {
  it('renders one page at a time and searches beyond the visible presets', async () => {
    const source = pack('fixture_pack');
    source.presets = Array.from({ length: 30 }, (_, index) => {
      const suffix = String(index + 1).padStart(2, '0');
      return {
        ...source.presets[0],
        id: `style-${suffix}`,
        name: `Preset ${suffix}${index === 29 ? ' Lighthouse' : ''}`,
      };
    });
    vi.mocked(loadStylePresetCatalogSearchIndex).mockResolvedValueOnce(
      createStylePresetCatalogSearchIndexFromRuntimePacks([source]),
    );
    mount();
    await ready();
    expect(screen.getAllByRole('heading', { level: 4 })).toHaveLength(24);
    expect(screen.queryByRole('heading', { name: 'Preset 30 Lighthouse' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Preset 30 Lighthouse' })).toBeTruthy();

    fireEvent.change(screen.getByRole('textbox', { name: 'Search presets' }), {
      target: { value: 'Lighthouse' },
    });
    expect(screen.getByRole('heading', { name: 'Preset 30 Lighthouse' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  it('keeps the loaded index while typing within the same pack scope', async () => {
    mount();
    await ready();
    const input = screen.getByRole('textbox', { name: 'Search presets' });
    expect(loadStylePresetCatalogSearchIndex).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { value: 'b' } });
    await ready();
    expect(loadStylePresetCatalogSearchIndex).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('Boudoir')).toHaveLength(2);
    for (const query of ['bo', 'bou', 'boud', 'boudo', 'boudoi', 'boudoir']) {
      fireEvent.change(input, { target: { value: query } });
      expect(screen.queryByText('Loading catalog…')).toBeNull();
      expect(screen.getAllByText('Boudoir')).toHaveLength(2);
    }
    expect(loadStylePresetCatalogSearchIndex).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Clear catalog search' }));
    await ready();
    expect(loadStylePresetCatalogSearchIndex).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('Boudoir')).toHaveLength(2);
  });

  it('retries a failed load through the search index loader', async () => {
    vi.mocked(loadStylePresetCatalogSearchIndex).mockRejectedValueOnce(
      new Error('Temporary failure'),
    );
    mount();
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toBe('Could not load the style catalog.');
    expect(screen.queryByText('Loading catalog…')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await ready();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByText('Boudoir')).toHaveLength(2);
    expect(loadStylePresetCatalogSearchIndex).toHaveBeenCalledTimes(2);
  });

  it('ignores a late rejection from the previous pack scope', async () => {
    let rejectInitial!: (error: Error) => void;
    vi.mocked(loadStylePresetCatalogSearchIndex).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectInitial = reject;
        }),
    );
    mount();
    const packFilter = screen.getByRole('combobox', { name: 'Filter style catalog by pack' });
    const ancestorEscape = vi.fn();
    packFilter.closest('[data-style-catalog-root]')?.addEventListener('keydown', ancestorEscape);
    packFilter.focus();
    fireEvent.focus(packFilter);
    fireEvent.keyDown(packFilter, { key: 'Escape' });
    expect(ancestorEscape).not.toHaveBeenCalled();
    expect(packFilter.getAttribute('aria-expanded')).toBe('false');
    fireEvent.focus(packFilter);
    fireEvent.change(packFilter, { target: { value: 'second' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await waitFor(() => expect(packFilter.getAttribute('aria-activedescendant')).toBeTruthy());
    fireEvent.keyDown(packFilter, { key: 'Enter' });
    await ready();
    await act(async () => rejectInitial(new Error('Old request failed')));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByText('Boudoir')).toHaveLength(1);
  });
});
