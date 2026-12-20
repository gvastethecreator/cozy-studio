/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';

const control = vi.hoisted(() => ({ failStyles: true }));
vi.mock('../components/recipes/StylesRecipe', () => ({
  get StylesRecipe() {
    if (control.failStyles) throw new Error('chunk missing after a deploy');
    return () => null;
  },
}));

it('retries a failed Styles preload instead of holding the rejection forever', async () => {
  const { preloadRecipeComponent, isRecipeComponentLoaded } = await import('./recipeRouteModules');
  await expect(preloadRecipeComponent('example.tools/ink')).resolves.toBeUndefined();
  expect(isRecipeComponentLoaded('example.tools/ink')).toBe(true);
  await expect(preloadRecipeComponent('styles')).rejects.toThrow('chunk missing after a deploy');
  expect(isRecipeComponentLoaded('styles')).toBe(false);
  control.failStyles = false;
  await expect(preloadRecipeComponent('styles')).resolves.toBeDefined();
  expect(isRecipeComponentLoaded('styles')).toBe(true);
});
