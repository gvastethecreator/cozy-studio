import React, { createContext, use, ReactNode, useMemo, useState } from 'react';
import type { CodexModelCatalogResponse } from '../packages/shared/src';
import {
  ImageGenerationConfig,
  Attachment,
  GeneratedImageWithConfig,
  GenerationExecutionOutcome,
  RecipeId,
} from '../types';
import { useGenerationConfig } from '../hooks/useGenerationConfig';
import {
  useGenerationPipeline,
  type ActiveGenerationRun,
  type GenerationFailure,
  type GenerationOptions,
  type GenerationProviderSelection,
} from '../hooks/useGenerationPipeline';
import { useRuntimeLogActions, useToastUi, useWorkspaceState } from './GlobalContext';
import { useModalManager } from '../hooks/useModalManager';
import { useLatestRef } from '../hooks/useLatestRef';
import { useHashRouter } from '../hooks/useHashRouter';
import { CreditSpendConfirmation } from '../components/CreditSpendConfirmation';
import { WildcardCombinationConfirmation } from '../components/WildcardCombinationConfirmation';
import { JobCancelConfirmation } from '../components/JobCancelConfirmation';

interface GenerationContextType {
  config: {
    generationConfig: ImageGenerationConfig;
    setGenerationConfig: React.Dispatch<React.SetStateAction<ImageGenerationConfig>>;
    setRecipeDraft: (recipeId: RecipeId, config: ImageGenerationConfig) => void;
    isDraftReady: boolean;
    draftScopeKey: string;
    draftPersistenceError: string | null;
    retryDraftPersistence: () => Promise<void>;
    downloadDraftCopy: (prompt?: string) => void;
    referencePersistenceErrors: Record<string, string>;
    retryReferencePersistence: (id: string) => Promise<void>;
    updateGenerationConfig: <K extends keyof ImageGenerationConfig>(
      key: K,
      value: ImageGenerationConfig[K],
    ) => void;
    updateAttachment: (id: string, updates: Partial<Attachment>) => void;
    handleFileSelect: (e: React.ChangeEvent<HTMLInputElement>, limit: number) => void;
    handlePastedFiles: (
      files: File[],
      replaceId?: string,
      options?: { strength?: number; limit?: number },
    ) => void;
    handleRemoveAttachment: (id: string) => void;
    handleAddToContext: (img: GeneratedImageWithConfig) => void;
    handleUseAsSource: (img: GeneratedImageWithConfig) => void;
    maxAttachments: number;
    codexModelCatalog: CodexModelCatalogResponse | null;
    isLoadingCodexModelCatalog: boolean;
    codexModelCatalogError: string | null;
  };
  pipeline: {
    isGenerating: boolean;
    /** Studio made jobs for a run that is still active. */
    hasAcceptedRun: boolean;
    /** The newest run that is still active. */
    activeRun: ActiveGenerationRun | null;
    generationStartTime: number | null;
    /** Why the last run failed, until the draft changes. */
    generationFailure: GenerationFailure | null;
    panelRuns: ReturnType<typeof useGenerationPipeline>['panelRuns'];
    dismissPanelFailure: (panel: string) => void;
    executeGeneration: (
      configOverrides: Partial<ImageGenerationConfig>,
      options: GenerationOptions,
    ) => Promise<GenerationExecutionOutcome>;
    executeEdit: (
      original: Attachment,
      mask: string,
      prompt: string,
      provider: GenerationProviderSelection,
    ) => Promise<void>;
    activeGenerationConfig: ImageGenerationConfig | null;
  };
  recipe: {
    activeRecipe: RecipeId;
    setActiveRecipe: React.Dispatch<React.SetStateAction<RecipeId>>;
  };
  ui: {
    isInteractingWithToolbar: boolean;
    setIsInteractingWithToolbar: React.Dispatch<React.SetStateAction<boolean>>;
    isKeyPopoverOpen: boolean;
    setIsKeyPopoverOpen: React.Dispatch<React.SetStateAction<boolean>>;
  };
  modal: {
    modalImage: GeneratedImageWithConfig | null;
    activeCarouselId: string | null;
    setActiveCarouselId: React.Dispatch<React.SetStateAction<string | null>>;
    openCount: number;
    openModal: (img: GeneratedImageWithConfig) => void;
    closeModal: (viewer?: number) => boolean;
    isModalOpen: boolean;
    setModalImage: React.Dispatch<React.SetStateAction<GeneratedImageWithConfig | null>>;
  };
}

type GenerationDraftContextType = GenerationContextType['config'];
type GenerationShellContextType = Omit<
  GenerationDraftContextType,
  | 'generationConfig'
  | 'draftPersistenceError'
  | 'retryDraftPersistence'
  | 'downloadDraftCopy'
  | 'referencePersistenceErrors'
  | 'retryReferencePersistence'
