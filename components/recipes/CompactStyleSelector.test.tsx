/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SAVED_STYLE_MIX_SCHEMA_VERSION,
  createDefaultSavedStyleMixFieldControls,
  type SavedStyleMix,
} from '../../packages/shared/src/savedStyleMixes';
import { CompactStyleSelector } from './CompactStyleSelector';
import type { SelectedStyleSlot } from './styleLayerComposer';
import type { StyleRuntimePreset } from './styles/runtimeTypes';

const {
  listSavedStyleMixesMock,
  createSavedStyleMixMock,
  updateSavedStyleMixMock,
  deleteSavedStyleMixMock,
} = vi.hoisted(() => ({
  listSavedStyleMixesMock: vi.fn(async () => ({ mixes: [] as SavedStyleMix[] })),
  createSavedStyleMixMock: vi.fn(),
  updateSavedStyleMixMock: vi.fn(),
  deleteSavedStyleMixMock: vi.fn(),
}));

vi.mock('../../services/studio-api/savedStyleMixes', () => ({
  listSavedStyleMixes: listSavedStyleMixesMock,
  createSavedStyleMix: createSavedStyleMixMock,
  updateSavedStyleMix: updateSavedStyleMixMock,
  deleteSavedStyleMix: deleteSavedStyleMixMock,
}));

beforeEach(() => {
  listSavedStyleMixesMock.mockReset().mockResolvedValue({ mixes: [] });
  createSavedStyleMixMock.mockReset();
  updateSavedStyleMixMock.mockReset();
  deleteSavedStyleMixMock.mockReset();
});

afterEach(cleanup);

function makePreset(id: string, name: string): StyleRuntimePreset {
  return {
    id,
    name,
    category: 'Film Stocks',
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
  };
}

function slot(id: string, name: string, strength = 0.75): SelectedStyleSlot {
  return {
    preset: makePreset(id, name),
    packId: 'SPXA',
    packName: 'Photography',
    strength,
    enabled: true,
  };
}

function renderSelector(selected: SelectedStyleSlot[] = [], catalogOpen = false) {
  const onBrowseCatalog = vi.fn();
  const onCloseCatalog = vi.fn();
  const onRemove = vi.fn();
  const onSetStrength = vi.fn();
  const onToggleEnabled = vi.fn();
  const onMove = vi.fn();
  const loadPreview = vi.fn(async () => 'data:image/png;base64,iVBORw0KGgo=');
  const view = render(
    <CompactStyleSelector
      selectedStyles={selected}
      maxSlots={5}
      catalogOpen={catalogOpen}
      loadPreview={loadPreview}
      onRemove={onRemove}
      onSetStrength={onSetStrength}
      onToggleEnabled={onToggleEnabled}
      onMove={onMove}
      onBrowseCatalog={onBrowseCatalog}
      onCloseCatalog={onCloseCatalog}
    />,
  );
  return {
    ...view,
    onBrowseCatalog,
    onCloseCatalog,
    onRemove,
    onSetStrength,
    onToggleEnabled,
    onMove,
    loadPreview,
  };
}

