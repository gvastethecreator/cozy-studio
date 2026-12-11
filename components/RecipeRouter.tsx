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
import { getWorkflowView, StylesRecipe } from '../lib/recipeRouteModules';
import type { WorkflowViewProps } from '../lib/recipeModules';
import { useCodeExtensions } from '../lib/codeExtensionState';
import { extensionWorkflowLabel } from '../packages/shared/src/extensionApi/manifest';
import {
  findExtensionWorkflow,
  findInstalledExtensionWorkflow,
  type ExtensionWorkflowClaim,
} from '../lib/workflowExtensions';
import { isRegisteredRecipeId } from '../lib/recipeIds';
import { useT } from '../lib/i18n';

const ExtensionWorkflowView = React.lazy(() => import('./extensions/ExtensionWorkflowView'));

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
  setGenerationConfig: React.Dispatch<React.SetStateAction<ImageGenerationConfig>>;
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
  activeProviderId?: GenerationProviderId;
  activeProviderReadiness?: ProviderReadiness;
  intentionalStylesV1?: boolean;
  defaultStyleIntensity?: number;
  defaultStyleReferenceMode?: EditableStudioSettings['defaultStyleReferenceMode'];
}

function WorkflowStatus({ title, hint }: { title: string; hint?: string }) {
  return (
    <div
      role="status"
      className="grid h-full min-h-[420px] place-items-center p-6 text-center text-[color:var(--wb-muted)]"
    >
      <div className="grid max-w-sm gap-2">
        <strong className="text-sm text-[color:var(--wb-ink)]">{title}</strong>
        {hint ? <span className="text-xs">{hint}</span> : null}
      </div>
    </div>
  );
}

function ActiveRecipePanel({
  activeRecipe,
  claim,
  ...viewProps
}: { activeRecipe: RecipeId | null; claim: ExtensionWorkflowClaim | null } & WorkflowViewProps) {
  // An enabled workflow extension that owns the recipe id replaces the built-in view (ADR 0019).
  if (claim) return <ExtensionWorkflowView key={claim.extension.id} claim={claim} {...viewProps} />;
  const View = getWorkflowView(activeRecipe);
  return View ? <View {...viewProps} /> : null;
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
  setGenerationConfig,
  updateAttachment,
  handlePastedFiles,
  handleGenerate,
  isGenerating,
  imagesWithConfig,
  openModal,
  activeProviderId = 'codex',
  activeProviderReadiness = PROVIDER_NOT_READY,
  intentionalStylesV1 = false,
  defaultStyleIntensity,
  defaultStyleReferenceMode,
}) => {
  const extensions = useCodeExtensions();
  const { t, language } = useT();
  const claim = findExtensionWorkflow(extensions, activeRecipe);
  // An extension workflow without an enabled owner has no view; say what is missing.
  if (!claim && activeRecipe && !isRegisteredRecipeId(activeRecipe)) {
    const installed = findInstalledExtensionWorkflow(extensions, activeRecipe);
    return installed ? (
      <WorkflowStatus
        title={t('extensions.view.workflowOff', {
          name: extensionWorkflowLabel(installed.workflow, language).title,
        })}
        hint={t('extensions.view.workflowOffHint', { extension: installed.extension.title })}
      />
    ) : (
      <WorkflowStatus title={t('extensions.view.workflowMissing', { name: activeRecipe })} />
    );
  }
  // A turned-off workflow module never loads its code; say how to turn it back on.
  if (!claim && !isRecipeEnabled(activeRecipe)) {
    const workflowModule = findWorkflowModuleForRecipe(activeRecipe);
    return (
      <WorkflowStatus
        title={`${workflowModule?.title ?? activeRecipe} is turned off`}
        hint="Turn it on in Settings → Extensions → Workflow modules, then reload Studio. Its jobs and images stay in your library."
      />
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
          claim={claim}
          recipeAliasId={activeRecipeAliasId}
          workspaceId={workspaceId}
          config={generationConfig}
          updateConfig={updateGenerationConfig}
          setConfig={setGenerationConfig}
          updateAttachment={updateAttachment}
          onFileSelect={handlePastedFiles}
          onGenerate={handleGenerate}
          isGenerating={isGenerating}
          images={imagesWithConfig}
          onSelectImage={openModal}
          activeProviderId={activeProviderId}
        />
      </React.Suspense>
    </ErrorBoundary>
  );
};
