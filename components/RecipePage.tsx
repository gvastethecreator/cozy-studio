import React from 'react';
import type {
  Attachment,
  GeneratedImageWithConfig,
  ImageGenerationConfig,
  RecipeId,
} from '../types';
import type { RecipeAliasId } from '../lib/recipeAliases';
import type { ProviderReadiness } from '../lib/providerReadiness';
import type { EditableStudioSettings, GenerationProviderId } from '../packages/shared/src';
import { RecipeRouter } from './RecipeRouter';

export interface RecipePageProps {
  activeRecipe: RecipeId;
  standaloneCatalog?: boolean;
  onReturnToCreate?: () => void;
  onApplyWorkflowStyle?: (style: string) => boolean;
  consumePendingWorkflowStyle?: () => string | null;
  activeRecipeAliasId?: RecipeAliasId | null;
  workspaceId?: string;
  generationConfig: ImageGenerationConfig;
  updateGenerationConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  setGenerationConfig: React.Dispatch<React.SetStateAction<ImageGenerationConfig>>;
  updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
  handlePastedFiles: (files: File[], replaceId?: string) => void;
  handleGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: {
      preventModal?: boolean;
      useCurrentAttachments?: boolean;
      onJobCreated?: (job: import('../packages/shared/src/types').Job) => void;
    },
  ) => void;
  isGenerating: boolean;
  imagesWithConfig: GeneratedImageWithConfig[];
  openModal: (image: GeneratedImageWithConfig) => void;
  activeProviderId?: GenerationProviderId;
  activeProviderReadiness?: ProviderReadiness;
  intentionalStylesV1?: boolean;
  defaultStyleIntensity?: number;
  defaultStyleReferenceMode?: EditableStudioSettings['defaultStyleReferenceMode'];
}

export type RecipePageRuntimeProps = Omit<
  RecipePageProps,
  | 'activeRecipe'
  | 'activeRecipeAliasId'
  | 'generationConfig'
  | 'updateGenerationConfig'
  | 'setGenerationConfig'
  | 'updateAttachment'
  | 'handlePastedFiles'
>;

export const RecipePage: React.FC<RecipePageProps> = (props) => {
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <RecipeRouter {...props} />
    </div>
  );
};
