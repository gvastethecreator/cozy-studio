import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import type { ExtensionDockOwner } from '../../packages/shared/src/extensionApi/manifest';
import { RATIO_MAP } from '../../constants';
import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CozyLoader } from '../CozyMascot';
import { useT } from '../../lib/i18n';
import { workflowOutputBackground } from '../../packages/shared/src/extensionApi/workflows';
import { refreshCodeExtensions } from '../../lib/codeExtensionState';
import type { WorkflowViewProps } from '../../lib/recipeModules/types';
import { getRecipeDraft } from '../../lib/recipeModules';
import { resolveWorkflowAlias } from '../../lib/recipeAliases';
import { readExtensionWorkflowParams } from '../../lib/workflowControls';
import type { ExtensionWorkflowClaim } from '../../lib/workflowExtensions';
import type {
  ExtensionUiParts,
  ExtensionWorkflowViewProps,
} from '../../packages/shared/src/extensionApi/api';
import {
  disableCodeExtension,
  reloadCodeExtension,
} from '../../services/studio-api/codeExtensions';
import { RecipeWorkbenchContext } from '../recipes/recipeWorkbenchContextState';
import { focusFramePrompt, useFrameSequence } from '../recipes/useFrameSequence';
import { usePerceptionSetup } from '../recipes/usePerceptionSetup';
import { ExtensionCard, ExtensionErrorBoundary } from './ExtensionView';
import { useWorkflowOutputReview } from './WorkflowOutputReview';
import { useWorkflowRunGeneration } from './WorkflowRunGeneration';
import {
  forgetExtensionUi,
  loadExtensionUi,
  WorkflowPixelEditor,
  WorkflowSlot,
} from './hostRuntime';

// The Create slot (ADR 0019 → D-c): an enabled extension that owns the recipe id draws the
// workflow here. Studio keeps the Create state and hands the view a small bridge; a crash shows
// an error card with Reload and Disable, and the other workflows keep working.

