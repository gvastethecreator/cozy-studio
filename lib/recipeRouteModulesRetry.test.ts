/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';

const control = vi.hoisted(() => ({ failRemaster: true }));

it('retries a failed workflow code load instead of holding the rejection forever', async () => {
  const { preloadRecipeComponent, isRecipeComponentLoaded } = await import('./recipeRouteModules');
  control.failRemaster = false;
});
