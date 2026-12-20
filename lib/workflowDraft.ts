import type { AspectRatio, ImageGenerationConfig } from '../types';
import { RATIO_MAP } from '../constants';
import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';
import type { RecipeDraftBehavior } from './recipeModules/types';
import { checkedWorkflowControls, readExtensionWorkflowParams } from './workflowExtensions';

type ModeState = Pick<
  ImageGenerationConfig,
  'recipeParams' | 'prompt' | 'batchCount' | 'aspectRatio' | 'outputBackground'
>;
interface WorkflowConfig extends ImageGenerationConfig {
  workflowViews?: Record<string, ModeState>;
}

const drafts = new WeakMap<CodeExtensionListWorkflow, RecipeDraftBehavior>();

/** The host stores only controls and composer choices per mode. References stay workspace-wide. */
export function workflowDraft(workflow: CodeExtensionListWorkflow) {
  const views = workflow.views;
  if (!views?.length) return undefined;
  const cached = drafts.get(workflow);
  if (cached) return cached;

  function commit(config: WorkflowConfig): WorkflowConfig {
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

  const activate = (config: WorkflowConfig, requested?: string): WorkflowConfig => {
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
    restore(stored: WorkflowConfig, loaded) {
      const restored = activate(loaded);
      return { ...restored, workflowViews: { ...stored.workflowViews, ...restored.workflowViews } };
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
