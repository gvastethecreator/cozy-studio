import { prefersReducedMotion } from '../lib/motionPreference';
import { canUseRecipe } from '../lib/recipeIdentity';
import { storedWorkflowTitle } from '../lib/libraryCardTitle';
import { addToastToStore } from '../contexts/toastStore';
import { t } from '../lib/i18n';
import { isBareWorkflowRecipeId } from '../packages/shared/src/extensionApi/manifest';
import {
  enabledExtensionWorkflow,
  getExtensionRecipe,
  isRegisteredRecipeId,
  isStoredRecipeId,
  matchExtensionRecipeId,
} from '../lib/recipeIds';
import {
  currentCodeExtensions,
  parseExtensionHash,
  useCodeExtensions,
  type ExtensionViewId,
} from '../lib/codeExtensionState';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import type { RecipeId } from '../types';
import { isRecipeComponentLoaded, preloadRecipeComponent } from '../lib/recipeRouteModules';
import { isGlobalTransitioning, startViewTransition } from '../utils/transitionUtils';
import {
  resolveWorkflowAlias,
  resolveRecipeAliasHashSegment,
  resolveRecipeRouteHashSegment,
  type RecipeAliasId,
} from '../lib/recipeAliases';

/** A code extension's rail view (ADR 0016), `#ext/<id>`. */
export type StudioModuleView = 'styles' | 'jobs' | 'comfy' | ExtensionViewId;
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

function recipeTarget(segment: string) {
  let path: string;
  try {
    path = decodeURIComponent(segment).trim().toLowerCase();
  } catch {
    return null;
  }
  const alias = resolveRecipeAliasHashSegment(segment);
  if (alias) return { id: alias.targetRecipeId, aliasId: alias.id };
  const base = path.split('/')[0];
  let id = matchExtensionRecipeId(path);
  if (!id) {
    // Without its manifest a saved view can still name its parent in the label cache.
    if (base === 'camera-angles') id = 'camera';
    else if (isRegisteredRecipeId(base)) id = base;
    else {
      const slash = path.lastIndexOf('/');
      const parent =
        slash > 0 && isBareWorkflowRecipeId(path.slice(slash + 1)) ? path.slice(0, slash) : null;
      id = isStoredRecipeId(path) ? path : parent;
    }
  }
  return isStoredRecipeId(id) && id !== 'default' ? { id, aliasId: null } : null;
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

  if (hash === 'styles' || hash === 'jobs' || hash === 'comfy') {
    return { ...DEFAULT_ROUTE, view: hash };
  }

  // The view itself says when the extension is off or missing.
  const extension = parseExtensionHash(hash);
  if (extension) {
    return { ...DEFAULT_ROUTE, view: extension.view };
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
    const target = recipeTarget(hash.slice('recipe-'.length));
    // Refreshing the extension list must not navigate away from a paused draft.
    if (
      target &&
      previous.view === 'recipe' &&
      previous.activeRecipeId === target.id &&
      previous.activeRecipeAliasId === target.aliasId &&
      getExtensionRecipe(target.id)?.enabled === false
    )
      return previous;
    if (!target || !canUseRecipe(target.id)) return { ...DEFAULT_ROUTE, view: 'recipes' };

    return {
      view: 'recipe',
      activeRecipeId: target.id,
      activeRecipeAliasId: target.aliasId,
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
  const warnedHash = useRef('');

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
    if (nextRoute.view === 'recipes' && hash.startsWith('#recipe-')) {
      // An empty list at startup is not evidence that the workflow was removed.
      void currentCodeExtensions().then((extensions) => {
        if (window.location.hash !== hash || warnedHash.current === hash) return;
        const target = recipeTarget(hash.slice('#recipe-'.length));
        if (!target || canUseRecipe(target.id)) return;
        const owner = extensions
          .flatMap((item) => item.workflows)
          .find((workflow) => workflow.aliases?.includes(target.id));
        const workflow = storedWorkflowTitle(owner?.recipeId ?? target.id);
        if (!workflow) return;
        warnedHash.current = hash;
        addToastToStore(t('recipe.router.unavailable', { workflow }), 'warning');
      });
    } else {
      warnedHash.current = '';
    }
    // From one workflow to another, the open one stays until the next one can draw.
    if (
      nextRoute.view === 'recipe' &&
      !enabledExtensionWorkflow(nextRoute.activeRecipeId) &&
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
      const alias = resolveWorkflowAlias(aliasId);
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
    // Reuse can start a page transition before the viewer closes. The target
    // already closes the overlay. Restoring the old page would cancel the transition.
    if (pendingRouteRef.current?.overlay === 'none') return;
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
