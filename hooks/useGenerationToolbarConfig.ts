import type { ToolbarProps } from '../components/Toolbar';
import { selectedNeonModel, neonModels } from '../packages/shared/src/providers/neon';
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
  runProgress?: ToolbarProps['runProgress'];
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
  neonCatalog?: ToolbarProps['neonCatalog'];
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
    provider.activeProviderId === 'google'
      ? (config.generationConfig.googleImageModel ?? provider.providerDefaultImageModel)
      : provider.activeProviderId === 'neon'
        ? selectedNeonModel(
            provider.neonCatalog?.images ?? neonModels,
            config.generationConfig.neonModel ?? provider.providerDefaultImageModel,
          )?.id
        : provider.providerDefaultImageModel,
  );
  const maxAttachments = Math.min(config.maxAttachments, providerMaxAttachments);
  return {
    ...config,
    ...actions,
    ...provider,
    maxAttachments,
    onFilesDrop: (files, replaceId) => {
      if (replaceId) {
        config.onFilesDrop(files.slice(0, 1), replaceId);
        return;
      }
      const remaining = Math.max(0, maxAttachments - config.generationConfig.attachments.length);
      if (remaining === 0) return;
      config.onFilesDrop(files.slice(0, remaining));
    },
    setPreviewRatio: ui.setPreviewRatio,
    setIsInteracting: ui.setIsInteracting,
    onOpenEditor: (attachment) => editor.openEditor(attachment, editor.openEditorRoute),
    isKeyPopoverOpen: ui.isKeyPopoverOpen,
    onOpenKeySelector: () => startTransition(() => ui.setIsKeyPopoverOpen(!ui.isKeyPopoverOpen)),
    onSelectKey: async () => {
      await sync.verifyCodexSession();
      startTransition(() => ui.setIsKeyPopoverOpen(false));
    },
  };
}

export function useGenerationToolbarConfig(args: BuildGenerationToolbarPropsArgs): ToolbarProps {
  return buildGenerationToolbarProps(args);
}
