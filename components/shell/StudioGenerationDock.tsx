import React, { useEffect } from 'react';
import { resolveProviderMaxOutputCount } from '../../lib/composerProviderProjection';

import { useGenerationDraft } from '../../contexts/GenerationContext';
import {
  useGenerationToolbarConfig,
  type BuildGenerationToolbarPropsArgs,
} from '../../hooks/useGenerationToolbarConfig';
import type { AppPageView } from '../../hooks/useHashRouter';
import type { RecipeId } from '../../types';
import DropZoneOverlay from '../DropZoneOverlay';
import { Toolbar } from '../Toolbar';
import { BottomToolbar } from '../ui/BottomToolbar';

export type GenerationToolbarRuntimeArgs = Omit<BuildGenerationToolbarPropsArgs, 'config'>;

export type GenerationToolbarLayout = 'dock' | 'rail';

export interface StudioGenerationDockProps {
  isModalOpen: boolean;
  isUiChromeSuppressed: boolean;
  currentView: AppPageView;
  activeRecipe: RecipeId | null;
  isDragging: boolean;
  toolbarArgs: GenerationToolbarRuntimeArgs;
  onFilesDrop?: (files: File[], replaceId?: string) => void;
  layout?: GenerationToolbarLayout;
  railTools?: React.ReactNode;
  railAction?: React.ReactNode;
}

function ConnectedGenerationToolbar({
  activeRecipe,
  currentView,
  toolbarArgs,
  onFilesDrop,
  layout = 'dock',
  railTools,
  railAction,
}: Pick<
  StudioGenerationDockProps,
  | 'activeRecipe'
  | 'currentView'
  | 'toolbarArgs'
  | 'onFilesDrop'
  | 'layout'
  | 'railTools'
  | 'railAction'
>) {
  const draft = useGenerationDraft();
  const maxOutputCount = resolveProviderMaxOutputCount(toolbarArgs.provider.activeProviderId);
  const { generationConfig, updateGenerationConfig } = draft;
  useEffect(() => {
    if ((generationConfig.batchCount || 1) > maxOutputCount) {
      updateGenerationConfig('batchCount', maxOutputCount);
    }
  }, [generationConfig.batchCount, maxOutputCount, updateGenerationConfig]);
  const toolbarProps = useGenerationToolbarConfig({
    ...toolbarArgs,
    config: {
      generationConfig: draft.generationConfig,
      updateConfig: draft.updateGenerationConfig,
      updateAttachment: draft.updateAttachment,
      onFileSelect: draft.handleFileSelect,
      onFilesDrop: onFilesDrop ?? draft.handlePastedFiles,
      onRemoveAttachment: draft.handleRemoveAttachment,
      maxAttachments: draft.maxAttachments,
      codexModelCatalog: draft.codexModelCatalog,
      isLoadingCodexModelCatalog: draft.isLoadingCodexModelCatalog,
      codexModelCatalogError: draft.codexModelCatalogError,
    },
  });

  return (
    <Toolbar
      {...toolbarProps}
      layout={layout}
      railTools={railTools}
      railAction={railAction}
      activeRecipe={
        !activeRecipe || activeRecipe === 'styles'
          ? draft.generationConfig.recipeId === 'styles'
            ? 'styles'
            : null
          : activeRecipe
      }
      mode={
        [
          'animation-sequence',
          'sprite-atlas',
          'character-lab',
          'parallax',
          'relight',
          'layers',
          'new-view',
        ].includes(activeRecipe ?? '')
          ? 'context-only'
          : 'full'
      }
      interactionScope={`${currentView}:${activeRecipe ?? 'studio'}`}
    />
  );
}

const StudioGenerationDockFn: React.FC<StudioGenerationDockProps> = ({
  isModalOpen,
  isUiChromeSuppressed,
  currentView,
  activeRecipe,
  isDragging,
  toolbarArgs,
  onFilesDrop,
  layout = 'dock',
  railTools,
  railAction,
}) => {
  const isVisible =
    !isModalOpen && !isUiChromeSuppressed && (currentView === 'recipes' || !!activeRecipe);

  if (!isVisible) {
    return null;
  }

  const toolbar = (
    <ConnectedGenerationToolbar
      activeRecipe={activeRecipe}
      currentView={currentView}
      toolbarArgs={toolbarArgs}
      onFilesDrop={onFilesDrop}
      layout={layout}
      railTools={railTools}
      railAction={railAction}
    />
  );

  if (layout === 'rail') {
    return (
      <div className="create-tool-dock relative z-30 flex min-h-0 min-w-0 flex-1 flex-col">
        <DropZoneOverlay isVisible={isDragging} />
        {toolbar}
      </div>
    );
  }

  return (
    <BottomToolbar className="w-full relative z-30 shrink-0">
      <DropZoneOverlay isVisible={isDragging} />
      {toolbar}
    </BottomToolbar>
  );
};

export const StudioGenerationDock = React.memo(StudioGenerationDockFn);