export function ExtensionWorkflowView({
  claim,
  config,
  updateConfig,
  setConfig,
  recipeAliasId,
  onFileSelect,
  onGenerate,
  isGenerating,
  workspaceId,
  activeProviderId,
}: { claim: ExtensionWorkflowClaim } & WorkflowViewProps) {
  const { t, language } = useT();
  const { extension, workflow } = claim;
  const dock = workflow.composer?.dock;
  const recipeId = workflow.recipeId as string;
  const alias = resolveWorkflowAlias(recipeAliasId);
  const aliasView =
    alias && alias.targetRecipeId === recipeId && workflow.aliases?.includes(alias.id)
      ? alias.view
      : undefined;
  const granted =
    extension.state === 'enabled' &&
    extension.permissions.includes('workflows.contribute') &&
    (!workflow.views || !recipeAliasId || !!aliasView);

  const { generateBlock } = useContext(RecipeWorkbenchContext);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    parts: ExtensionUiParts | null;
    error: string | null;
  } | null>(null);
  const loadKey = `${extension.id}@${extension.version}#${attempt}`;

  useEffect(() => {
    if (!granted || !extension.ui) return;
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
  }, [loadKey, granted]);

  // Like a built-in view, the slot keeps the recipe id and the checked params in Create's config.
  const savedKey = JSON.stringify(config.recipeId === recipeId ? (config.recipeParams ?? {}) : {});
  const params = useMemo(
    () => readExtensionWorkflowParams(workflow, JSON.parse(savedKey)),
    [workflow, savedKey],
  );
  useRecipeContextRegistration(updateConfig, recipeId, params);
  const outputBackground = workflowOutputBackground(
    workflow,
    'auto',
    params,
    config.outputBackground,
  );
  const View = loaded?.parts?.workflows?.[workflow.recipeId]?.View;
  const registeredMaps =
    extension.state === 'enabled' &&
    loaded?.key === loadKey &&
    !!View &&
    workflow.output?.fidelity === 'registered' &&
    workflow.requires?.features?.includes('perception_maps');
  const perception = usePerceptionSetup(
    config,
    updateConfig,
    registeredMaps ? activeProviderId : undefined,
    workflow.requires,
  );
  const source = workflow.references?.max ? config.attachments[0] : undefined;
  const sourceImage = source?.dataUrl || source?.sourceUrl;
  const ready = granted && loaded?.key === loadKey && !!View;
  const run = !!workflow.runs && ready;
  const draft =
    ready && (workflow.aliases || workflow.views) ? getRecipeDraft(recipeId) : undefined;
  const sourceSlots =
    draft && workflow.composer?.sourceFirst ? workflow.references?.max : undefined;
  const canReplace =
    ready &&
    workspaceId &&
    !run &&
    !workflow.composer?.sequence &&
    (workflow.composer?.sourceFirst || dock === 'studio') &&
    workflow.references?.max;
  const active = useMemo(
    () => ({
      workspaceId,
      loadKey,
      workflow,
      ready,
      draft,
      aliasView,
      config,
      isGenerating,
      activeProviderId,
    }),
    [
      workspaceId,
      loadKey,
      workflow,
      ready,
      draft,
      aliasView,
      config,
      isGenerating,
      activeProviderId,
    ],
  );
  const session = useRef<typeof active | null>(null);
  useLayoutEffect(() => {
    session.current = active;
    return () => {
      session.current = null;
    };
  }, [active]);
  const {
    reviewRun,
    reviewEdit,
    reviewSteps,
    generateRunItem,
    reviewActions,
    reviewedAction,
    reviewStatus,
    dialog: generateDialog,
  } = useWorkflowRunGeneration({
    extension,
    workflow,
    loadKey,
    workspaceId,
    canSubmit:
      !!(run || draft || (ready && workflow.reviewedEdit)) && !isGenerating && !generateBlock,
    provider: activeProviderId,
    config,
    onGenerate,
    runId: params.runId,
    canRead: extension.permissions.includes('catalog.read'),
    draft,
    aliasView,
  });
  const canCapture =
    run &&
    extension.permissions.includes('outputs.capture') &&
    extension.tools.some((tool) => tool.runAction === 'outputs.capture');
  const { captureOutput, dialog } = useWorkflowOutputReview(
    extension.id,
    loadKey,
    recipeId,
    canCapture ? (workspaceId ?? null) : null,
    params.runId,
  );

  const viewProps = useMemo<ExtensionWorkflowViewProps>(
    () => ({
      params: draft?.actions?.editorParams(config) ?? params,
      setParams: (next) => {
        if (session.current !== active) return;
        if (!draft) return updateConfig('recipeParams', next);
        setConfig((current) => {
          if (typeof next.mode === 'string' && next.mode !== current.recipeParams?.mode) {
            return aliasView ? current : draft.activate(current, next.mode);
          }
          return draft.actions?.edit(current, next) ?? current;
        });
      },
      ...(draft && { aliasView, reviewActions }),
      ...(run &&
        workflow.runs?.queue &&
        workflow.references?.max && {
          addReferences: (files: File[]) => {
            if (session.current !== active || isGenerating || !Array.isArray(files)) return;
            const remaining = Math.max(
              0,
              (workflow.references?.max ?? 0) - config.attachments.length,
            );
            const images = files
              .filter((f) => f instanceof File && f.type.startsWith('image/'))
              .slice(0, remaining);
            if (images.length) onFileSelect(images);
          },
        }),
      ...(canReplace && {
        replaceSource: (file: File) => {
          if (
            session.current === active &&
            !isGenerating &&
            file instanceof File &&
            file.type.startsWith('image/')
          )
            onFileSelect([file], source?.id);
        },
      }),
      ...(sourceSlots && {
        addReferences: (files: File[]) => {
          if (session.current !== active || isGenerating || !source || !Array.isArray(files))
            return;
          const selected = files
            .filter((file) => file instanceof File && file.type.startsWith('image/'))
            .slice(0, Math.max(0, sourceSlots - config.attachments.length));
          if (selected.length) onFileSelect(selected);
        },
      }),
      prompt: config.prompt ?? '',
      setPrompt: (next) => {
        if (session.current !== active || typeof next !== 'string') return;
        updateConfig('prompt', next);
      },
      references: config.attachments.length,
      ...(registeredMaps && { perception }),
      ...(canCapture && { captureOutput }),
      ...(run && { generateRunItem }),
      ...(run && workflow.runs?.queue && { reviewRun }),
      ...(dock === 'studio' && {
        focusPrompt: () => {
          if (session.current === active) focusFramePrompt();
        },
        setAspectRatio: (ratio: string) => {
          if (
            session.current === active &&
            !isGenerating &&
            typeof ratio === 'string' &&
            Object.hasOwn(RATIO_MAP, ratio)
          )
            updateConfig('aspectRatio', ratio as keyof typeof RATIO_MAP);
        },
      }),
      aspectRatio: config.aspectRatio,
      outputBackground,
      isGenerating,
      generateBlock: generateBlock ?? null,
      generate: () => {
        if (
          session.current === active &&
          !workflow.runs &&
          !workflow.reviewedEdit &&
          !workflow.aliases &&
          !workflow.views &&
          !workflow.composer?.trackedAction
        )
          void onGenerate();
      },
      workspaceId: workspaceId ?? null,
      providerId: activeProviderId,
      language,
    }),
    [
      params,
      setConfig,
      active,
      draft,
      aliasView,
      sourceSlots,
      source,
      onFileSelect,
      reviewActions,
      workflow.aliases,
      workflow.views,
      workflow.composer?.trackedAction,
      canReplace,
      dock,
      updateConfig,
      config.prompt,
      config.attachments.length,
      registeredMaps,
      perception,
      canCapture,
      captureOutput,
      workflow.runs,
      workflow.reviewedEdit,
      run,
      generateRunItem,
      reviewRun,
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

  if (granted && extension.ui && (!loaded || loaded.key !== loadKey))
    return (
      <div className="grid h-full place-items-center">
        <CozyLoader
          size={24}
          role="status"
          aria-label={t('extensions.view.loading', { name: extension.title })}
        />
      </div>
    );
  if (!granted || !View || loaded?.error)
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
        {workflow.composer?.sequence &&
        workspaceId &&
        extension.state === 'enabled' &&
        extension.permissions.includes('workflows.contribute') &&
        extension.permissions.includes('catalog.read') ? (
          <SequenceView
            key={JSON.stringify([recipeId, workspaceId])}
            View={View as React.FC<ExtensionWorkflowViewProps>}
            viewProps={viewProps}
            dock={dock}
            sourceImage={sourceImage}
            recipeId={recipeId}
            workspaceId={workspaceId}
            config={config}
            updateConfig={updateConfig}
            onFileSelect={onFileSelect}
          />
        ) : (
          <WorkflowSlot.Provider
            value={{
              isGenerating,
              dock,
              attachments: config.attachments,
              upload:
                dock === 'studio' &&
                workflow.references?.max &&
                !isGenerating &&
                !sourceSlots &&
                !run
                  ? onFileSelect
                  : undefined,
              updateConfig,
              sourceImage,
              sourceSlots,
              replaceSource: canReplace ? (file) => viewProps.replaceSource?.(file) : undefined,
              reviewedAction,
              reviewStatus,
            }}
          >
            {workflow.sourcePixels ? (
              <WorkflowPixelEditor
                key={JSON.stringify([loadKey, workspaceId, recipeId, recipeAliasId, params.mode])}
                View={View as React.FC<ExtensionWorkflowViewProps>}
                claim={claim}
                reviewEdit={reviewEdit}
                reviewSteps={reviewSteps}
                source={source}
                viewProps={viewProps}
              />
            ) : (
              React.createElement(
                View as React.FC<ExtensionWorkflowViewProps>,
                draft
                  ? { ...viewProps, key: JSON.stringify([workspaceId, recipeAliasId, params.mode]) }
                  : viewProps,
              )
            )}
          </WorkflowSlot.Provider>
        )}
      </ExtensionErrorBoundary>
      {dialog}
      {generateDialog}
    </div>
  );
}

