/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GeneratedImageWithConfig } from '../../types';
import type { StyleRuntimePreset } from './styles/runtimeTypes';
import { StylePresetCard } from './StylePresetCardSurface';
import StyleDetailPreview from './StyleDetailPreview';
import { getStyleImageMetadata } from '../../services/studio-api/extensions';

vi.mock('../../contexts/GlobalContext', () => ({ useToastUi: () => ({ addToast: vi.fn() }) }));
vi.mock('../../services/studio-api/extensions', () => ({
  getStyleImageMetadata: vi.fn().mockResolvedValue({ prompt: 'Original example prompt' }),
}));

afterEach(cleanup);
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

const PRESET: StyleRuntimePreset = {
  id: 'SPXI-006',
  name: 'Polished Glass',
  category: '2. Man-Made Materials',
  style: {
    aesthetic: 'clean transparent studio material',
    subject_treatment: 'simple object silhouette',
    color_and_tone: 'cool mineral blues',
    lighting_and_shadow: 'softbox highlights',
    texture_and_material: 'polished glass caustics',
    camera_and_composition: 'centered product crop',
    atmosphere_and_mood: 'quiet inspection',
    rendering_and_quality: 'sharp commercial render',
  },
};

describe('StylePresetCard', () => {
  it('retains full-size examples for equivalent data and closes them when the style or sources change', async () => {
    const props = {
      packId: 'fixture_i',
      preset: PRESET,
      selected: false,
      selectionDisabled: false,
      onApply: vi.fn(),
      onCopy: vi.fn(),
      favorite: false,
      onToggleFavorite: vi.fn(),
      onUsePrompt: vi.fn(),
      onClone: vi.fn(),
      onClose: vi.fn(),
    };
    const visualState = {
      presetPackName: 'Materials',
      defaultImage: '/style.webp',
      resultImages: [],
      defaultImageVariants: [],
      exampleImageSrc: null,
      previewImage: undefined,
    };
    vi.mocked(getStyleImageMetadata).mockClear();
    const { rerender } = render(
      <StyleDetailPreview {...props} visualState={{ ...visualState }} copied />,
    );
    await waitFor(() => expect(getStyleImageMetadata).toHaveBeenCalledTimes(1));
    fireEvent.click(
      screen.getByRole('button', { name: 'Open Polished Glass example 1 at full size' }),
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(await screen.findByText('Original example prompt')).toBeTruthy();
    rerender(<StyleDetailPreview {...props} visualState={{ ...visualState }} copied={false} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(getStyleImageMetadata).toHaveBeenCalledTimes(1);
    rerender(
      <StyleDetailPreview
        {...props}
        visualState={{ ...visualState, defaultImage: '/updated-style.webp' }}
        copied={false}
      />,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(getStyleImageMetadata).toHaveBeenCalledTimes(2));
    fireEvent.click(
      screen.getByRole('button', { name: 'Open Polished Glass example 1 at full size' }),
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    rerender(
      <StyleDetailPreview
        {...props}
        preset={{ ...PRESET, id: 'another-style' }}
        visualState={{ ...visualState, defaultImage: '/updated-style.webp' }}
        copied={false}
      />,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    [2, 3],
    [5, 6],
  ])('shows a style with %i extra cards and one result as %i examples', async (extra, shown) => {
    render(
      <StyleDetailPreview
        packId="fixture_i"
        preset={PRESET}
        selected={false}
        selectionDisabled={false}
        copied={false}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onApply={vi.fn()}
        onCopy={vi.fn()}
        onUsePrompt={vi.fn()}
        onClone={vi.fn()}
        onClose={vi.fn()}
        visualState={{
          presetPackName: 'Materials',
          defaultImage: '/style.webp',
          defaultImageVariants: Array.from({ length: extra }, (_, index) => ({
            src: `/style-0${index + 1}.webp`,
            label: `Variant ${index + 1}`,
          })),
          resultImages: [{ id: 'result', src: '/result.webp' } as GeneratedImageWithConfig],
          previewImage: undefined,
          exampleImageSrc: null,
        }}
      />,
    );
    const examples = await screen.findAllByRole('button', { name: /at full size$/ });
    expect(examples).toHaveLength(shown);
  });

  it('opens actions in a contextual menu without changing the mix and supports hover corner favorite', async () => {
    const onApply = vi.fn();
    const onInspect = vi.fn();
    const onUsePrompt = vi.fn();
    const onCopy = vi.fn();
    const onToggleFavorite = vi.fn();
    render(
      <StylePresetCard
        preset={PRESET}
        packId="fixture_i"
        visualState={{
          presetPackName: 'Sample Pack G',
          resultImages: [],
          defaultImage: '/style.webp',
          defaultImageVariants: [{ src: '/style-grok.webp', label: 'Grok' }],
          previewImage: undefined,
          exampleImageSrc: null,
        }}
        active={false}
        selectionDisabled={false}
        copied={false}
        favorite={false}
        theme={{
          color: 'cyan',
          bg: 'bg-cyan-500',
        }}
        FadeImageComponent={(props) => <img {...props} />}
        onApply={onApply}
        onInspect={onInspect}
        onCopy={onCopy}
        onUsePrompt={onUsePrompt}
        onToggleFavorite={onToggleFavorite}
      />,
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Select style Polished Glass' })[0]);
    expect(onApply).toHaveBeenCalledExactlyOnceWith(PRESET);

    fireEvent.click(screen.getByRole('button', { name: 'Favorite Polished Glass' }));
    expect(onToggleFavorite).toHaveBeenCalledExactlyOnceWith(PRESET.id);

    const actionsTrigger = screen.getByRole('button', { name: 'Actions for Polished Glass' });
    fireEvent.click(actionsTrigger);
    fireEvent.click(await screen.findByRole('menuitem', { name: /copy prompt/i }));
    expect(onCopy).toHaveBeenCalledTimes(1);

    fireEvent.click(actionsTrigger);
    fireEvent.click(await screen.findByRole('menuitem', { name: /use as prompt/i }));
    expect(onUsePrompt).toHaveBeenCalledExactlyOnceWith(PRESET);

    fireEvent.click(actionsTrigger);
    fireEvent.click(await screen.findByRole('menuitem', { name: /details & preview/i }));
    expect(onInspect).toHaveBeenCalledExactlyOnceWith(PRESET);
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it('keeps preview available via contextual menu even when all five slots are occupied', async () => {
    const onApply = vi.fn();
    const onInspect = vi.fn();

    render(
      <StylePresetCard
        preset={PRESET}
        packId="fixture_i"
        visualState={{
          presetPackName: 'Sample Pack G',
          resultImages: [],
          defaultImage: '/style.webp',
          defaultImageVariants: [],
          previewImage: undefined,
          exampleImageSrc: null,
        }}
        active={false}
        selectionDisabled
        previewOnClick
        copied={false}
        favorite={false}
        theme={{
          color: 'cyan',
          bg: 'bg-cyan-500',
        }}
        FadeImageComponent={(props) => <img {...props} />}
        onApply={onApply}
        onInspect={onInspect}
        onCopy={() => {}}
        onToggleFavorite={() => {}}
      />,
    );

    const selectionActions = screen.getAllByRole('button', { name: 'Select style Polished Glass' });
    for (const action of selectionActions) {
      expect((action as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(action);
    }
    expect(onApply).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Preview style Polished Glass' }));
    expect(onInspect).toHaveBeenCalledExactlyOnceWith(PRESET);

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Polished Glass' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /details & preview/i }));
    expect(onInspect).toHaveBeenCalledTimes(2);
    expect(onApply).not.toHaveBeenCalled();
  });
});
