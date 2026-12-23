import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import {
  persistCreateRoute,
  readLastCreateRoute,
  resolveCreateTabAction,
} from '../lib/lastCreateRoute';
import { preloadStudioViewportRoute } from '../lib/studioViewportRouteSurfaces';
import { useLatestRef } from './useLatestRef';
import type { RecipeAliasId } from '../lib/recipeAliases';
import type { Attachment, GeneratedImageWithConfig, RecipeId } from '../types';
import { isWorkflowEnabled } from '../lib/workflowModuleState';
import { isExtensionView } from '../lib/codeExtensionState';
import type { HashRouterState, StudioModuleView, StudioSectionView } from './useHashRouter';
import { liftFromCard } from '../lib/viewerFlight';

interface UseStudioNavigationProps {
  route: HashRouterState;
  activeWorkspaceId: string;
  recipe: {
    active: RecipeId;
    setActive: Dispatch<SetStateAction<RecipeId>>;
    navigateToRecipes: (beforeCommit?: () => void) => void;
    navigateToRecipe: (
      id: string,
      aliasId?: RecipeAliasId | null,
      beforeCommit?: () => void,
    ) => void;
  };
  modal: {
    isOpen: boolean;
    open: (image: GeneratedImageWithConfig) => void;
    close: (viewer?: number) => boolean;
    openRoute: () => void;
  };
  editor: {
    image: Attachment | null;
    viewer: GeneratedImageWithConfig | null;
    isOpen: boolean;
    setIsOpen: Dispatch<SetStateAction<boolean>>;
    closeState: () => void;
  };
  shell: {
    navigateToStudio: (beforeCommit?: () => void) => void;
    navigateToModule: (view: StudioModuleView) => void;
    closeOverlay: () => void;
  };
}

export function shouldCloseModalForOverlay(
  routeOverlay: HashRouterState['overlay'],
  isModalOpen: boolean,
) {
  return routeOverlay !== 'modal' && isModalOpen;
}

/**
 * Synchronize page navigation with recipe selection and overlay visibility so
 * the app shell consumes one navigation module instead of scattered effects.
 */
