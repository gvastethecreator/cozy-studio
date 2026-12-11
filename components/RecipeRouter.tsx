import React from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import type {
  ImageGenerationConfig,
  GeneratedImageWithConfig,
  Attachment,
  RecipeId,
} from '../types';
import type { EditableStudioSettings, GenerationProviderId } from '../packages/shared/src';
import type { RecipeAliasId } from '../lib/recipeAliases';
import { LazySurfaceFallback } from './ui/LazySurfaceFallback';
import { findWorkflowModuleForRecipe } from '../packages/shared/src/workflowModules';
import { isRecipeEnabled } from '../lib/workflowModuleState';
import { PROVIDER_NOT_READY, type ProviderReadiness } from '../lib/providerReadiness';
import {
  AnimationSequenceRecipe,
  CameraAnglesRecipe,
  CharacterLabRecipe,
  CharacterSheetRecipe,
  CinematicRecipe,
  RemasterRecipe,
  VisualPerceptionRecipe,
  ParallaxRecipe,
  RelightRecipe,
  LayersRecipe,
  NewViewRecipe,
  SpriteAtlasRecipe,
  SpritesheetRecipe,
  StylesRecipe,
  TimelineRecipe,
} from '../lib/recipeRouteModules';

interface RecipeRouterProps {
  activeRecipe: RecipeId | null;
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
  updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
  handlePastedFiles: (
    files: File[],
    replaceId?: string,
    options?: Pick<Attachment, 'strength'>,
  ) => void;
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
  handleAddToContext: (image: GeneratedImageWithConfig) => void;
  activeProviderId?: GenerationProviderId;
  activeProviderReadiness?: ProviderReadiness;
  intentionalStylesV1?: boolean;
  defaultStyleIntensity?: number;
  defaultStyleReferenceMode?: EditableStudioSettings['defaultStyleReferenceMode'];
}

function ActiveRecipePanel({
  activeRecipe,
  activeRecipeAliasId,
  workspaceId,
  generationConfig,
  updateGenerationConfig,
  updateAttachment,
  handlePastedFiles,
  handleGenerate,
  isGenerating,
  imagesWithConfig,
  openModal,
  handleAddToContext,
  activeProviderId,
}: Pick<
  RecipeRouterProps,
  | 'activeRecipe'
  | 'activeRecipeAliasId'
  | 'workspaceId'
  | 'generationConfig'
  | 'updateGenerationConfig'
  | 'updateAttachment'
  | 'handlePastedFiles'
  | 'handleGenerate'
  | 'isGenerating'
  | 'imagesWithConfig'
  | 'openModal'
  | 'handleAddToContext'
  | 'activeProviderId'
>) {
  switch (activeRecipe) {
    case 'animation-sequence':
      return (
        <AnimationSequenceRecipe
          workspaceId={workspaceId}
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          onGenerate={handleGenerate}
          isGenerating={isGenerating}
          images={imagesWithConfig}
          onSelectImage={openModal}
        />
      );
    case 'remaster':
      return (
        <RemasterRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          isGenerating={isGenerating}
        />
      );
    case 'visual-perception':
      return (
        <VisualPerceptionRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          isGenerating={isGenerating}
          activeProviderId={activeProviderId}
        />
      );
    case 'parallax':
      return (
        <ParallaxRecipe
          workspaceId={workspaceId}
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          isGenerating={isGenerating}
          activeProviderId={activeProviderId}
        />
      );
    case 'layers':
      return (
        <LayersRecipe
          workspaceId={workspaceId}
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          isGenerating={isGenerating}
          activeProviderId={activeProviderId}
        />
      );
    case 'new-view':
      return (
        <NewViewRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          onGenerate={handleGenerate}
          isGenerating={isGenerating}
          activeProviderId={activeProviderId}
        />
      );
    case 'relight':
      return (
        <RelightRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          onGenerate={handleGenerate}
          isGenerating={isGenerating}
          activeProviderId={activeProviderId}
        />
      );
    case 'camera':
      return (
        <CameraAnglesRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          isGenerating={isGenerating}
        />
      );
    case 'timeline':
      return (
        <TimelineRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          updateAttachment={updateAttachment}
          onFileSelect={handlePastedFiles}
          onGenerate={(prompt) => handleGenerate(prompt, undefined, { preventModal: true })}
          isGenerating={isGenerating}
          onSelectImage={(img) => handleAddToContext(img)}
        />
      );
    case 'spritesheet':
      return (
        <SpritesheetRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          onGenerate={handleGenerate}
          isGenerating={isGenerating}
        />
      );
    case 'sprite-atlas':
      return (
        <SpriteAtlasRecipe
          workspaceId={workspaceId}
          images={imagesWithConfig}
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          onGenerate={handleGenerate}
          activeProviderId={activeProviderId}
          isGenerating={isGenerating}
        />
      );
    case 'cinematic':
      return (
        <CinematicRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          updateAttachment={updateAttachment}
          onFileSelect={handlePastedFiles}
          onGenerate={handleGenerate}
          isGenerating={isGenerating}
        />
      );
    case 'character':
      return (
        <CharacterSheetRecipe
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          isGenerating={isGenerating}
        />
      );
    case 'character-lab':
      return (
        <CharacterLabRecipe
          recipeAliasId={activeRecipeAliasId}
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          onGenerate={handleGenerate}
          isGenerating={isGenerating}
        />
      );
    default:
      return null;
  }
}

