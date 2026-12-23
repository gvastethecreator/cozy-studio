import { useState, useCallback, useRef } from 'react';
import { getGenerationRequirement } from '../packages/shared/src/generationRequirements';
import type {
  Attachment,
  ImageGenerationConfig,
  GeneratedImageWithConfig,
  GenerationExecutionOutcome,
  RecipeId,
} from '../types';
import type { GenerationProviderId, Job as StudioJob } from '../packages/shared/src';
import type {
  LocalGenerationLifecycleOutcome,
  LocalGenerationRunResult,
} from '../services/localGenerationRun';
import { useLatestRef } from './useLatestRef';
import { t } from '../lib/i18n';

async function runLocalGeneration(
  input: Parameters<
    typeof import('../services/localGenerationRun').runLocalGenerationWithLifecycle
  >[0],
) {
  const { runLocalGenerationWithLifecycle } = await import('../services/localGenerationRun');
  return runLocalGenerationWithLifecycle(input);
}

export interface GenerationProviderSelection {
  providerId: GenerationProviderId;
  expectedProviderApprovalId?: string;
}

export interface GenerationOptions extends GenerationProviderSelection {
  preventModal?: boolean;
  /** A multi-step workflow reports completion after its own checks. */
  suppressSuccessToast?: boolean;
  workspaceId?: string;
  signal?: AbortSignal;
  workflowPanel?: string;
  onJobCreated?: (job: StudioJob) => void;
}

export function resolveGenerationWorkspaceId(
  activeWorkspaceId: string,
  workspaceIdOverride?: string,
) {
  return workspaceIdOverride ?? activeWorkspaceId;
}

export function resolveActiveRecipeGenerationConfig(
  config: ImageGenerationConfig,
  activeRecipe: RecipeId,
): ImageGenerationConfig {
  if (config.recipeId || !activeRecipe || activeRecipe === 'styles') return config;
  return { ...config, recipeId: activeRecipe };
}

export function buildEditGenerationConfig({
  generationConfig,
  original,
  mask,
  prompt,
}: {
  generationConfig: ImageGenerationConfig;
  original: Attachment;
  mask: string;
  prompt: string;
}): ImageGenerationConfig {
  const trimmedPrompt = prompt.trim();

  const maskAttachments = mask
    ? [
        {
          id: `mask-${Date.now()}`,
          name: `${original.name.replace(/\.[^.]+$/, '')}-mask.png`,
          dataUrl: mask,
          strength: 1,
        },
      ]
    : [];

  return {
    ...generationConfig,
    prompt: trimmedPrompt,
    recipeId: null,
    recipeParams: null,
    ...(mask ? { outputMimeType: 'image/png' as const } : {}),
    googleImageOptions: generationConfig.googleImageOptions?.thinkingLevel
      ? { thinkingLevel: generationConfig.googleImageOptions.thinkingLevel }
      : undefined,
    batchCount: 1,
    attachments: maskAttachments,
  };
}

function formatGenerationDuration(durationMs: number) {
  return (durationMs / 1000).toFixed(1);
}

function reportGenerationError({
  error,
  addToast,
  log,
}: {
  error: unknown;
  addToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  log: (msg: string) => void;
}) {
  const message = error instanceof Error ? error.message : String(error);
  addToast(message, 'error');
  log(`Generation Error: ${message}`);
}

function buildFailedGenerationExecutionOutcome(error: unknown): GenerationExecutionOutcome {
  return {
    status: 'failed',
    message: error instanceof Error ? error.message : String(error),
  };
}

function handleNonCompletedGenerationOutcome({
  outcome,
  addToast,
  log,
}: {
  outcome: LocalGenerationLifecycleOutcome;
  addToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  log: (msg: string) => void;
}) {
  if (outcome.status === 'needs_review' || outcome.status === 'disconnected') {
    addToast(outcome.message, 'info');
    log(`Generation requires attention: ${outcome.message}`);
    return true;
  }
  if (outcome.status === 'cancelled') {
    addToast(t('generation.cancelled'), 'info');
    log(`Generation cancelled: ${outcome.message}`);
    return true;
  }

  if (outcome.status === 'failed') {
    addToast(outcome.message, 'error');
    log(`Generation Error: ${outcome.message}`);
    return true;
  }

  return false;
}

