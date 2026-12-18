/** @vitest-environment jsdom */
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useStyleBrowserNavigation } from './useStyleBrowserNavigation';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

it('does not restore a removed pack as the current style tab', () => {
  window.localStorage.setItem('style-browser-tab:test', JSON.stringify('removed-pack'));
  const { result } = renderHook(() =>
    useStyleBrowserNavigation({
      routeOptions: {
        favoritesPackId: 'favorites',
        runtimePackIds: ['pack-a'],
        userStylePackId: 'my_styles',
      },
      scopeKey: 'test',
      defaultPackId: 'pack-a',
      allCategoriesTabId: 'all_categories',
      allCardsTabId: 'all_cards',
      syncRoute: false,
    }),
  );
  expect(result.current.isPackLandingOpen).toBe(true);
  expect(result.current.currentPackId).toBe('pack-a');
});