// react-doctor-disable-next-line react-doctor/no-event-handler -- route-to-UI synchronization is intentionally centralized in this hook
export function useStudioNavigation({
  route,
  activeWorkspaceId,
  recipe,
  modal,
  editor,
  shell,
}: UseStudioNavigationProps) {
  const {
    active: activeRecipe,
    setActive: setActiveRecipe,
    navigateToRecipes,
    navigateToRecipe,
  } = recipe;
  const {
    isOpen: isModalOpen,
    open: openModal,
    close: closeModal,
    openRoute: openModalRoute,
  } = modal;
  const {
    image: imageToEdit,
    isOpen: isEditorOpen,
    setIsOpen: setIsEditorOpen,
    closeState: closeEditorState,
  } = editor;
  const { navigateToStudio, navigateToModule, closeOverlay } = shell;

  const previousViewIndexRef = useRef(0);
  const currentView = route.view === 'recipe' ? 'recipes' : route.view;
  const currentViewIndex = ['studio', 'recipes', 'recipe', 'styles', 'jobs', 'comfy'].indexOf(
    route.view,
  );
  let direction = 0;
  if (currentViewIndex !== previousViewIndexRef.current) {
    direction = currentViewIndex > previousViewIndexRef.current ? 1 : -1;
  }
  useLayoutEffect(() => {
    previousViewIndexRef.current = currentViewIndex;
  }, [currentViewIndex]);

  const activeRecipeRef = useLatestRef(activeRecipe);
  const imageToEditRef = useLatestRef(imageToEdit);
  const editorViewerRef = useLatestRef(editor.viewer);
  const isEditorOpenRef = useLatestRef(isEditorOpen);
  // react-doctor-disable-next-line react-doctor/no-event-handler
  const isModalOpenRef = useLatestRef(isModalOpen);

  const syncRouteState = useCallback(() => {
    if (route.view === 'recipe' && route.activeRecipeId) {
      if (activeRecipeRef.current !== route.activeRecipeId) {
        setActiveRecipe(route.activeRecipeId);
      }
    } else if (activeRecipeRef.current) {
      setActiveRecipe(null);
    }

    // react-doctor-disable-next-line react-doctor/no-event-handler
    if (route.overlay === 'editor') {
      if (!imageToEditRef.current) {
        closeOverlay();
        return;
      }
      setIsEditorOpen(true);
      return;
    }

    if (route.overlay === 'modal') {
      if (isEditorOpenRef.current) {
        const viewer = editorViewerRef.current;
        closeEditorState();
        if (viewer) {
          openModal(viewer);
          return;
        }
      }
      // A reload or the Back button can bring this address without an image to show.
      if (!isModalOpenRef.current) closeOverlay();
      return;
    }

    if (shouldCloseModalForOverlay(route.overlay, isModalOpenRef.current)) {
      closeModal();
    }

    if (isEditorOpenRef.current) {
      closeEditorState();
    }
  }, [
    route.activeRecipeId,
    route.overlay,
    route.view,
    closeEditorState,
    closeModal,
    closeOverlay,
    editorViewerRef,
    openModal,
    activeRecipeRef,
    imageToEditRef,
    isEditorOpenRef,
    isModalOpenRef,
    setActiveRecipe,
    setIsEditorOpen,
  ]);

  useLayoutEffect(() => {
    syncRouteState();
    return () => {};
  }, [syncRouteState]);

  useLayoutEffect(() => {
    persistCreateRoute(route);
  }, [route]);

  const handleViewChange = useCallback(
    (newView: StudioSectionView) => {
      persistCreateRoute(route);
      if (
        newView === 'styles' ||
        newView === 'jobs' ||
        newView === 'comfy' ||
        isExtensionView(newView)
      ) {
        if (route.view !== newView || route.overlay !== 'none') navigateToModule(newView);
        return;
      }

      const action = resolveCreateTabAction(route, newView, readLastCreateRoute());

      if (action.kind === 'noop') return;

      if (action.kind === 'studio') {
        void preloadStudioViewportRoute('studio', null).then(
          () => navigateToStudio(() => setActiveRecipe(null)),
          () => navigateToStudio(() => setActiveRecipe(null)),
        );
        return;
      }

      if (action.kind === 'recipe') {
        void preloadStudioViewportRoute('recipe', action.recipeId).then(
          () =>
            navigateToRecipe(action.recipeId, action.aliasId, () =>
              setActiveRecipe(action.recipeId),
            ),
          () =>
            navigateToRecipe(action.recipeId, action.aliasId, () =>
              setActiveRecipe(action.recipeId),
            ),
        );
        return;
      }

      void preloadStudioViewportRoute('recipes', null).then(
        () => navigateToRecipes(() => setActiveRecipe(null)),
        () => navigateToRecipes(() => setActiveRecipe(null)),
      );
    },
    [
      navigateToModule,
      navigateToRecipe,
      navigateToRecipes,
      navigateToStudio,
      route,
      setActiveRecipe,
    ],
  );

  const handleRecipeSelection = useCallback(
    (id: RecipeId, aliasId?: RecipeAliasId | null) => {
      if (!id) return;

      const commitRecipeSelection = () => {
        navigateToRecipe(id, aliasId ?? null, () => setActiveRecipe(id));
      };

      void preloadStudioViewportRoute('recipe', id).then(
        commitRecipeSelection,
        commitRecipeSelection,
      );
    },
    [navigateToRecipe, setActiveRecipe],
  );

  const handleCloseRecipe = useCallback(() => {
    const commitCloseRecipe = () => {
      navigateToRecipes(() => setActiveRecipe(null));
    };

    void preloadStudioViewportRoute('recipes', null).then(commitCloseRecipe, commitCloseRecipe);
  }, [navigateToRecipes, setActiveRecipe]);

  const pendingWorkflowStyle = useRef<{
    workspaceId: string;
    recipeId: RecipeId;
    aliasId: RecipeAliasId | null;
    instruction: string;
  } | null>(null);
  const styleRoute = useMemo(() => {
    if (route.view !== 'styles') return null;
    const action = resolveCreateTabAction(route, 'recipes', readLastCreateRoute());
    return action.kind === 'recipe' && action.recipeId !== 'styles' ? action : null;
  }, [route]);
  const styleTarget = styleRoute && isWorkflowEnabled(styleRoute.recipeId) ? styleRoute : null;

  useLayoutEffect(() => {
    if (route.view !== 'styles' && route.view !== 'recipe') pendingWorkflowStyle.current = null;
  }, [route.view]);

  const applyWorkflowStyle = useCallback(
    (instruction: string) => {
      if (!styleTarget) return false;
      pendingWorkflowStyle.current = {
        workspaceId: activeWorkspaceId,
        recipeId: styleTarget.recipeId,
        aliasId: styleTarget.aliasId,
        instruction,
      };
      handleRecipeSelection(styleTarget.recipeId, styleTarget.aliasId);
      return true;
    },
    [activeWorkspaceId, handleRecipeSelection, styleTarget],
  );

  const consumePendingWorkflowStyle = useCallback(() => {
    const selection = pendingWorkflowStyle.current;
    pendingWorkflowStyle.current = null;
    if (
      selection &&
      selection.workspaceId === activeWorkspaceId &&
      selection.recipeId === route.activeRecipeId &&
      selection.aliasId === route.activeRecipeAliasId
    ) {
      return selection.instruction;
    }
    return null;
  }, [activeWorkspaceId, route.activeRecipeId, route.activeRecipeAliasId]);

  const handleOpenModal = useCallback(
    (image: GeneratedImageWithConfig) => {
      liftFromCard(image, () => {
        openModal(image);
        openModalRoute();
      });
    },
    [openModal, openModalRoute],
  );

  const handleCloseModal = useCallback(
    (viewer?: number) => {
      if (closeModal(viewer)) closeOverlay();
    },
    [closeModal, closeOverlay],
  );

  return {
    direction,
    currentView,
    handleViewChange,
    handleRecipeSelection,
    handleCloseRecipe,
    applyWorkflowStyle: styleTarget ? applyWorkflowStyle : undefined,
    consumePendingWorkflowStyle:
      route.view === 'recipe' && route.activeRecipeId !== 'styles'
        ? consumePendingWorkflowStyle
        : undefined,
    handleOpenModal,
    handleCloseModal,
  };
}