export const RecipeRouter: React.FC<RecipeRouterProps> = ({
  activeRecipe,
  standaloneCatalog = false,
  onReturnToCreate,
  onApplyWorkflowStyle,
  consumePendingWorkflowStyle,
  activeRecipeAliasId = null,
  workspaceId,
  generationConfig,
  updateGenerationConfig,
  updateAttachment,
  handlePastedFiles,
  handleGenerate,
  isGenerating,
  imagesWithConfig,
  openModal,
  handleAddToContext,
  activeProviderId = 'codex',
  activeProviderReadiness = PROVIDER_NOT_READY,
  intentionalStylesV1 = false,
  defaultStyleIntensity,
  defaultStyleReferenceMode,
}) => {
  // A turned-off workflow module never loads its code; say how to turn it back on.
  if (!isRecipeEnabled(activeRecipe)) {
    const workflowModule = findWorkflowModuleForRecipe(activeRecipe);
    return (
      <div
        role="status"
        className="grid h-full min-h-[420px] place-items-center p-6 text-center text-[color:var(--wb-muted)]"
      >
        <div className="grid max-w-sm gap-2">
          <strong className="text-sm text-[color:var(--wb-ink)]">
            {workflowModule?.title ?? activeRecipe} is turned off
          </strong>
          <span className="text-xs">
            Turn it on in Settings → Styles &amp; workflows, then reload Studio. Its jobs and images
            stay in your library.
          </span>
        </div>
      </div>
    );
  }

  const catalogOnly = Boolean(activeRecipe && activeRecipe !== 'styles');
  const stylesKey = standaloneCatalog ? 'standalone' : catalogOnly ? 'catalog' : 'styles';

  return (
    <ErrorBoundary fallbackMessage="A critical error occurred while rendering this workflow.">
      <React.Suspense
        fallback={
          <LazySurfaceFallback
            label="Loading workflow"
            className="grid h-full min-h-[420px] place-items-center bg-transparent text-[color:var(--wb-muted)]"
          />
        }
      >
        <StylesRecipe
          key={stylesKey}
          standaloneCatalog={standaloneCatalog}
          onReturnToCreate={onReturnToCreate}
          onApplyWorkflowStyle={onApplyWorkflowStyle}
          consumePendingWorkflowStyle={consumePendingWorkflowStyle}
          catalogOnly={catalogOnly}
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          updateAttachment={updateAttachment}
          onFileSelect={handlePastedFiles}
          onGenerate={handleGenerate}
          isGenerating={isGenerating}
          images={imagesWithConfig}
          activeProviderId={activeProviderId}
          activeProviderReadiness={activeProviderReadiness}
          intentionalStylesV1={intentionalStylesV1}
          defaultStyleIntensity={defaultStyleIntensity}
          defaultStyleReferenceMode={defaultStyleReferenceMode}
          onSelectImage={openModal}
        />
        <ActiveRecipePanel
          activeRecipe={activeRecipe}
          activeRecipeAliasId={activeRecipeAliasId}
          workspaceId={workspaceId}
          generationConfig={generationConfig}
          updateGenerationConfig={updateGenerationConfig}
          updateAttachment={updateAttachment}
          handlePastedFiles={handlePastedFiles}
          handleGenerate={handleGenerate}
          isGenerating={isGenerating}
          imagesWithConfig={imagesWithConfig}
          openModal={openModal}
          handleAddToContext={handleAddToContext}
          activeProviderId={activeProviderId}
        />
      </React.Suspense>
    </ErrorBoundary>
  );
};
