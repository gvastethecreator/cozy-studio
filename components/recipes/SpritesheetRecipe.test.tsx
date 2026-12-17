/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_GENERATION_CONFIG } from '../../constants';
import { SpritesheetRecipe } from './SpritesheetRecipe';

afterEach(cleanup);

describe('SpritesheetRecipe', () => {
  it('keeps the cell textarea outside its button and returns keyboard focus on close', async () => {
    render(<SpritesheetRecipe config={DEFAULT_GENERATION_CONFIG} updateConfig={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Edit cell 1 prompt' }));

    const textarea = screen.getByRole('textbox', { name: 'Cell 1 prompt' });
    expect(textarea.closest('button')).toBeNull();
    expect(document.activeElement).toBe(textarea);

    fireEvent.keyDown(textarea, { key: 'Escape' });

    expect(screen.queryByRole('textbox', { name: 'Cell 1 prompt' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit cell 1 prompt' }));
  });

  it('updates background controls when output transparency changes', async () => {
    const renderRecipe = (outputBackground: 'workflow' | 'transparent') => (
      <SpritesheetRecipe
        config={{ ...DEFAULT_GENERATION_CONFIG, outputBackground }}
        updateConfig={() => {}}
      />
    );
    const { rerender } = render(renderRecipe('workflow'));
    const background = await screen.findByRole('radiogroup', { name: 'Background' });

    expect(background.closest('fieldset')?.disabled).toBe(false);
    rerender(renderRecipe('transparent'));
    expect(background.closest('fieldset')?.disabled).toBe(true);
    rerender(renderRecipe('workflow'));
    expect(background.closest('fieldset')?.disabled).toBe(false);
    // A reference sets identity, not the backdrop.
    rerender(
      <SpritesheetRecipe
        config={{
          ...DEFAULT_GENERATION_CONFIG,
          outputBackground: 'workflow',
          attachments: [{ id: 'ref', name: 'Ref', dataUrl: 'data:image/png;base64,', strength: 1 }],
        }}
        updateConfig={() => {}}
      />,
    );
    expect(background.closest('fieldset')?.disabled).toBe(false);
  });
});