function isCompletedGenerationOutcome(
  outcome: LocalGenerationLifecycleOutcome,
): outcome is Extract<LocalGenerationLifecycleOutcome, { status: 'completed' | 'partial' }> {
  return outcome.status === 'completed' || outcome.status === 'partial';
}

interface UseGenerationPipelineProps {
  generationConfig: ImageGenerationConfig;
  activeWorkspaceId: string;
  appendLocalGenerationResult?: (
    result: LocalGenerationRunResult,
    options?: { maxPerWorkspace?: number },
  ) => void;
  addToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  log: (msg: string) => void;
  activeRecipe: RecipeId;
  openModal: (img: GeneratedImageWithConfig) => void;
  setIsInteractingWithToolbar: (val: boolean) => void;
}

/** Why a run failed, with its batch when Studio had already made the jobs. */
export interface GenerationFailure {
  message: string;
  batchId: string | null;
}

export interface ActiveGenerationRun {
  id: number;
  config: ImageGenerationConfig;
  startedAt: number;
  /** The jobs that Studio made for this run. Before that it may still ask or refuse. */
  jobIds: readonly string[];
  batchId: string | null;
  workspaceId: string;
}

/** What the user set, by value: Studio rebuilds the draft object without changing it. */
function draftKey(config: ImageGenerationConfig) {
  return JSON.stringify({ ...config, attachments: config.attachments.map(({ id }) => id) });
}

export function removeActiveGenerationRun(runs: ActiveGenerationRun[], runId: number) {
  return runs.filter((run) => run.id !== runId);
}

export function getCurrentActiveGenerationRun(runs: ActiveGenerationRun[]) {
  return runs.at(-1) ?? null;
}

