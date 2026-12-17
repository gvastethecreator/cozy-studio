import { prefersReducedMotion } from '../lib/motionPreference';
import {
  isRecipeEnabled,
  isWorkflowEnabled,
  isWorkflowModuleEnabled,
} from '../lib/workflowModuleState';
import {
  isRegisteredRecipeId,
  matchExtensionRecipeId,
  type RegisteredRecipeId,
} from '../lib/recipeIds';
import {
  isExtensionView,
  useCodeExtensions,
  type ExtensionViewId,
} from '../lib/codeExtensionState';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import type { RecipeId } from '../types';
import { isRecipeComponentLoaded, preloadRecipeComponent } from '../lib/recipeRouteModules';
import { isGlobalTransitioning, startViewTransition } from '../utils/transitionUtils';
import {
  resolveRecipeAlias,
  resolveRecipeAliasHashSegment,
  resolveRecipeRouteHashSegment,
  type RecipeAliasId,
} from '../lib/recipeAliases';

/** A code extension's rail view (ADR 0016), `#ext/<id>`. */
export type StudioModuleView = 'styles' | 'prompt-wizard' | 'jobs' | 'comfy' | ExtensionViewId;
export type StudioSectionView = 'studio' | 'recipes' | StudioModuleView;
export type AppPageView = StudioSectionView | 'recipe';
export type AppOverlayView = 'none' | 'editor' | 'modal';
export type StudioRouteTransition = 'forward' | 'back' | 'neutral';

export interface HashRouterState {
  view: AppPageView;
  activeRecipeId: RecipeId;
  activeRecipeAliasId: RecipeAliasId | null;
  overlay: AppOverlayView;
}

const DEFAULT_ROUTE: HashRouterState = {
  view: 'studio',
  activeRecipeId: null,
  activeRecipeAliasId: null,
  overlay: 'none',
};

const RECIPE_ROUTE_SEGMENT_REDIRECTS: Record<string, RegisteredRecipeId> = {
  'camera-angles': 'camera',
};

function resolveRegisteredRecipeId(segment: string): RegisteredRecipeId | null {
  const baseSegment = segment.split('/')[0]?.trim().toLowerCase() ?? '';
  if (!baseSegment) return null;
  if (isRegisteredRecipeId(baseSegment)) return baseSegment;
  if (Object.prototype.hasOwnProperty.call(RECIPE_ROUTE_SEGMENT_REDIRECTS, baseSegment)) {
    return RECIPE_ROUTE_SEGMENT_REDIRECTS[baseSegment]!;
  }
  return null;
}

export function areHashRouterStatesEqual(left: HashRouterState, right: HashRouterState) {
  return (
    left.view === right.view &&
    left.activeRecipeId === right.activeRecipeId &&
    left.activeRecipeAliasId === right.activeRecipeAliasId &&
    left.overlay === right.overlay
  );
}

function getPageDepth(route: HashRouterState) {
  if (route.view === 'recipe') return 2;
  if (route.view === 'recipes') return 1;
  return 0;
}

function getPageKey(route: HashRouterState) {
  if (route.view === 'recipe' && route.activeRecipeId) {
    return `recipe-${route.activeRecipeAliasId ?? route.activeRecipeId}`;
  }

  return route.view;
}

export function resolveHashRouterTransition(
  previous: HashRouterState,
  next: HashRouterState,
): StudioRouteTransition | undefined {
  if (getPageKey(previous) === getPageKey(next)) {
    return undefined;
  }

  const previousDepth = getPageDepth(previous);
  const nextDepth = getPageDepth(next);

  if (nextDepth > previousDepth) return 'forward';
  if (nextDepth < previousDepth) return 'back';
  return 'neutral';
}

