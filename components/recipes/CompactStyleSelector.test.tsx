/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CompactStyleSelector } from './CompactStyleSelector';
import type { SelectedStyleSlot } from './styleLayerComposer';
import type { StyleRuntimePreset } from './styles/runtimeTypes';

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
    fireEvent.click(screen.getByRole('button', { name: 'Intensity for Silver Grain: 40 percent' }));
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
});
