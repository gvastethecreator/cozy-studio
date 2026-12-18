/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import React, { useCallback, useEffect, useState } from 'react';
import { DEFAULT_GENERATION_CONFIG } from '../../constants';
import type { ImageGenerationConfig } from '../../types';
import { CinematicRecipe } from './CinematicRecipe';

afterEach(cleanup);

function Harness({ load }: { load?: Partial<ImageGenerationConfig> }) {
  const [config, setConfig] = useState<ImageGenerationConfig>(DEFAULT_GENERATION_CONFIG);
  // A recipe load lands as an external config write while the editor stays mounted.
  useEffect(() => {
    if (load) setConfig((current) => ({ ...current, ...load }));
  }, [load]);
  // Stable like the production setter: an inline one re-fires the registration effect forever.
  const updateConfig = useCallback(
    <K extends keyof ImageGenerationConfig>(key: K, value: ImageGenerationConfig[K]) =>
      setConfig((current) => ({ ...current, [key]: value })),
    [],
  );
  return (
    <CinematicRecipe
      config={config}
      updateConfig={updateConfig}
      updateAttachment={() => {}}
      onFileSelect={() => {}}
      onGenerate={() => {}}
      isGenerating={false}
    />
  );
}

it('edits the selected scene in Workflow and keeps selection valid after reducing the grid', () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Select scene 9' }));
  expect(
    screen.getByRole('combobox', { name: 'Scene 9 shot' }).closest('.recipe-parameters'),
  ).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '3 scenes' }));
  expect(screen.getByRole('button', { name: 'Select scene 3' }).getAttribute('aria-pressed')).toBe(
    'true',
  );
  expect(screen.getByRole('combobox', { name: 'Scene 3 shot' })).toBeTruthy();
  expect(screen.queryByRole('combobox', { name: 'Scene 9 shot' })).toBeNull();
});

it('follows recipe params loaded onto the mounted editor instead of overwriting them', async () => {
  const view = render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: '3 scenes' }));
  expect(screen.queryByRole('button', { name: 'Select scene 9' })).toBeNull();
  view.rerender(
    <Harness load={{ recipeId: 'cinematic', recipeParams: { frames: 9, movement: 'Static' } }} />,
  );
  // The loaded nine-scene layout wins over the three scenes picked before the load.
  expect(await screen.findByRole('button', { name: 'Select scene 9' })).toBeTruthy();
});
