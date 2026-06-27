import React from 'react';
import { ErrorBoundary } from './ErrorBoundary';

import type { StylesRecipe as StylesRecipeComponent } from './recipes/StylesRecipe';
import type {
  ImageGenerationConfig,
  GeneratedImageWithConfig,
  Attachment,
  RecipeId,
} from '../types';
import type { RecipeAliasId } from '../lib/recipeAliases';

type StylesRecipeProps = React.ComponentProps<typeof StylesRecipeComponent>;

function createPreloadableRecipe<TProps>(
  loader: () => Promise<{ default: React.ComponentType<TProps> }>,
) {
  let loadedComponent: React.ComponentType<TProps> | null = null;
  let loadingPromise: Promise<{ default: React.ComponentType<TProps> }> | null = null;

  const load = () => {
    if (loadedComponent) return Promise.resolve({ default: loadedComponent });

    loadingPromise ??= loader().then((module) => {
      loadedComponent = module.default;
      return module;
    });

    return loadingPromise;
  };

  return {
    Component: React.lazy(load),
    getLoaded: () => loadedComponent,
    load,
  };
}

const stylesRecipe = createPreloadableRecipe<StylesRecipeProps>(() =>
  import('./recipes/StylesRecipe').then((module) => ({ default: module.StylesRecipe })),
);

const StylesRecipe = stylesRecipe.Component;


export function preloadRecipeComponent(recipeId: RecipeId | null) {
  if (!recipeId) return Promise.resolve();

  return RECIPE_PRELOADERS[recipeId]();
}

export function preloadAllRecipeComponents() {
  return Promise.all(Object.values(RECIPE_PRELOADERS).map((preload) => preload())).then(() => {});
}

interface RecipeRouterProps {
  activeRecipe: RecipeId | null;
  activeRecipeAliasId?: RecipeAliasId | null;
  generationConfig: ImageGenerationConfig;
  updateGenerationConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
  handlePastedFiles: (files: File[]) => void;
  handleGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: { force?: boolean; preventModal?: boolean; useCurrentAttachments?: boolean },
  ) => void;
  isGenerating: boolean;
  imagesWithConfig: GeneratedImageWithConfig[];
  openModal: (image: GeneratedImageWithConfig) => void;
  handleAddToContext: (image: GeneratedImageWithConfig) => void;
}

const RecipeLoadingSurface: React.FC = () => (
  <div className="flex h-full min-h-[420px] items-center justify-center text-[10px] font-black uppercase tracking-widest text-zinc-500">
    Loading recipe
  </div>
);

export const RecipeRouter: React.FC<RecipeRouterProps> = ({
  activeRecipe,
  activeRecipeAliasId = null,
  generationConfig,
  updateGenerationConfig,
  updateAttachment,
  handlePastedFiles,
  handleGenerate,
  isGenerating,
  imagesWithConfig,
  openModal,
  handleAddToContext,
}) => {
  if (!activeRecipe) return null;

  const LoadedStylesRecipe = stylesRecipe.getLoaded() ?? StylesRecipe;

  return (
  );
};
