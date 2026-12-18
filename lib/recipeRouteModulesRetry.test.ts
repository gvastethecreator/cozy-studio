/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';

const control = vi.hoisted(() => ({ failRemaster: true }));
vi.mock('../components/recipes/RemasterRecipe', () => {
  if (control.failRemaster) throw new Error('chunk missing after a deploy');
  return { RemasterRecipe: () => null };
});

it('retries a failed workflow code load instead of holding the rejection forever', async () => {
  const { preloadRecipeComponent, isRecipeComponentLoaded } = await import('./recipeRouteModules');
  await expect(preloadRecipeComponent('remaster')).rejects.toThrow();
  expect(isRecipeComponentLoaded('remaster')).toBe(false);
  control.failRemaster = false;
  await expect(preloadRecipeComponent('remaster')).resolves.toBeDefined();
  expect(isRecipeComponentLoaded('remaster')).toBe(true);
});
