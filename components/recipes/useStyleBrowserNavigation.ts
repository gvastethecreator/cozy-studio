import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import type { StyleBrowserSortOrder, StyleBrowserViewMode } from './styleBrowserRenderPlan';
import {
  getStyleTabHash as getStyleTabHashForRoute,
  readStyleTabIdFromHash as readStyleTabIdFromRouteHash,
  normalizeStyleTabId as normalizeStyleTabRouteId,
  STYLE_PACKS_TAB_ID,
  type StyleTabId,
  type StyleTabRouteOptions,
} from './styleTabRouting';

/** Owns URL navigation, browse filters and favorites; runtime pack loading stays demand-driven. */
export function useStyleBrowserNavigation({
  routeOptions,
  scopeKey = 'default',
  defaultPackId,
  allCategoriesTabId,
  allCardsTabId,
  syncRoute = true,
}: {
  routeOptions: StyleTabRouteOptions;
  scopeKey?: string;
  defaultPackId: string;
  allCategoriesTabId: string;
  allCardsTabId: string;
  syncRoute?: boolean;
}) {
  const [lastTab, setLastTab] = useLocalStorage<StyleTabId>(
    `style-browser-tab:${scopeKey}`,
    STYLE_PACKS_TAB_ID,
  );
  // Stored tabs can outlive an installed pack. Restore through the same route normalization as
  // navigation; otherwise a removed pack id opens as a blank catalog instead of the pack landing.
  const initialStyleTab = normalizeStyleTabRouteId(lastTab, routeOptions);
  const [currentPackId, setCurrentPackId] = useState(
    initialStyleTab === STYLE_PACKS_TAB_ID ? defaultPackId : initialStyleTab,
  );
  const [isPackLandingOpen, setIsPackLandingOpen] = useState(
    initialStyleTab === STYLE_PACKS_TAB_ID,
  );
  const currentStyleTabRef = useRef<StyleTabId>(initialStyleTab);
  const [browserState, setBrowserState] = useLocalStorage(`style-browser:${scopeKey}`, {
    searchQuery: '',
    sortOrder: 'source' as StyleBrowserSortOrder,
    viewMode: 'grouped' as StyleBrowserViewMode,
    showFavoritesOnly: false,
    isCatalogSearchOpen: false,
  });
  const { searchQuery, sortOrder, viewMode, showFavoritesOnly, isCatalogSearchOpen } = browserState;
  const isAllStyleCategoriesTab = currentPackId === allCategoriesTabId;
  const isAllStyleCardsTab = currentPackId === allCardsTabId;
  const isGlobalStyleBrowseTab = isAllStyleCategoriesTab || isAllStyleCardsTab;
  const isRecent = currentPackId === 'collection/recent';
  const activeStyleViewMode: StyleBrowserViewMode =
    isAllStyleCardsTab || isRecent ? 'flat' : isAllStyleCategoriesTab ? 'grouped' : viewMode;
  const [favorites, setFavorites] = useLocalStorage<string[]>('style-favorites', []);
  const writeStyleTabHash = useCallback(
    (tabId: StyleTabId, mode: 'push' | 'replace' = 'push') => {
      if (!syncRoute) return;
      const nextHash = `#${getStyleTabHashForRoute(tabId, routeOptions)}`;
      if (window.location.hash === nextHash) return;

      const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
      if (mode === 'replace') {
        window.history.replaceState(null, '', nextUrl);
        return;
      }

      window.location.hash = nextHash.slice(1);
    },
    [routeOptions, syncRoute],
  );
  const applyStyleTab = useCallback(
    (
      tabId: StyleTabId,
      options: {
        resetSearch?: boolean;
        browserStatePatch?: Partial<typeof browserState>;
      } = {},
    ) => {
      const normalizedTabId = normalizeStyleTabRouteId(tabId, routeOptions);
      const tabBrowserStatePatch =
        normalizedTabId === allCardsTabId || normalizedTabId === 'collection/recent'
          ? ({
              showFavoritesOnly: false,
              sortOrder: 'source',
              viewMode: 'flat',
            } satisfies Partial<typeof browserState>)
          : normalizedTabId === allCategoriesTabId
            ? ({
                showFavoritesOnly: false,
                sortOrder: 'source',
                viewMode: 'grouped',
              } satisfies Partial<typeof browserState>)
            : {};
      currentStyleTabRef.current = normalizedTabId;
      setLastTab(normalizedTabId);

      if (normalizedTabId === STYLE_PACKS_TAB_ID) {
        setIsPackLandingOpen(true);
      } else {
        setIsPackLandingOpen(false);
        setCurrentPackId(normalizedTabId);
      }

      if (
        options.resetSearch ||
        options.browserStatePatch ||
        Object.keys(tabBrowserStatePatch).length > 0
      ) {
        setBrowserState((prev) => ({
          ...prev,
          ...(options.resetSearch ? { searchQuery: '' } : {}),
          ...tabBrowserStatePatch,
          ...options.browserStatePatch,
        }));
      }
    },
    [routeOptions, allCategoriesTabId, allCardsTabId, setLastTab, setBrowserState],
  );

  const navigateToStyleTab = useCallback(
    (tabId: StyleTabId) => {
      const normalizedTabId = normalizeStyleTabRouteId(tabId, routeOptions);
      applyStyleTab(normalizedTabId, { resetSearch: true });
      writeStyleTabHash(normalizedTabId);
    },
    [applyStyleTab, routeOptions, writeStyleTabHash],
  );

  useEffect(() => {
    if (!syncRoute) return;
    const syncStyleTabFromHash = () => {
      const hashTabId = readStyleTabIdFromRouteHash(window.location.hash, routeOptions);
      if (!hashTabId) return;
      if (currentStyleTabRef.current === hashTabId) return;
      applyStyleTab(hashTabId, { resetSearch: false });
    };

    syncStyleTabFromHash();
    window.addEventListener('hashchange', syncStyleTabFromHash);
    return () => window.removeEventListener('hashchange', syncStyleTabFromHash);
  }, [applyStyleTab, routeOptions, syncRoute]);

  const toggleFavorite = useCallback(
    (presetId: string) => {
      setFavorites((prev) =>
        prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [...prev, presetId],
      );
    },
    [setFavorites],
  );

  const updateFilters = useCallback(
    (patch: Partial<Pick<typeof browserState, 'searchQuery' | 'sortOrder' | 'viewMode'>>) =>
      setBrowserState((current) => ({ ...current, ...patch })),
    [setBrowserState],
  );
  const setCatalogOpen = useCallback(
    (open: boolean) => setBrowserState((current) => ({ ...current, isCatalogSearchOpen: open })),
    [setBrowserState],
  );
  const toggleFavoritesOnly = useCallback(
    () =>
      setBrowserState((current) => ({ ...current, showFavoritesOnly: !current.showFavoritesOnly })),
    [setBrowserState],
  );
  return {
    currentPackId,
    isPackLandingOpen,
    searchQuery,
    sortOrder: isRecent ? ('source' as const) : sortOrder,
    viewMode,
    showFavoritesOnly,
    isCatalogSearchOpen,
    isAllStyleCategoriesTab,
    isAllStyleCardsTab,
    isGlobalStyleBrowseTab,
    activeStyleViewMode,
    favorites,
    applyStyleTab,
    navigateToStyleTab,
    writeStyleTabHash,
    toggleFavorite,
    updateFilters,
    setCatalogOpen,
    toggleFavoritesOnly,
  };
}
