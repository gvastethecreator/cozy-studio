import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import type { StyleBrowserSortOrder, StyleBrowserViewMode } from './styleBrowserRenderPlan';
import {
  ALL_STYLE_CARDS_TAB_ID,
  getStyleFamilyIdFromTabId,
  getStyleTabHash as getStyleTabHashForRoute,
  readStyleTabIdFromHash as readStyleTabIdFromRouteHash,
  normalizeStyleTabId as normalizeStyleTabRouteId,
  type StyleTabId,
  type StyleTabRouteOptions,
} from './styleTabRouting';

/** Owns URL navigation, browse filters and favorites; runtime pack loading stays demand-driven. */
export function useStyleBrowserNavigation({
  routeOptions,
  scopeKey = 'default',
  allCategoriesTabId,
  allCardsTabId,
  syncRoute = true,
}: {
  routeOptions: StyleTabRouteOptions;
  scopeKey?: string;
  allCategoriesTabId: string;
  allCardsTabId: string;
  syncRoute?: boolean;
}) {
  const [lastTab, setLastTab] = useLocalStorage<StyleTabId>(
    `style-browser-tab:${scopeKey}`,
    ALL_STYLE_CARDS_TAB_ID,
  );
  // Stored tabs can outlive an installed pack. Restore through the same route normalization as
  // navigation; otherwise a removed pack id opens as a blank catalog instead of every style.
  const initialStyleTab = normalizeStyleTabRouteId(lastTab, routeOptions);
  const [currentPackId, setCurrentPackId] = useState(initialStyleTab);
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
  const activeStyleFamilyId = getStyleFamilyIdFromTabId(currentPackId);
  // These list the catalog index and load only the packs of the visible cards.
  const isGlobalStyleBrowseTab =
    isAllStyleCategoriesTab || isAllStyleCardsTab || activeStyleFamilyId !== null;
  const isRecent = currentPackId === 'collection/recent';
  const activeStyleViewMode: StyleBrowserViewMode =
    isAllStyleCardsTab || activeStyleFamilyId !== null || isRecent
      ? 'flat'
      : isAllStyleCategoriesTab
        ? 'grouped'
        : viewMode;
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
      currentStyleTabRef.current = normalizedTabId;
      setLastTab(normalizedTabId);
      setCurrentPackId(normalizedTabId);
      // The order stays from tab to tab; "favorites only" would hide styles without a visible sign.
      setBrowserState((prev) => ({
        ...prev,
        showFavoritesOnly: false,
        ...(options.resetSearch ? { searchQuery: '' } : {}),
        ...options.browserStatePatch,
      }));
    },
    [routeOptions, setLastTab, setBrowserState],
  );

  /** The chips narrow the current search; every other way to a tab starts a new one. */
  const navigateToStyleTab = useCallback(
    (tabId: StyleTabId, { keepSearch = false }: { keepSearch?: boolean } = {}) => {
      const normalizedTabId = normalizeStyleTabRouteId(tabId, routeOptions);
      applyStyleTab(normalizedTabId, { resetSearch: !keepSearch });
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
    activeStyleFamilyId,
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