function SequenceView({
  View,
  viewProps,
  sourceImage,
  ...props
}: Pick<WorkflowViewProps, 'config' | 'updateConfig' | 'onFileSelect'> & {
  View: React.FC<ExtensionWorkflowViewProps>;
  viewProps: ExtensionWorkflowViewProps;
  dock?: ExtensionDockOwner;
  sourceImage?: string;
  recipeId: string;
  workspaceId: string;
}) {
  const state = useFrameSequence(props);
  // The keyed view owns these callbacks. A retained callback can use only a still-loaded
  // frame of this origin, and loses its target on a workspace change, reload or disable.
  const current = useRef<typeof state | null>(null);
  useLayoutEffect(() => {
    current.current = state;
    return () => {
      current.current = null;
    };
  }, [state]);
  const { sequenceId, currentRefIndex, activeFrame, frames, timelineItems } = state;
  const live = () => (current.current?.sequenceId === sequenceId ? current.current : null);
  const frameSource = (id?: string, thumbnail?: boolean) => {
    if (id === undefined) return state.activeImage?.dataUrl;
    const item = timelineItems.find((frame) => frame.id === id);
    return thumbnail ? item?.thumbnail : item?.src;
  };
  return (
    <WorkflowSlot.Provider
      value={{
        isGenerating: viewProps.isGenerating,
        dock: props.dock,
        attachments: props.config.attachments,
        updateConfig: props.updateConfig,
        frameSource,
        sourceImage,
      }}
    >
      <View
        {...viewProps}
        sequence={{
          frames: timelineItems.map(({ id, index, isOrigin }) => ({ id, index, isOrigin })),
          sequenceId,
          currentRefIndex,
          sourceFrameId: activeFrame.sourceFrameId,
          isLoading: frames.isLoading,
          hasError: frames.hasError,
          hasMore: frames.hasMore,
          uploadFailed: !!state.uploadError,
          retry: () => live()?.frames.retry(),
          loadMore: () => live()?.frames.loadMore(),
          select: (id) => live()?.select(id),
          upload: (file) => {
            if (file instanceof File) live()?.handleLocalUpload([file]);
          },
          focusPrompt: () => {
            if (live()) focusFramePrompt();
          },
        }}
      />
    </WorkflowSlot.Provider>
  );
}

export default ExtensionWorkflowView;