export function resolveHashRouterState(
  previous: HashRouterState,
  rawHash: string,
): HashRouterState {
  const hash = rawHash.replace(/^#/, '');

  if (!hash) {
    return DEFAULT_ROUTE;
  }

  if (hash === 'editor') {
    return { ...previous, overlay: 'editor' };
  }

  if (hash === 'modal') {
    return { ...previous, overlay: 'modal' };
  }

  if (
    hash === 'styles' ||
    hash === 'jobs' ||
    hash === 'comfy' ||
    (hash === 'prompt-wizard' && isWorkflowModuleEnabled('prompt-wizard'))
  ) {
    return { ...DEFAULT_ROUTE, view: hash };
  }

  // The view itself says when the extension is off or missing.
  if (isExtensionView(hash)) {
    return { ...DEFAULT_ROUTE, view: hash };
  }

  if (hash === 'recipes' || hash.startsWith('recipes/')) {
    return {
      view: 'recipes',
      activeRecipeId: null,
      activeRecipeAliasId: null,
      overlay: 'none',
    };
  }

  if (hash.startsWith('recipe-')) {
    const routeSegment = hash.replace('recipe-', '');
    const alias = resolveRecipeAliasHashSegment(routeSegment);
    // A workflow extension's id wins over a built-in one: an extension may own a built-in id, and
    // Create says when it is off (ADR 0019).
    const extensionRecipeId = alias ? null : matchExtensionRecipeId(routeSegment);
    const recipeId =
      alias?.targetRecipeId ?? extensionRecipeId ?? resolveRegisteredRecipeId(routeSegment);

    // An unknown or turned-off workflow opens the picker, which lists what is on.
    if (
      !recipeId ||
      (alias ? !isWorkflowEnabled(alias.id) : !extensionRecipeId && !isRecipeEnabled(recipeId))
    ) {
      return {
        view: 'recipes',
        activeRecipeId: null,
        activeRecipeAliasId: null,
        overlay: 'none',
      };
    }

    return {
      view: 'recipe',
      activeRecipeId: recipeId,
      activeRecipeAliasId: alias?.id ?? null,
      overlay: 'none',
    };
  }

  return DEFAULT_ROUTE;
}

function replaceHash(hash: string, { inPlace = !hash } = {}) {
  const target = hash ? `#${hash}` : '';
  const current = window.location.hash;
  if (current === target) {
    return;
  }

  if (inPlace) {
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.search + target,
    );
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }

  window.location.hash = hash;
}

