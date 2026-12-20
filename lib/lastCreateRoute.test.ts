import { beforeEach, describe, expect, it } from 'vitest';

import {
  LAST_CREATE_ROUTE_KEY,
  persistableCreateRouteSegment,
  readLastCreateRoute,
  resolveCreateTabAction,
  writeLastCreateRoute,
} from './lastCreateRoute';
import manifest from '../apps/local-server/test-fixtures/extensions/example.fixture-workflow/extension.json';
import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';
import { setExtensionRecipes } from './recipeIds';
import type { HashRouterState } from '../hooks/useHashRouter';

const studio: HashRouterState = {
  view: 'studio',
  activeRecipeId: null,
  activeRecipeAliasId: null,
  overlay: 'none',
};

const recipes: HashRouterState = {
  view: 'recipes',
  activeRecipeId: null,
  activeRecipeAliasId: null,
  overlay: 'none',
};

const styles: HashRouterState = {
  view: 'recipe',
  activeRecipeId: 'styles',
  activeRecipeAliasId: null,
  overlay: 'none',
};

const outline: HashRouterState = {
  view: 'recipe',
  activeRecipeId: 'example.fixture-workflow/sketch',
  activeRecipeAliasId: 'fixture-outline',
  overlay: 'none',
};

describe('lastCreateRoute', () => {
  beforeEach(() => {
    const sketch = manifest.code.contributes.workflows[1]!;
    const workflow = {
      ...sketch,
      schema: null,
      aliases: ['fixture-outline'],
      views: [{ alias: 'fixture-outline', mode: 'outline', labels: sketch.labels }],
    } as CodeExtensionListWorkflow;
    setExtensionRecipes([{ state: 'enabled', workflows: [workflow] }]);
    return () => setExtensionRecipes([]);
  });
  it('stores Default and recipe identity without catalog subpaths', () => {
    expect(persistableCreateRouteSegment(studio)).toBeNull();
    expect(persistableCreateRouteSegment(recipes)).toBe('recipes');
    expect(persistableCreateRouteSegment(styles)).toBe('recipe-styles');
    expect(persistableCreateRouteSegment(outline)).toBe('recipe-fixture-outline');
  });

  it('leaves Create as a no-op while a workflow is already open', () => {
    expect(resolveCreateTabAction(styles, 'recipes', 'recipes')).toEqual({ kind: 'noop' });
    expect(resolveCreateTabAction(recipes, 'recipes', 'recipe-styles')).toEqual({ kind: 'noop' });
  });

  it('restores the last create workflow from Library and defaults to Default', () => {
    expect(resolveCreateTabAction(studio, 'studio', 'recipe-styles')).toEqual({ kind: 'studio' });
    expect(resolveCreateTabAction(studio, 'recipes', 'recipe-styles')).toEqual({
      kind: 'recipe',
      recipeId: 'styles',
      aliasId: null,
    });
    expect(resolveCreateTabAction(studio, 'recipes', 'recipe-fixture-outline')).toEqual({
      kind: 'recipe',
      recipeId: 'example.fixture-workflow/sketch',
      aliasId: 'fixture-outline',
    });
    expect(resolveCreateTabAction(studio, 'recipes', null)).toEqual({ kind: 'recipes' });
  });

  it('reads and writes the session key through the supplied storage', () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
      clear: () => memory.clear(),
      key: (index: number) => [...memory.keys()][index] ?? null,
      get length() {
        return memory.size;
      },
    } as Storage;

    writeLastCreateRoute('recipe-styles', storage);
    expect(storage.getItem(LAST_CREATE_ROUTE_KEY)).toBe('recipe-styles');
    expect(readLastCreateRoute(storage)).toBe('recipe-styles');
  });
});
