import React from 'react';
import { ErrorBoundary } from './ErrorBoundary';

import { StylesRecipe } from './recipes/StylesRecipe';

import type { ImageGenerationConfig, GeneratedImageWithConfig, Attachment, RecipeId } from '../types';

interface RecipeRouterProps {
    activeRecipe: RecipeId | null;
    generationConfig: ImageGenerationConfig;
    updateGenerationConfig: <K extends keyof ImageGenerationConfig>(key: K, value: ImageGenerationConfig[K]) => void;
    updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
    handlePastedFiles: (files: File[]) => void;
    handleGenerate: (promptOverride?: string, configOverrides?: Partial<ImageGenerationConfig>, options?: { force?: boolean; preventModal?: boolean }) => void;
    isGenerating: boolean;
    imagesWithConfig: GeneratedImageWithConfig[];
    openModal: (image: GeneratedImageWithConfig) => void;
    handleAddToContext: (image: GeneratedImageWithConfig) => void;
}