export function useHashRouter() {
  const [route, setRoute] = useState<HashRouterState>(() =>
    resolveHashRouterState(DEFAULT_ROUTE, window.location.hash),
  );
  const routeRef = useRef(route);
  const pendingRouteRef = useRef<HashRouterState | null>(null);

  const commitRoute = useCallback((nextRoute: HashRouterState, beforeCommit?: () => void) => {
    // The hash event can arrive before the native transition commits its route.
    if (pendingRouteRef.current && areHashRouterStatesEqual(pendingRouteRef.current, nextRoute)) {
      beforeCommit?.();
      return;
    }
    window.dispatchEvent(new Event('studio-navigation'));
    const applyRoute = () => {
      const previousRoute = routeRef.current;
      if (areHashRouterStatesEqual(previousRoute, nextRoute)) {
        beforeCommit?.();
        return;
      }

      routeRef.current = nextRoute;
      // An overlay on the same page commits with the overlay's own state (the open image). A
      // deferred route would let the navigation sync see an open viewer on a route without it
      // and close the viewer.
      if (getPageKey(previousRoute) === getPageKey(nextRoute)) {
        beforeCommit?.();
        setRoute(nextRoute);
        return;
      }
      // The page and its workflow change in one frame: the layout never waits for the content.
      startTransition(() => {
        beforeCommit?.();
        setRoute(nextRoute);
      });
    };

    const isSameCreateWorkbench =
      (routeRef.current.view === 'recipes' || routeRef.current.view === 'recipe') &&
      (nextRoute.view === 'recipes' || nextRoute.view === 'recipe');
    const direction = resolveHashRouterTransition(routeRef.current, nextRoute);
    if (!direction || isSameCreateWorkbench || prefersReducedMotion() || isGlobalTransitioning) {
      pendingRouteRef.current = null;
      applyRoute();
      return;
    }

    pendingRouteRef.current = nextRoute;
    document.documentElement.dataset.transitionType = 'route';
    document.documentElement.dataset.routeDirection = direction;
    const transition = startViewTransition(() => {
      if (pendingRouteRef.current === nextRoute) applyRoute();
    });
    const clearTransition = () => {
      pendingRouteRef.current = null;
      if (document.documentElement.dataset.transitionType !== 'route') return;
      document.documentElement.removeAttribute('data-transition-type');
      document.documentElement.removeAttribute('data-route-direction');
    };
    if (transition) void transition.finished.then(clearTransition, clearTransition);
    else clearTransition();
  }, []);

  useEffect(() => {
    routeRef.current = route;
  }, [route]);

  const syncRoute = useCallback(() => {
    const hash = window.location.hash;
    const nextRoute = resolveHashRouterState(routeRef.current, hash);
    // From one workflow to another, the open one stays until the next one can draw.
    if (
      nextRoute.view === 'recipe' &&
      (routeRef.current.view === 'recipe' || routeRef.current.view === 'recipes') &&
      !isRecipeComponentLoaded(nextRoute.activeRecipeId)
    ) {
      const commit = () => {
        if (window.location.hash === hash) commitRoute(nextRoute);
      };
      void preloadRecipeComponent(nextRoute.activeRecipeId).then(commit, commit);
      return;
    }
    commitRoute(nextRoute);
  }, [commitRoute]);

  useEffect(() => {
    window.addEventListener('hashchange', syncRoute);
    return () => window.removeEventListener('hashchange', syncRoute);
  }, [syncRoute]);

  // A link to an extension's workflow resolves once the extension list has loaded.
  const codeExtensions = useCodeExtensions();
  useEffect(() => {
    if (window.location.hash.startsWith('#recipe-')) syncRoute();
  }, [codeExtensions, syncRoute]);

  const navigateToStudio = useCallback(
    (beforeCommit?: () => void) => {
      commitRoute(DEFAULT_ROUTE, beforeCommit);
      replaceHash('');
    },
    [commitRoute],
  );

  const navigateToRecipes = useCallback(
    (beforeCommit?: () => void) => {
      commitRoute(
        {
          view: 'recipes',
          activeRecipeId: null,
          activeRecipeAliasId: null,
          overlay: 'none',
        },
        beforeCommit,
      );
      replaceHash('recipes');
    },
    [commitRoute],
  );

  const navigateToModule = useCallback(
    (view: StudioModuleView) => {
      commitRoute({ ...DEFAULT_ROUTE, view });
      replaceHash(view);
    },
    [commitRoute],
  );

  const navigateToRecipe = useCallback(
    (
      recipeId: string,
      aliasIdOrBeforeCommit?: RecipeAliasId | null | (() => void),
      beforeCommitArg?: () => void,
    ) => {
      const aliasId =
        typeof aliasIdOrBeforeCommit === 'function' ? null : (aliasIdOrBeforeCommit ?? null);
      const beforeCommit =
        typeof aliasIdOrBeforeCommit === 'function' ? aliasIdOrBeforeCommit : beforeCommitArg;
      const alias = resolveRecipeAlias(aliasId);
      const activeRecipeAliasId = alias?.targetRecipeId === recipeId ? alias.id : null;

      commitRoute(
        {
          view: 'recipe',
          activeRecipeId: recipeId,
          activeRecipeAliasId,
          overlay: 'none',
        },
        beforeCommit,
      );
      replaceHash(`recipe-${resolveRecipeRouteHashSegment(recipeId, activeRecipeAliasId)}`);
    },
    [commitRoute],
  );

  const openEditor = useCallback(() => {
    commitRoute({
      ...routeRef.current,
      overlay: 'editor',
    });
    replaceHash('editor');
  }, [commitRoute]);

  const openModal = useCallback(() => {
    commitRoute({
      ...routeRef.current,
      overlay: 'modal',
    });
    replaceHash('modal');
  }, [commitRoute]);

  const closeOverlay = useCallback(() => {
    // Back must not return to a viewer or an editor that is closed.
    const currentRoute = routeRef.current;
    const nextRoute: HashRouterState = {
      ...currentRoute,
      overlay: 'none',
    };

    if (currentRoute.view === 'recipe' && currentRoute.activeRecipeId) {
      commitRoute(nextRoute);
      replaceHash(
        `recipe-${resolveRecipeRouteHashSegment(
          currentRoute.activeRecipeId,
          currentRoute.activeRecipeAliasId,
        )}`,
        { inPlace: true },
      );
      return;
    }

    if (currentRoute.view !== 'studio' && currentRoute.view !== 'recipe') {
      commitRoute(nextRoute);
      replaceHash(currentRoute.view, { inPlace: true });
      return;
    }

    commitRoute(DEFAULT_ROUTE);
    replaceHash('');
  }, [commitRoute]);

  return {
    route,
    navigateToStudio,
    navigateToRecipes,
    navigateToRecipe,
    navigateToModule,
    openEditor,
    openModal,
    closeOverlay,
  };
}
