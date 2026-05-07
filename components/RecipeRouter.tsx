import React from 'react';
import { ErrorBoundary } from './ErrorBoundary';

import { StylesRecipe } from './recipes/StylesRecipe';

import type {
  ImageGenerationConfig,
  GeneratedImageWithConfig,
  Attachment,
  RecipeId,
} from '../types';

interface RecipeRouterProps {
  activeRecipe: RecipeId | null;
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
    options?: { force?: boolean; preventModal?: boolean },
  ) => void;
  isGenerating: boolean;
  imagesWithConfig: GeneratedImageWithConfig[];
  openModal: (image: GeneratedImageWithConfig) => void;
  handleAddToContext: (image: GeneratedImageWithConfig) => void;
}

export const RecipeRouter: React.FC<RecipeRouterProps> = ({
  activeRecipe,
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

  return (
    <ErrorBoundary fallbackMessage="A critical error occurred while rendering this recipe.">
      {activeRecipe === 'styles' && (
        <StylesRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          updateAttachment={updateAttachment}
          onFileSelect={handlePastedFiles}
          onGenerate={handleGenerate}
          isGenerating={isGenerating}
          images={imagesWithConfig}
          onOpenImage={openModal}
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
    </ErrorBoundary>
  );
};
