import React from 'react';
import { ErrorBoundary } from './ErrorBoundary';

import type {
  ImageGenerationConfig,
  GeneratedImageWithConfig,
  Attachment,
  RecipeId,
} from '../types';

const StylesRecipe = React.lazy(() =>
  import('./recipes/StylesRecipe').then((module) => ({ default: module.StylesRecipe })),
);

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
  );
};
