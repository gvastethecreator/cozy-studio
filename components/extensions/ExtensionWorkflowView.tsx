import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CozyLoader } from '../CozyMascot';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { useT } from '../../lib/i18n';
import { workflowOutputBackground } from '../../packages/shared/src/extensionApi/workflows';
import { refreshCodeExtensions } from '../../lib/codeExtensionState';
import type { WorkflowViewProps } from '../../lib/recipeModules/types';
import {
  readExtensionWorkflowParams,
  type ExtensionWorkflowClaim,
} from '../../lib/workflowExtensions';
import type {
  ExtensionUiParts,
  ExtensionWorkflowViewProps,
} from '../../packages/shared/src/extensionApi/api';
import {
  disableCodeExtension,
  reloadCodeExtension,
} from '../../services/studio-api/codeExtensions';
import type { RecipeId } from '../../types';
import { RecipeWorkbenchContext } from '../recipes/recipeWorkbenchContextState';
import { ExtensionCard, ExtensionErrorBoundary } from './ExtensionView';
import { forgetExtensionUi, loadExtensionUi, WorkflowSlot } from './hostRuntime';

// The Create slot (ADR 0019 → D-c): an enabled extension that owns the recipe id draws the
// workflow here. Studio keeps the Create state and hands the view a small bridge; a crash shows
// an error card with Reload and Disable, and the other workflows keep working.

export function ExtensionWorkflowView({
  claim,
  config,
  updateConfig,
  onGenerate,
  isGenerating,
  workspaceId,
  activeProviderId,
}: { claim: ExtensionWorkflowClaim } & WorkflowViewProps) {
  const { t, language } = useT();
  const { extension, workflow } = claim;
  const { generateBlock } = useContext(RecipeWorkbenchContext);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    parts: ExtensionUiParts | null;
    error: string | null;
  } | null>(null);
  const loadKey = `${extension.id}@${extension.version}#${attempt}`;

  useEffect(() => {
    if (!extension.ui) return;
    let cancelled = false;
    loadExtensionUi(extension).then(
      (parts) => {
        if (!cancelled) setLoaded({ key: loadKey, parts, error: null });
      },
      (error: unknown) => {
        if (!cancelled)
          setLoaded({
            key: loadKey,
            parts: null,
            error: error instanceof Error ? error.message : String(error),
          });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loadKey]);

  // Like a built-in view, the slot keeps the recipe id and the checked params in Create's config.
  const recipeId = workflow.recipeId as string;
  const savedKey = JSON.stringify(config.recipeId === recipeId ? (config.recipeParams ?? {}) : {});
  const params = useMemo(
    () => readExtensionWorkflowParams(workflow, JSON.parse(savedKey)),
    [workflow, savedKey],
  );
  useRecipeContextRegistration(updateConfig, recipeId, params);
  const outputBackground = workflowOutputBackground(
    workflow,
    config.outputBackground === 'transparent' ? 'transparent' : 'auto',
  );

  const viewProps = useMemo<ExtensionWorkflowViewProps>(
    () => ({
      params,
      setParams: (next) => updateConfig('recipeParams', next),
      prompt: config.prompt ?? '',
      setPrompt: (next) => updateConfig('prompt', next),
      references: config.attachments.length,
      aspectRatio: config.aspectRatio,
      outputBackground,
      isGenerating,
      generateBlock: generateBlock ?? null,
      generate: () => onGenerate(),
      workspaceId: workspaceId ?? null,
      providerId: activeProviderId,
      language,
    }),
    [
      params,
      updateConfig,
      config.prompt,
      config.attachments.length,
      config.aspectRatio,
      outputBackground,
      isGenerating,
      generateBlock,
      onGenerate,
      workspaceId,
      activeProviderId,
      language,
    ],
  );

  const reload = async () => {
    forgetExtensionUi(extension.id);
    await reloadCodeExtension(extension.id).catch(() => undefined);
    await refreshCodeExtensions();
    setLoaded(null);
    setAttempt((value) => value + 1);
  };
  // Turning it off hands the recipe id back to the built-in workflow, if there is one.
  const disable = async () => {
    await disableCodeExtension(extension.id).catch(() => undefined);
    forgetExtensionUi(extension.id);
    await refreshCodeExtensions();
  };
  const errorActions = (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={() => void reload()}>
        {t('extensions.view.reload')}
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={() => void disable()}>
        {t('extensions.view.disable')}
      </Button>
    </>
  );

  if (extension.ui && (!loaded || loaded.key !== loadKey))
    return (
      <div className="grid h-full place-items-center">
        <CozyLoader
          size={24}
          role="status"
          aria-label={t('extensions.view.loading', { name: extension.title })}
        />
      </div>
    );
  const View = loaded?.parts?.workflows?.[workflow.recipeId]?.View;
  if (!View || loaded?.error)
    return (
      <ExtensionCard
        tone="error"
        title={t('extensions.view.loadFailed', { name: extension.title })}
        detail={loaded?.error ?? t('extensions.view.noWorkflowView')}
      >
        {errorActions}
      </ExtensionCard>
    );
  return (
    <div
      className="relative h-full min-h-0"
      data-extension-workflow={workflow.recipeId}
      data-extension-id={extension.id}
    >
      <ExtensionErrorBoundary
        key={loadKey}
        renderError={(error) => (
          <ExtensionCard
            tone="error"
            title={t('extensions.view.crashed', { name: extension.title })}
            detail={error.message}
          >
            {errorActions}
          </ExtensionCard>
        )}
      >
        <WorkflowSlot.Provider
          value={{ isGenerating, attachments: config.attachments, updateConfig }}
        >
          {React.createElement(View as React.FC<ExtensionWorkflowViewProps>, viewProps)}
        </WorkflowSlot.Provider>
      </ExtensionErrorBoundary>
    </div>
  );
}

export default ExtensionWorkflowView;
