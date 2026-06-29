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
import { LazySurfaceFallback } from './ui/LazySurfaceFallback';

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
    <ErrorBoundary fallbackMessage="A critical error occurred while rendering this recipe.">
      <React.Suspense
        fallback={
          <LazySurfaceFallback
            label="Loading recipe"
            className="grid h-full min-h-[420px] place-items-center bg-transparent text-zinc-500"
          />
        }
      >
        {activeRecipe === 'styles' && (
          <LoadedStylesRecipe
            config={generationConfig}
            updateConfig={updateGenerationConfig}
            updateAttachment={updateAttachment}
            onFileSelect={handlePastedFiles}
            onGenerate={handleGenerate}
            isGenerating={isGenerating}
            images={imagesWithConfig}
          />
        )}
        )}
            config={generationConfig}
            updateConfig={updateGenerationConfig}
            updateAttachment={updateAttachment}
            onFileSelect={handlePastedFiles}
            onGenerate={(prompt) => handleGenerate(prompt, undefined, { preventModal: true })}
            isGenerating={isGenerating}
            images={imagesWithConfig}
            onSelectImage={openModal}
          />
        )}
        )}
        )}
        )}
            config={generationConfig}
            updateConfig={updateGenerationConfig}
            updateAttachment={updateAttachment}
            onFileSelect={handlePastedFiles}
            onGenerate={handleGenerate}
            isGenerating={isGenerating}
          />
        )}
        )}
      </React.Suspense>
    </ErrorBoundary>
  );
};