describe('CompactStyleSelector', () => {
  it('opens and closes the unified style catalog from Add a style without rendering a separate menu', () => {
    const {
      onBrowseCatalog,
      onCloseCatalog,
      rerender,
      onRemove,
      onSetStrength,
      onToggleEnabled,
      onMove,
    } = renderSelector([], false);

    expect(screen.getByRole('heading', { name: 'Style mix' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open style catalog' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Explore styles' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Add a style' }));
    expect(onBrowseCatalog).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.cs-popover')).toBeNull();

    rerender(
      <CompactStyleSelector
        selectedStyles={[]}
        maxSlots={5}
        catalogOpen
        onRemove={onRemove}
        onSetStrength={onSetStrength}
        onToggleEnabled={onToggleEnabled}
        onMove={onMove}
        onBrowseCatalog={onBrowseCatalog}
        onCloseCatalog={onCloseCatalog}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hide style catalog' }));
    expect(onCloseCatalog).toHaveBeenCalledTimes(1);
  });

  it('shows selected rows with intensity, pause, preview, and remove', async () => {
    const { onRemove, onToggleEnabled, onSetStrength } = renderSelector([
      slot('SPXA-001', 'Silver Grain', 0.4),
    ]);

    expect(screen.getByLabelText('1 of 5 style slots').textContent).toContain('1 / 5');
    fireEvent.click(screen.getByRole('button', { name: 'Pause Silver Grain' }));
    expect(onToggleEnabled).toHaveBeenCalledWith('SPXA-001');
    fireEvent.click(screen.getByRole('button', { name: 'Intensity for Silver Grain: 40%' }));
    expect(screen.getByRole('dialog', { name: 'Style intensity' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Intensity for Silver Grain'), {
      target: { value: '80' },
    });
    expect(onSetStrength).toHaveBeenCalledWith('SPXA-001', 0.8);

    fireEvent.click(screen.getByRole('button', { name: 'Preview Silver Grain' }));
    await waitFor(() =>
      expect(screen.getByRole('dialog', { name: 'Preview Silver Grain' })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByRole('dialog', { name: 'Preview Silver Grain' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Silver Grain' }));
    expect(onRemove).toHaveBeenCalledWith('SPXA-001');
  });

  it('saves, applies (warning on missing styles), renames, and deletes saved mixes with confirmation', async () => {
    const installedSlot = slot('fixture.style-1', 'Ink Study', 0.6);
    const savedMix: SavedStyleMix = {
      schemaVersion: SAVED_STYLE_MIX_SCHEMA_VERSION,
      id: 'style-mix-1',
      name: 'Editorial Ink',
      slots: [
        {
          presetId: 'fixture.style-1',
          presetName: 'Ink Study',
          packId: 'example.pack-a',
          packName: 'Example Pack A',
          strength: 0.6,
          enabled: true,
          fieldControls: createDefaultSavedStyleMixFieldControls(),
          avoidRulesMode: 'strict',
        },
        {
          presetId: 'fixture.style-missing',
          presetName: 'Retired Grain',
          packId: 'example.pack-gone',
          packName: 'Uninstalled Pack',
          strength: 0.4,
          enabled: true,
          fieldControls: createDefaultSavedStyleMixFieldControls(),
          avoidRulesMode: 'merge',
        },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    createSavedStyleMixMock.mockResolvedValue(savedMix);
    updateSavedStyleMixMock.mockResolvedValue({
      ...savedMix,
      name: 'Soft Editorial Ink',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    deleteSavedStyleMixMock.mockResolvedValue({
      ...savedMix,
      name: 'Soft Editorial Ink',
    });

    const onApplyMix = vi.fn();
    const resolveSavedMix = vi.fn(async () => ({
      appliedSlots: [installedSlot],
      missingStyles: [
        {
          presetId: 'fixture.style-missing',
          presetName: 'Retired Grain',
          packId: 'example.pack-gone',
          packName: 'Uninstalled Pack',
        },
      ],
    }));

    render(
      <CompactStyleSelector
        selectedStyles={[installedSlot]}
        maxSlots={5}
        onRemove={vi.fn()}
        onSetStrength={vi.fn()}
        onToggleEnabled={vi.fn()}
        onMove={vi.fn()}
        onBrowseCatalog={vi.fn()}
        onApplyMix={onApplyMix}
        resolveSavedMix={resolveSavedMix}
      />,
    );

    // Save current mix
    fireEvent.click(screen.getByRole('button', { name: 'Save mix' }));
    const nameInput = await screen.findByLabelText('Mix name');
    fireEvent.change(nameInput, { target: { value: 'Editorial Ink' } });
    fireEvent.submit(nameInput.closest('form')!);

    await waitFor(() => expect(createSavedStyleMixMock).toHaveBeenCalledTimes(1));
    const applyButton = await screen.findByRole('button', {
      name: 'Apply saved mix Editorial Ink',
    });

    // Apply mix -> applies remaining installed style and warns about missing style
    fireEvent.click(applyButton);
    await waitFor(() => expect(onApplyMix).toHaveBeenCalledWith([installedSlot]));
    const warning = await screen.findByRole('alert');
    expect(warning.textContent).toContain('Retired Grain');

    // Rename mix
    fireEvent.click(screen.getByRole('button', { name: 'Rename saved mix Editorial Ink' }));
    const renameInput = await screen.findByLabelText('Mix name');
    fireEvent.change(renameInput, { target: { value: 'Soft Editorial Ink' } });
    fireEvent.submit(renameInput.closest('form')!);
    await waitFor(() =>
      expect(updateSavedStyleMixMock).toHaveBeenCalledWith('style-mix-1', {
        name: 'Soft Editorial Ink',
      }),
    );
    await screen.findByRole('button', { name: 'Apply saved mix Soft Editorial Ink' });

    // Delete mix asks for confirmation before deleting
    fireEvent.click(screen.getByRole('button', { name: 'Delete saved mix Soft Editorial Ink' }));
    expect(deleteSavedStyleMixMock).not.toHaveBeenCalled();
    const deleteConfirm = await screen.findByRole('button', { name: 'Delete' });
    fireEvent.click(deleteConfirm);
    await waitFor(() => expect(deleteSavedStyleMixMock).toHaveBeenCalledWith('style-mix-1'));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Apply saved mix Soft Editorial Ink' }),
      ).toBeNull(),
    );
  });

  it('releases Escape when the style whose intensity popover is open is removed', () => {
    const selected = [slot('SPXA-001', 'Silver Grain', 0.4)];
    const { rerender, onRemove, onSetStrength, onToggleEnabled, onMove } = renderSelector(selected);
    fireEvent.click(screen.getByRole('button', { name: 'Intensity for Silver Grain: 40%' }));
    expect(screen.getByRole('dialog', { name: 'Style intensity' })).toBeTruthy();

    rerender(
      <CompactStyleSelector
        selectedStyles={[]}
        maxSlots={5}
        onRemove={onRemove}
        onSetStrength={onSetStrength}
        onToggleEnabled={onToggleEnabled}
        onMove={onMove}
        onBrowseCatalog={vi.fn()}
      />,
    );
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
  });
});
