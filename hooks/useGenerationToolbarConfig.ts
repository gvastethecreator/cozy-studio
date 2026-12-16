import type { ToolbarProps } from '../components/Toolbar';
import { resolveProviderMaxInputImages } from '../lib/composerProviderProjection';
import type { GenerationProviderId } from '../packages/shared/src';
import type { Attachment } from '../types';

type StartTransition = (callback: () => void) => void;

interface GenerationToolbarConfigContext {
  generationConfig: ToolbarProps['generationConfig'];
  updateConfig: ToolbarProps['updateConfig'];
  updateAttachment: ToolbarProps['updateAttachment'];
  onFileSelect: ToolbarProps['onFileSelect'];
  onFilesDrop: ToolbarProps['onFilesDrop'];
  onRemoveAttachment: ToolbarProps['onRemoveAttachment'];
  maxAttachments: ToolbarProps['maxAttachments'];
  codexModelCatalog: ToolbarProps['codexModelCatalog'];
  isLoadingCodexModelCatalog: ToolbarProps['isLoadingCodexModelCatalog'];
  codexModelCatalogError: ToolbarProps['codexModelCatalogError'];
}

interface GenerationToolbarActions {
  onGenerate: ToolbarProps['onGenerate'];
  isGenerating: ToolbarProps['isGenerating'];
  generationStartTime: ToolbarProps['generationStartTime'];
  generationFailure?: ToolbarProps['generationFailure'];
}

interface GenerationToolbarUiContext {
  setPreviewRatio: ToolbarProps['setPreviewRatio'];
  setIsInteracting: ToolbarProps['setIsInteracting'];
  isKeyPopoverOpen: ToolbarProps['isKeyPopoverOpen'];
  setIsKeyPopoverOpen: (isOpen: boolean) => void;
}

interface GenerationToolbarEditorContext {
  openEditor: (attachment: Attachment, openEditorRoute: () => void) => void;
  openEditorRoute: () => void;
}

interface GenerationToolbarSyncContext {
  verifyCodexSession: () => Promise<void>;
}

interface GenerationToolbarProviderContext {
  activeProviderId: GenerationProviderId;
  providerDefaultImageModel?: ToolbarProps['providerDefaultImageModel'];
  antigravityModels?: ToolbarProps['antigravityModels'];
  antigravityDefaultModel?: ToolbarProps['antigravityDefaultModel'];
  commandCenter?: ToolbarProps['commandCenter'];
  onSelectProvider?: ToolbarProps['onSelectProvider'];
  isProviderSaving?: boolean;
  onOpenSettings?: ToolbarProps['onOpenSettings'];
  codexTransport?: ToolbarProps['codexTransport'];
  codexAvailableTransports?: ToolbarProps['codexAvailableTransports'];
  activeProviderReadiness?: ToolbarProps['activeProviderReadiness'];
}

export interface BuildGenerationToolbarPropsArgs {
  config: GenerationToolbarConfigContext;
  actions: GenerationToolbarActions;
  ui: GenerationToolbarUiContext;
  editor: GenerationToolbarEditorContext;
  sync: GenerationToolbarSyncContext;
  provider: GenerationToolbarProviderContext;
  startTransition?: StartTransition;
}

/**
 * Concentrate Toolbar wiring so AppContent does not own key-selector,
 * editor-routing, and prompt-generation choreography inline.
 */
export function buildGenerationToolbarProps({
  config,
  actions,
  ui,
  editor,
  sync,
  provider,
  startTransition = (callback) => callback(),
}: BuildGenerationToolbarPropsArgs): ToolbarProps {
  const providerMaxAttachments = resolveProviderMaxInputImages(
    provider.activeProviderId,
    config.generationConfig.googleImageModel ?? provider.providerDefaultImageModel,
  );
  return {
    generationConfig: config.generationConfig,
    updateConfig: config.updateConfig,
    updateAttachment: config.updateAttachment,
    onGenerate: actions.onGenerate,
    isGenerating: actions.isGenerating,
    generationStartTime: actions.generationStartTime,
    generationFailure: actions.generationFailure,
    onFileSelect: config.onFileSelect,
    onFilesDrop: (files, replaceId) => {
      const cap = Math.min(config.maxAttachments, providerMaxAttachments);
      if (replaceId) {
        config.onFilesDrop(files.slice(0, 1), replaceId);
        return;
      }
      const remaining = Math.max(0, cap - config.generationConfig.attachments.length);
      if (remaining === 0) return;
      config.onFilesDrop(files.slice(0, remaining));
    },
    onRemoveAttachment: config.onRemoveAttachment,
    codexModelCatalog: config.codexModelCatalog,
    isLoadingCodexModelCatalog: config.isLoadingCodexModelCatalog,
    codexModelCatalogError: config.codexModelCatalogError,
    setPreviewRatio: ui.setPreviewRatio,
    setIsInteracting: ui.setIsInteracting,
    onOpenEditor: (attachment) => editor.openEditor(attachment, editor.openEditorRoute),
    isKeyPopoverOpen: ui.isKeyPopoverOpen,
    onOpenKeySelector: () => startTransition(() => ui.setIsKeyPopoverOpen(!ui.isKeyPopoverOpen)),
    onSelectKey: async () => {
      await sync.verifyCodexSession();
      startTransition(() => ui.setIsKeyPopoverOpen(false));
    },
    maxAttachments: Math.min(config.maxAttachments, providerMaxAttachments),
    activeProviderId: provider.activeProviderId,
    providerDefaultImageModel: provider.providerDefaultImageModel,
    antigravityModels: provider.antigravityModels,
    antigravityDefaultModel: provider.antigravityDefaultModel,
    commandCenter: provider.commandCenter,
    onSelectProvider: provider.onSelectProvider,
    isProviderSaving: provider.isProviderSaving,
    onOpenSettings: provider.onOpenSettings,
    codexTransport: provider.codexTransport,
    codexAvailableTransports: provider.codexAvailableTransports,
    activeProviderReadiness: provider.activeProviderReadiness,
  };
}

export function useGenerationToolbarConfig(args: BuildGenerationToolbarPropsArgs): ToolbarProps {
  return buildGenerationToolbarProps(args);
}