> & {
  generationConfigRef: React.RefObject<ImageGenerationConfig>;
  draftProviderId: ImageGenerationConfig['draftProviderId'];
  aspectRatio: ImageGenerationConfig['aspectRatio'];
};
type GenerationRunContextType = GenerationContextType['pipeline'];
type GenerationChromeContextType = Pick<GenerationContextType, 'recipe' | 'ui'>;
type GenerationModalContextType = GenerationContextType['modal'];

const GenerationDraftContext = createContext<GenerationDraftContextType | undefined>(undefined);
const GenerationShellContext = createContext<GenerationShellContextType | undefined>(undefined);
const GenerationRunContext = createContext<GenerationRunContextType | undefined>(undefined);
const GenerationChromeContext = createContext<GenerationChromeContextType | undefined>(undefined);
const GenerationModalContext = createContext<GenerationModalContextType | undefined>(undefined);

interface GenerationProviderProps {
  children: ReactNode;
}

export const GenerationProvider: React.FC<GenerationProviderProps> = ({ children }) => {
  const { route } = useHashRouter();
  const { activeWorkspaceId } = useWorkspaceState();
  const { log } = useRuntimeLogActions();
  const { addToast } = useToastUi();

  const [activeRecipe, setActiveRecipe] = useState<RecipeId>(null);
  const [isInteractingWithToolbar, setIsInteractingWithToolbar] = useState(false);
  const [isKeyPopoverOpen, setIsKeyPopoverOpen] = useState(false);

  const {
    modalImage,
    activeCarouselId,
    setActiveCarouselId,
    openCount,
    openModal,
    closeModal,
    isModalOpen,
    setModalImage,
  } = useModalManager();

  const configHook = useGenerationConfig({
    log,
    notify: (message) => addToast(message, 'warning', 10_000),
    recipeAliasId: route.activeRecipeAliasId,
    scopeKey: `${activeWorkspaceId}:${activeRecipe === 'styles' ? 'studio' : (activeRecipe ?? 'studio')}`,
    workspaceId: activeWorkspaceId,
  });
  const generationConfigRef = useLatestRef(configHook.generationConfig);

  const pipelineHook = useGenerationPipeline({
    generationConfig: configHook.generationConfig,
    activeWorkspaceId,
    addToast,
    log,
    activeRecipe,
    openModal,
    setIsInteractingWithToolbar,
  });

  const draftValue = useMemo<GenerationDraftContextType>(
    () => ({
      generationConfig: configHook.generationConfig,
      setGenerationConfig: configHook.setGenerationConfig,
      setRecipeDraft: configHook.setRecipeDraft,
      isDraftReady: configHook.isDraftReady,
      draftScopeKey: configHook.draftScopeKey,
      draftPersistenceError: configHook.draftPersistenceError,
      retryDraftPersistence: configHook.retryDraftPersistence,
      downloadDraftCopy: configHook.downloadDraftCopy,
      referencePersistenceErrors: configHook.referencePersistenceErrors,
      retryReferencePersistence: configHook.retryReferencePersistence,
      updateGenerationConfig: configHook.updateGenerationConfig,
      updateAttachment: configHook.updateAttachment,
      handleFileSelect: configHook.handleFileSelect,
      handlePastedFiles: configHook.handlePastedFiles,
      handleRemoveAttachment: configHook.handleRemoveAttachment,
      handleAddToContext: configHook.handleAddToContext,
      handleUseAsSource: configHook.handleUseAsSource,
      maxAttachments: configHook.maxAttachments,
      codexModelCatalog: configHook.codexModelCatalog,
      isLoadingCodexModelCatalog: configHook.isLoadingCodexModelCatalog,
      codexModelCatalogError: configHook.codexModelCatalogError,
    }),
    [
      configHook.generationConfig,
      configHook.setGenerationConfig,
      configHook.setRecipeDraft,
      configHook.isDraftReady,
      configHook.draftScopeKey,
      configHook.draftPersistenceError,
      configHook.retryDraftPersistence,
      configHook.downloadDraftCopy,
      configHook.referencePersistenceErrors,
      configHook.retryReferencePersistence,
      configHook.updateGenerationConfig,
      configHook.updateAttachment,
      configHook.handleFileSelect,
      configHook.handlePastedFiles,
      configHook.handleRemoveAttachment,
      configHook.handleAddToContext,
      configHook.handleUseAsSource,
      configHook.maxAttachments,
      configHook.codexModelCatalog,
      configHook.isLoadingCodexModelCatalog,
      configHook.codexModelCatalogError,
    ],
  );
  const runValue = useMemo<GenerationRunContextType>(
    () => ({
      isGenerating: pipelineHook.isGenerating,
      hasAcceptedRun: pipelineHook.hasAcceptedRun,
      activeRun: pipelineHook.activeRun,
      generationStartTime: pipelineHook.generationStartTime,
      generationFailure: pipelineHook.generationFailure,
      panelRuns: pipelineHook.panelRuns,
      dismissPanelFailure: pipelineHook.dismissPanelFailure,
      executeGeneration: pipelineHook.executeGeneration,
      executeEdit: pipelineHook.executeEdit,
      activeGenerationConfig: pipelineHook.activeGenerationConfig,
    }),
    [
      pipelineHook.isGenerating,
      pipelineHook.hasAcceptedRun,
      pipelineHook.activeRun,
      pipelineHook.generationStartTime,
      pipelineHook.generationFailure,
      pipelineHook.panelRuns,
      pipelineHook.dismissPanelFailure,
      pipelineHook.executeGeneration,
      pipelineHook.executeEdit,
      pipelineHook.activeGenerationConfig,
    ],
  );
  const shellValue = useMemo<GenerationShellContextType>(
    () => ({
      generationConfigRef,
      draftProviderId: configHook.generationConfig.draftProviderId,
      aspectRatio: configHook.generationConfig.aspectRatio,
      setGenerationConfig: configHook.setGenerationConfig,
      setRecipeDraft: configHook.setRecipeDraft,
      isDraftReady: configHook.isDraftReady,
      draftScopeKey: configHook.draftScopeKey,
      updateGenerationConfig: configHook.updateGenerationConfig,
      updateAttachment: configHook.updateAttachment,
      handleFileSelect: configHook.handleFileSelect,
      handlePastedFiles: configHook.handlePastedFiles,
      handleRemoveAttachment: configHook.handleRemoveAttachment,
      handleAddToContext: configHook.handleAddToContext,
      handleUseAsSource: configHook.handleUseAsSource,
      maxAttachments: configHook.maxAttachments,
      codexModelCatalog: configHook.codexModelCatalog,
      isLoadingCodexModelCatalog: configHook.isLoadingCodexModelCatalog,
      codexModelCatalogError: configHook.codexModelCatalogError,
    }),
    [
      generationConfigRef,
      configHook.generationConfig.draftProviderId,
      configHook.generationConfig.aspectRatio,
      configHook.setGenerationConfig,
      configHook.setRecipeDraft,
      configHook.isDraftReady,
      configHook.draftScopeKey,
      configHook.updateGenerationConfig,
      configHook.updateAttachment,
      configHook.handleFileSelect,
      configHook.handlePastedFiles,
      configHook.handleRemoveAttachment,
      configHook.handleAddToContext,
      configHook.handleUseAsSource,
      configHook.maxAttachments,
      configHook.codexModelCatalog,
      configHook.isLoadingCodexModelCatalog,
      configHook.codexModelCatalogError,
    ],
  );
  const chromeValue = useMemo<GenerationChromeContextType>(
    () => ({
      recipe: { activeRecipe, setActiveRecipe },
      ui: {
        isInteractingWithToolbar,
        setIsInteractingWithToolbar,
        isKeyPopoverOpen,
        setIsKeyPopoverOpen,
      },
    }),
    [
      activeRecipe,
      setActiveRecipe,
      isInteractingWithToolbar,
      setIsInteractingWithToolbar,
      isKeyPopoverOpen,
      setIsKeyPopoverOpen,
    ],
  );
  const modalValue = useMemo<GenerationModalContextType>(
    () => ({
      modalImage,
      activeCarouselId,
      setActiveCarouselId,
      openCount,
      openModal,
      closeModal,
      isModalOpen,
      setModalImage,
    }),
    [
      modalImage,
      activeCarouselId,
      setActiveCarouselId,
      openCount,
      openModal,
      closeModal,
      isModalOpen,
      setModalImage,
    ],
  );

  return (
    <GenerationShellContext.Provider value={shellValue}>
      <GenerationDraftContext.Provider value={draftValue}>
        <GenerationRunContext.Provider value={runValue}>
          <GenerationChromeContext.Provider value={chromeValue}>
            <GenerationModalContext.Provider value={modalValue}>
              {children}
              <CreditSpendConfirmation />
              <WildcardCombinationConfirmation />
              <JobCancelConfirmation />
            </GenerationModalContext.Provider>
          </GenerationChromeContext.Provider>
        </GenerationRunContext.Provider>
      </GenerationDraftContext.Provider>
    </GenerationShellContext.Provider>
  );
};

function useRequiredGenerationContext<T>(context: React.Context<T | undefined>, hookName: string) {
  const value = use(context);
  if (value === undefined) {
    throw new Error(`${hookName} must be used within a GenerationProvider`);
  }
  return value;
}

export const useGenerationDraft = () =>
  useRequiredGenerationContext(GenerationDraftContext, 'useGenerationDraft');

export const useGenerationShell = () =>
  useRequiredGenerationContext(GenerationShellContext, 'useGenerationShell');

export const useGenerationRun = () =>
  useRequiredGenerationContext(GenerationRunContext, 'useGenerationRun');

export const useGenerationChrome = () =>
  useRequiredGenerationContext(GenerationChromeContext, 'useGenerationChrome');

export const useGenerationModal = () =>
  useRequiredGenerationContext(GenerationModalContext, 'useGenerationModal');