export const useGenerationPipeline = ({
  generationConfig,
  activeWorkspaceId,
  appendLocalGenerationResult,
  addToast,
  log,
  activeRecipe,
  openModal,
  setIsInteractingWithToolbar,
}: UseGenerationPipelineProps) => {
  const [activeRuns, setActiveRuns] = useState<ActiveGenerationRun[]>([]);
  // Create shows why the last run failed until the draft changes or another run starts.
  const [failure, setFailure] = useState<(GenerationFailure & { draft: string }) | null>(null);
  // Dispatch order owns the notice, even if an older batch is accepted or finishes later.
  const [panelRuns, setPanelRuns] = useState<
    Record<
      string,
      {
        runId: number;
        failure?: { batchId: string; message: string };
      }
    >
  >({});
  const dismissPanelFailure = useCallback((panel: string) => {
    setPanelRuns((runs) => {
      const next = { ...runs };
      delete next[panel];
      return next;
    });
  }, []);
  const nextRunIdRef = useRef(0);
  const generationConfigRef = useLatestRef(generationConfig);
  const activeWorkspaceIdRef = useLatestRef(activeWorkspaceId);
  const appendLocalGenerationResultRef = useLatestRef(appendLocalGenerationResult);
  const addToastRef = useLatestRef(addToast);
  const logRef = useLatestRef(log);
  const activeRecipeRef = useLatestRef(activeRecipe);
  const openModalRef = useLatestRef(openModal);
  const setIsInteractingWithToolbarRef = useLatestRef(setIsInteractingWithToolbar);
  const activeRun = getCurrentActiveGenerationRun(activeRuns);
  const isGenerating = activeRuns.length > 0;
  const activeGenerationConfig = activeRun?.config ?? null;
  const generationStartTime = activeRun?.startedAt ?? null;

  const beginRun = useCallback((configToUse: ImageGenerationConfig, workspaceId: string) => {
    const run = {
      id: ++nextRunIdRef.current,
      config: configToUse,
      startedAt: Date.now(),
      jobIds: [],
      batchId: null,
      workspaceId,
    };
    setActiveRuns((runs) => [...runs, run]);
    setFailure(null);
    return run.id;
  }, []);

  const acceptRun = useCallback((runId: number, job: StudioJob) => {
    setActiveRuns((runs) =>
      runs.map((run) =>
        run.id === runId
          ? { ...run, jobIds: [...run.jobIds, job.id], batchId: job.batchId ?? run.batchId }
          : run,
      ),
    );
  }, []);

  const finishRun = useCallback((runId: number) => {
    setActiveRuns((runs) => removeActiveGenerationRun(runs, runId));
  }, []);

  const executeGeneration = useCallback(
    async (
      configOverrides: Partial<ImageGenerationConfig>,
      options: GenerationOptions,
    ): Promise<GenerationExecutionOutcome> => {
      const configToUse = resolveActiveRecipeGenerationConfig(
        { ...generationConfigRef.current, ...configOverrides },
        activeRecipeRef.current,
      );
      let runDraft = draftKey(generationConfigRef.current);
      // Generate saves the last typed words as it starts; they belong to this run too.
      setTimeout(() => {
        runDraft = draftKey(generationConfigRef.current);
      }, 0);
      const workspaceId = resolveGenerationWorkspaceId(
        activeWorkspaceIdRef.current,
        options.workspaceId,
      );
      const runId = beginRun(configToUse, workspaceId);
      const panel = options.workflowPanel;
      if (panel) setPanelRuns((runs) => ({ ...runs, [panel]: { runId } }));
      const recordPanelFailure = (batchId: string, message: string) => {
        if (!panel) return;
        setPanelRuns((runs) =>
          runs[panel]?.runId === runId
            ? { ...runs, [panel]: { runId, failure: { batchId, message } } }
            : runs,
        );
      };
      // A failure belongs to the draft and the run it came from: a stale run
      // finishing after a newer one started must not overwrite Create's notice.
      const recordFailure = (message: string) => {
        if (panel) {
          if (runBatchId) recordPanelFailure(runBatchId, message);
          return;
        }
        if (runId !== nextRunIdRef.current) return;
        setFailure({ message, batchId: runBatchId, draft: runDraft });
      };
      let runBatchId: string | null = null;

      try {
        // Validate Recipe Requirements
        const requirement = getGenerationRequirement({
          ...configToUse,
          referenceCount: configToUse.attachments.length,
        });
        if (requirement) throw new Error(requirement.message);

        const outcome = await runLocalGeneration({
          config: configToUse,
          workspaceId,
          providerId: options.providerId,
          expectedProviderApprovalId: options.expectedProviderApprovalId,
          signal: options.signal,
          onJobCreated: (job) => {
            runBatchId = job.batchId ?? runBatchId;
            acceptRun(runId, job);
            options.onJobCreated?.(job);
          },
          onProgress: logRef.current,
        });

        if (
          handleNonCompletedGenerationOutcome({
            outcome,
            addToast: addToastRef.current,
            log: logRef.current,
          })
        ) {
          if (outcome.status === 'needs_review' || outcome.status === 'disconnected') {
            return { status: outcome.status, message: outcome.message };
          }
          if (outcome.status === 'cancelled') {
            return { status: 'cancelled', message: outcome.message };
          }

          if (outcome.status === 'failed') {
            recordFailure(outcome.message);
            return { status: 'failed', message: outcome.message };
          }
        }

        if (!isCompletedGenerationOutcome(outcome)) {
          return { status: 'failed', message: t('generation.noOutcome') };
        }

        const result = outcome.result;
        const { batchId, generatedCount, images } = result;

        if (outcome.status === 'partial' && result.batch?.counts.failed) {
          recordPanelFailure(
            batchId,
            t('library.batch.failedCount', { count: result.batch.counts.failed }),
          );
        }
        appendLocalGenerationResultRef.current?.(result);

        if (images.length > 0 && !options.preventModal) {
          const resultImage = {
            ...images[0],
            config: configToUse,
          } as GeneratedImageWithConfig;
          openModalRef.current(resultImage);
          setIsInteractingWithToolbarRef.current(false);
        }

        const duration = formatGenerationDuration(outcome.durationMs);
        logRef.current(
          `Generated local result: ${batchId} (${generatedCount} asset(s)) in ${duration}s`,
        );
        if (!options.suppressSuccessToast || outcome.status === 'partial')
          addToastRef.current(
            outcome.status === 'partial'
              ? result.batch
                ? t('generation.partialCounts', {
                    count: generatedCount,
                    failed: result.batch.counts.failed,
                    cancelled: result.batch.counts.cancelled,
                    review: result.batch.counts.needs_review,
                  })
                : t('generation.partialNoCounts', { count: generatedCount })
              : t('generation.complete', { count: generatedCount, duration }),
            outcome.status === 'partial' ? 'info' : 'success',
          );
        return { status: outcome.status };
      } catch (error) {
        reportGenerationError({
          error,
          addToast: addToastRef.current,
          log: logRef.current,
        });
        recordFailure(error instanceof Error ? error.message : String(error));
        return buildFailedGenerationExecutionOutcome(error);
      } finally {
        finishRun(runId);
      }
    },
    [
      generationConfigRef,
      activeWorkspaceIdRef,
      activeRecipeRef,
      appendLocalGenerationResultRef,
      addToastRef,
      logRef,
      openModalRef,
      setIsInteractingWithToolbarRef,
      beginRun,
      acceptRun,
      finishRun,
    ],
  );

  const executeEdit = useCallback(
    async (
      original: Attachment,
      mask: string,
      prompt: string,
      provider: GenerationProviderSelection,
    ) => {
      const configToUse = buildEditGenerationConfig({
        generationConfig: generationConfigRef.current,
        original,
        mask,
        prompt,
      });

      const workspaceId = activeWorkspaceIdRef.current;
      const runId = beginRun(configToUse, workspaceId);

      try {
        const outcome = await runLocalGeneration({
          ...provider,
          workspaceId,
          config: configToUse,
          inputImage: {
            src: original.dataUrl,
            prompt: configToUse.prompt,
            name: original.name,
            localPath: original.localPath,
            catalogImageId: original.catalogImageId,
          },
          onJobCreated: (job) => acceptRun(runId, job),
        });

        if (
          handleNonCompletedGenerationOutcome({
            outcome,
            addToast: addToastRef.current,
            log: logRef.current,
          })
        ) {
          return;
        }

        if (!isCompletedGenerationOutcome(outcome)) {
          return;
        }

        const result = outcome.result;
        const { batchId, generatedCount } = result;

        appendLocalGenerationResultRef.current?.(result, { maxPerWorkspace: 20 });

        const duration = formatGenerationDuration(outcome.durationMs);
        logRef.current(
          `Generated edit result: ${batchId} (${generatedCount} asset(s)) in ${duration}s`,
        );
        addToastRef.current(
          outcome.status === 'partial' ? t('generation.editPartial') : t('generation.editComplete'),
          outcome.status === 'partial' ? 'info' : 'success',
        );
      } catch (error) {
        reportGenerationError({
          error,
          addToast: addToastRef.current,
          log: logRef.current,
        });
      } finally {
        finishRun(runId);
      }
    },
    [
      generationConfigRef,
      activeWorkspaceIdRef,
      appendLocalGenerationResultRef,
      addToastRef,
      logRef,
      beginRun,
      acceptRun,
      finishRun,
    ],
  );

  return {
    isGenerating,
    hasAcceptedRun: activeRuns.some((run) => run.jobIds.length > 0),
    activeRun,
    panelRuns,
    dismissPanelFailure,
    generationFailure: failure && failure.draft === draftKey(generationConfig) ? failure : null,
    activeGenerationConfig,
    generationStartTime,
    executeGeneration,
    executeEdit,
  };
};
