import type { AspectRatio, ImageGenerationConfig } from '../types';
import { RATIO_MAP } from '../constants';
import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';
import type { RecipeDraftBehavior } from './recipeModules/types';
import { checkedWorkflowControls, readExtensionWorkflowParams } from './workflowControls';

// Migrate the browser's previous per-mode drafts once, without loading the old action catalog.
function migrateViews(config: ImageGenerationConfig, workflow: CodeExtensionListWorkflow) {
  if (
    !config.characterLabDraft ||
    config.workflowViews ||
    config.recipeId !== 'character-lab' ||
    workflow.recipeId !== config.recipeId
  )
    return config;

  const { characterLabDraft: legacy, ...current } = config;
  const workflowViews: NonNullable<ImageGenerationConfig['workflowViews']> = {};
  for (const [mode, saved] of Object.entries(legacy.views)) {
    if (!saved || !workflow.views?.some((item) => item.mode === mode)) continue;
    const { prompt, batchCount, outputBackground, ...controls } = saved;
    workflowViews[mode] = {
      recipeParams: { ...controls, mode, subject: legacy.subject, additionalPrompt: prompt },
      prompt,
      batchCount,
      outputBackground,
      aspectRatio: Object.hasOwn(RATIO_MAP, saved.labAspectRatio)
        ? (saved.labAspectRatio as AspectRatio)
        : '1:1',
    };
  }
  return { ...current, ...workflowViews[legacy.activeMode], workflowViews };
}

const drafts = new WeakMap<CodeExtensionListWorkflow, RecipeDraftBehavior>();

/** The host stores only controls and composer choices per mode. References stay workspace-wide. */
export function workflowDraft(workflow: CodeExtensionListWorkflow) {
  const views = workflow.views;
  if (!views?.length) return undefined;
  const cached = drafts.get(workflow);
  if (cached) return cached;

  function commit(config: ImageGenerationConfig): ImageGenerationConfig {
    const { recipeParams, prompt, aspectRatio, batchCount, outputBackground } = config;
    const view = views?.find((item) => item.mode === recipeParams?.mode);
    if (!view || !recipeParams) return config;
    const params = { ...recipeParams };
    if (view.aspectParam) params[view.aspectParam] = aspectRatio;
    if ('additionalPrompt' in params) params.additionalPrompt = prompt ?? '';
    return {
      ...config,
      recipeParams: params,
      workflowViews: {
        ...config.workflowViews,
        [view.mode]: { recipeParams: params, prompt, aspectRatio, batchCount, outputBackground },
      },
    };
  }

  const activate = (input: ImageGenerationConfig, requested?: string): ImageGenerationConfig => {
    const config = migrateViews(input, workflow);
    const controls = config.recipeId === workflow.recipeId ? config.recipeParams : null;
    const current = views.find((item) => item.mode === controls?.mode);
    const view = views.find((item) => item.mode === requested) ?? current ?? views[0];
    const previous = current && current !== view ? commit(config) : config;
    const saved =
      current === view || (!current && !requested)
        ? config
        : Object.hasOwn(config.workflowViews ?? {}, view.mode)
          ? config.workflowViews?.[view.mode]
          : undefined;
    const params = readExtensionWorkflowParams(workflow, {
      ...view.defaults,
      ...(saved === config ? controls : saved?.recipeParams),
      ...(typeof controls?.subject === 'string' && { subject: controls.subject }),
      mode: view.mode,
    });
    if (
      view.actions &&
      (typeof params.actionId !== 'string' || !view.actions.includes(params.actionId))
    )
      params.actionId = view.defaults?.actionId ?? view.actions[0];
    const ratio = view.aspectParam && params[view.aspectParam];
    const prompt =
      current === view && config.workflowViews
        ? (config.prompt ?? '')
        : typeof params.additionalPrompt === 'string'
          ? params.additionalPrompt
          : (saved?.prompt ?? '');
    return commit({
      ...previous,
      recipeId: workflow.recipeId,
      recipeParams: params,
      prompt,
      aspectRatio:
        current === view && config.workflowViews
          ? config.aspectRatio
          : typeof ratio === 'string' && Object.hasOwn(RATIO_MAP, ratio)
            ? (ratio as AspectRatio)
            : (saved?.aspectRatio ?? '1:1'),
      batchCount: saved?.batchCount ?? 1,
      outputBackground: saved?.outputBackground ?? 'workflow',
    });
  };

  const draft: RecipeDraftBehavior = {
    activate,
    commit,
    restore(stored, loaded) {
      // Load Recipe starts with the open composer. Its draft cache must not override the
      // saved image's ratio and additional prompt, or replace the other modes in this workspace.
      const { workflowViews } = migrateViews(stored, workflow);
      const { characterLabDraft: _legacy, ...image } = loaded;
      const params = image.recipeParams;
      // Old jobs stored empty strings for controls hidden by the selected action. Keep the
      // workspace's choices for those fields, without importing the old editor or action table.
      if (
        workflow.recipeId === 'character-lab' &&
        image.recipeId === workflow.recipeId &&
        typeof params?.mode === 'string' &&
        workflowViews &&
        Object.hasOwn(workflowViews, params.mode)
      ) {
        const saved = workflowViews[params.mode]?.recipeParams;
        image.recipeParams = { ...params };
        for (const key of [
          'style',
          'clothing',
          'bodyType',
          'expression',
          'backgroundColor',
          'labAspectRatio',
        ]) {
          if (!params[key] && typeof saved?.[key] === 'string')
            image.recipeParams[key] = saved[key];
        }
      }
      const restored = activate({ ...image, workflowViews: undefined });
      return { ...restored, workflowViews: { ...workflowViews, ...restored.workflowViews } };
    },
    actions: {
      editorParams: (config) => ({ ...config.recipeParams, batchCount: config.batchCount }),
      edit(config, next) {
        const { batchCount, ...controls } = next;
        const params = checkedWorkflowControls(workflow, controls);
        const view = views.find((item) => item.mode === config.recipeParams?.mode);
        if (
          !view ||
          !params ||
          params.mode !== view.mode ||
          (view.actions &&
            (typeof params.actionId !== 'string' || !view.actions.includes(params.actionId)))
        )
          return config;
        const ratio = view.aspectParam && params[view.aspectParam];
        return commit({
          ...config,
          recipeParams: params,
          prompt:
            typeof params.additionalPrompt === 'string' ? params.additionalPrompt : config.prompt,
          aspectRatio:
            typeof ratio === 'string' && Object.hasOwn(RATIO_MAP, ratio)
              ? (ratio as AspectRatio)
              : config.aspectRatio,
          batchCount:
            typeof batchCount === 'number' &&
            Number.isInteger(batchCount) &&
            batchCount >= 1 &&
            batchCount <= 4
              ? batchCount
              : config.batchCount,
        });
      },
      project(config, actionId) {
        const view = views.find((item) => item.mode === config.recipeParams?.mode);
        if (
          !view?.actions?.includes(actionId) ||
          (view.requiresSource && !config.attachments.length)
        )
          return null;
        return { ...config, recipeParams: { ...config.recipeParams, actionId } };
      },
    },
  };
  drafts.set(workflow, draft);
  return draft;
}
