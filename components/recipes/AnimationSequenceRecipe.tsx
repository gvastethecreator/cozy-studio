import { Field, FieldLabel } from '@/components/ui/field';
import { RatioPicker } from '../RatioPicker';
import { ratioOptions } from '../../utils/imageGenSizing';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { projectGenerationBackgroundParams } from '../../lib/generationBackground';
import { CozyLoader as Loader2 } from '../CozyMascot';
import {
  RecipeControls,
  useWorkflowPrompt,
  RecipePrimaryAction,
  RecipeOptionsPanel,
} from './RecipeWorkbenchContext';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { needLine, useProviderRunNeed, WorkflowStatusLine } from './dock/WorkflowStatusLine';
import { SettingsInfo } from '../settings/SettingsLayout';
import React from 'react';
import { AnimationFramePreview } from './AnimationFramePreview';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconCheck as Check,
  IconDownloadFilled as Download,
  IconGif as Gif,
  IconPlayerPlayFilled as Play,
  IconRefresh as RefreshCw,
  IconSparklesFilled as Sparkles,
} from '@tabler/icons-react';
import {
  ANIMATION_SEQUENCE_MAX_REQUEST_IMAGES,
  createAnimationSequenceContract,
  createAnimationSequenceFramePlan,
  isAnimationSequenceFrameAwaitingJob,
  listAnimationSequenceFrameJobIds,
  type AnimationSequenceFramePlanItem,
  type AnimationSequenceFrameState,
  type AnimationSequenceRunView as AnimationSequenceRun,
} from '../../packages/shared/src/animationSequenceContracts';
import type { Job as StudioJob } from '../../packages/shared/src/types';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../../types';
import { createAnimationFrameHandoff } from '../../lib/animationFrameHandoff';
import { materializeCatalogEntryImageWithConfig } from '../../lib/studioCatalogImageAdapter';
import { getCatalogImageDetail } from '../../services/studio-api/catalog';
import { getStudioJobStatus } from '../../services/studio-api/jobs';
import { createStudioEventStream } from '../../services/studioEventSource';
import { hasRecipeIdentity } from '../../lib/recipeIdentity';
import {
  isAnimationSequenceFramePromptCurrent,
  resolveAnimationSequenceFrameSelection,
  type LoadedAnimationSequenceFramePrompt,
} from '../../lib/animationSequenceFrameSelection';
import { getRecipeModuleUiModel } from './recipeModuleUi';
import {
  attachAnimationSequenceFrame,
  createAnimationSequenceRun,
  exportAnimationSequenceGif,
  getAnimationSequenceFramePrompt,
  getAnimationSequenceGifUrl,
  getAnimationSequenceRun,
  listAnimationSequenceRuns,
  reconcileAnimationSequenceRun,
  runAnimationSequenceQa,
} from '../../services/studio-api/animationSequences';
import { useBoundedNumberInput } from './animationSequenceNumberInput';
import { t, useT, type TranslationKey } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';

interface AnimationSequenceRecipeProps {
  workspaceId?: string;
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: {
      preventModal?: boolean;
      useCurrentAttachments?: boolean;
    },
  ) => void;
  isGenerating: boolean;
  images?: GeneratedImageWithConfig[];
  onSelectImage?: (image: GeneratedImageWithConfig) => void;
}

const { defaults: ANIMATION_DEFAULTS } = getRecipeModuleUiModel('animation-sequence');
const EMPTY_IMAGES: GeneratedImageWithConfig[] = [];

const STATUS_LABELS: Record<AnimationSequenceRun['status'], TranslationKey> = {
  draft: 'recipe.animation.status.draft',
  planned: 'recipe.animation.status.planned',
  generating: 'recipe.animation.status.generating',
  waiting_for_frame: 'recipe.animation.status.waiting',
  ready_for_review: 'recipe.animation.status.ready',
  correcting: 'recipe.animation.status.correcting',
  exported: 'recipe.animation.status.exported',
  qa_passed: 'recipe.animation.status.checkPassed',
  blocked: 'recipe.animation.status.blocked',
};

const FRAME_STATUS_LABELS: Record<AnimationSequenceFrameState['status'], TranslationKey> = {
  planned: 'recipe.animation.status.planned',
  prompt_ready: 'recipe.animation.status.promptReady',
  generating: 'recipe.animation.status.generating',
  generated: 'recipe.animation.status.generated',
  correcting: 'recipe.animation.status.correcting',
  blocked: 'recipe.animation.status.blocked',
};

const FRAME_STRATEGY_LABELS: Record<AnimationSequenceFramePlanItem['strategy'], TranslationKey> = {
  anchor: 'recipe.animation.strategy.keyframe',
  recursive_inbetween: 'recipe.animation.strategy.inBetween',
  sequential_followup: 'recipe.animation.strategy.followUp',
};

const JOB_STATUS_LABELS: Record<string, TranslationKey> = {
  queued: 'recipe.animation.job.queued',
  running: 'recipe.animation.job.running',
  needs_review: 'recipe.animation.job.needsReview',
  completed: 'recipe.animation.job.completed',
  failed: 'recipe.animation.job.failed',
  cancelled: 'recipe.animation.job.cancelled',
  unavailable: 'recipe.animation.job.unavailable',
};

function getJobStatusLabel(status: string | undefined) {
  if (status === undefined) return t('recipe.animation.job.checking');
  const key = JOB_STATUS_LABELS[status];
  return key ? t(key) : status;
}

function getParams(recipeParams: ImageGenerationConfig['recipeParams']) {
  return {
    ...ANIMATION_DEFAULTS,
    ...(recipeParams ?? {}),
  };
}

function getFrameTone(frame: Pick<AnimationSequenceFrameState, 'status'> | null | undefined) {
  if (!frame)
    return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-muted)]';
  if (frame.status === 'blocked')
    return 'border-[color:var(--wb-danger)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)] ';
  if (frame.status === 'generated') {
    return 'border-[color:var(--wb-success)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] ';
  }
  if (frame.status === 'generating' || frame.status === 'correcting') {
    return 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] ';
  }
  return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)]';
}

function getRunTone(status: AnimationSequenceRun['status'] | null | undefined) {
  if (status === 'blocked')
    return 'border-[color:var(--wb-danger)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)] ';
  if (status === 'qa_passed')
    return 'border-[color:var(--wb-success)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] ';
  if (status === 'exported' || status === 'ready_for_review') {
    return 'border-[color:color-mix(in_srgb,var(--wb-warning)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)] text-[color:var(--wb-warning)] ';
  }
  return 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] ';
}

function frameMatchesRun(image: GeneratedImageWithConfig, runId: string, frameId: string) {
  if (!hasRecipeIdentity(image.config, 'animation-sequence')) return false;
  const params = image.config.recipeParams ?? {};
  return params.runId === runId && params.frameId === frameId;
}

/** A Catalog image made for the frame other than the attached one, such as a later variant. */
function findAttachableFrameImage(
  images: GeneratedImageWithConfig[],
  runId: string,
  frame: Pick<AnimationSequenceFrameState, 'id' | 'catalogImageId'>,
) {
  return (
    images.find(
      (image) => image.id !== frame.catalogImageId && frameMatchesRun(image, runId, frame.id),
    ) ?? null
  );
}

type FrameJobStatus = StudioJob['status'] | 'unavailable';

/** Status of frame jobs still awaited: one read per job set, then job events. No polling. */
function useFrameJobStatuses(jobIds: string[]) {
  const key = [...new Set(jobIds)].sort().join(',');
  const [snapshot, setSnapshot] = React.useState<{
    key: string;
    jobs: Record<string, FrameJobStatus>;
  }>({ key: '', jobs: {} });
  React.useEffect(() => {
    if (!key) return;
    const ids = new Set(key.split(','));
    let cancelled = false;
    // Events are newer than the first read, so the read only fills statuses not seen yet.
    const merge = (entries: Array<readonly [string, FrameJobStatus]>, fromEvent: boolean) => {
      if (cancelled) return;
      setSnapshot((current) => {
        const jobs = current.key === key ? current.jobs : {};
        const next = Object.fromEntries(entries);
        return { key, jobs: fromEvent ? { ...jobs, ...next } : { ...next, ...jobs } };
      });
    };
    const stream = createStudioEventStream();
    const unsubscribe = stream.onJobUpdate('*', (job) => {
      if (ids.has(job.id)) merge([[job.id, job.status]], true);
    });
    void Promise.all(
      [...ids].map(async (id) => {
        try {
          return [id, (await getStudioJobStatus(id)).status] as const;
        } catch {
          return [id, 'unavailable'] as const;
        }
      }),
    ).then((entries) => merge(entries, false));
    return () => {
      cancelled = true;
      unsubscribe();
      stream.close();
    };
  }, [key]);
  return snapshot.key === key ? snapshot.jobs : {};
}

// Only generated frames (and frames correcting from a generated image) hold an accepted image.
function hasAcceptedFrameImage(
  frame: Pick<AnimationSequenceFrameState, 'catalogImageId' | 'status'>,
) {
  return (
    Boolean(frame.catalogImageId) && (frame.status === 'generated' || frame.status === 'correcting')
  );
}

/** The run's attached Catalog Entries are frame truth; the loaded catalog page is only a cache. */
function useFrameCatalogImages(catalogImageIds: string[], images: GeneratedImageWithConfig[]) {
  const [fetched, setFetched] = React.useState<Record<string, GeneratedImageWithConfig | null>>({});
  const loaded = React.useMemo(() => new Map(images.map((image) => [image.id, image])), [images]);
  const missingKey = [...new Set(catalogImageIds)]
    .filter((id) => !loaded.has(id) && !(id in fetched))
    .sort()
    .join('|');
  React.useEffect(() => {
    if (!missingKey) return;
    let cancelled = false;
    void Promise.all(
      missingKey.split('|').map(async (id) => {
        try {
          const entry = await getCatalogImageDetail(id);
          return [id, materializeCatalogEntryImageWithConfig(entry)] as const;
        } catch {
          return [id, null] as const;
        }
      }),
    ).then((entries) => {
      if (!cancelled) setFetched((current) => ({ ...current, ...Object.fromEntries(entries) }));
    });
    return () => {
      cancelled = true;
    };
  }, [missingKey]);
  // undefined while loading, null when the Catalog Entry is unavailable.
  return React.useCallback(
    (id: string | null | undefined) => (id ? (loaded.get(id) ?? fetched[id]) : null),
    [loaded, fetched],
  );
}

function getFrameDisplayLabel(ordinal: number) {
  return t('recipe.animation.frameLabel', { number: String(ordinal).padStart(2, '0') });
}

function getFrameDisplayStatus(
  frame: AnimationSequenceFramePlanItem,
  state: Pick<AnimationSequenceFrameState, 'status'> | null,
) {
  return t(state ? FRAME_STATUS_LABELS[state.status] : FRAME_STRATEGY_LABELS[frame.strategy]);
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const input = useBoundedNumberInput(value, min, max, onChange);
  return (
    <label className="grid min-w-0 gap-1.5">
      <span className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
        {label}
      </span>
      <Input
        type="number"
        min={min}
        max={max}
        {...input}
        className="h-9 w-full min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 text-sm font-bold text-[color:var(--wb-ink)] outline-none transition-colors focus-visible:outline-2 focus-visible:outline-[color:var(--wb-accent-ink)]"
      />
    </label>
  );
}

const ANIMATION_RATIOS = ratioOptions(['1:1', '16:9', '9:16', '4:3', '3:4']);

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <Field className="grid min-w-0 gap-1.5">
      <FieldLabel className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
        {label}
      </FieldLabel>
      <Select<string>
        modal={false}
        value={String(value)}
        onValueChange={(nextValue: string | null) => onChange(nextValue ?? '')}
        items={[
          ...[
            options.map((option) => ({
              value: String(option),
              label: recipeOptionLabel(String(option)),
            })),
          ]
            .flat()
            .filter((item) => item != null && typeof item === 'object'),
        ]}
      >
        <SelectTrigger className="h-9 w-full min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 text-xs font-bold tracking-normal text-[color:var(--wb-ink)] outline-none transition-colors focus-visible:outline-2 focus-visible:outline-[color:var(--wb-accent-ink)]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={String(option)}>
              {recipeOptionLabel(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function ToggleField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Button
      variant="ghost"
      type="button"
      onClick={() => onChange(!value)}
      aria-pressed={value}
      className={`flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-[var(--wb-radius)] border px-2 text-[length:var(--wbp-label)] font-semibold tracking-normal transition-colors ${
        value
          ? 'border-[color:var(--wb-line)] bg-accent-tint text-[color:var(--wb-ink)]'
          : 'border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-muted)]'
      }`}
    >
      {label}
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${value ? 'bg-[color:var(--wb-accent-ink)]' : 'bg-[color:var(--wb-line)]'}`}
      />
    </Button>
  );
}

function projectSequenceFrames(
  activeRun: AnimationSequenceRun | null,
  draftFramePlan: ReturnType<typeof createAnimationSequenceFramePlan>,
  selectedFrameId: string | null,
) {
  const framePlan = activeRun?.framePlan ?? draftFramePlan;
  const selectedFrameKey = resolveAnimationSequenceFrameSelection(
    selectedFrameId,
    framePlan.frames.map((frame) => frame.id),
  );
  const selectedFrame =
    activeRun?.frames.find((frame) => frame.id === selectedFrameKey) ??
    activeRun?.frames[0] ??
    null;
  const selectedPlanFrame =
    framePlan.frames.find((frame) => frame.id === selectedFrameKey) ?? framePlan.frames[0] ?? null;
  const generatedCount =
    activeRun?.frames.filter((frame) => frame.status === 'generated').length ?? 0;
  const keyframeIds = new Set(
    framePlan.frames.filter((frame) => frame.isKeyframe).map((frame) => frame.id),
  );
  const generatedKeyframeCount =
    activeRun?.frames.filter((frame) => keyframeIds.has(frame.id) && frame.status === 'generated')
      .length ?? 0;
  const nextFrameId = framePlan.generationOrder.find((frameId) => {
    const frame = activeRun?.frames.find((candidate) => candidate.id === frameId);
    return frame && frame.status !== 'generated' && !isAnimationSequenceFrameAwaitingJob(frame);
  });
  const gifExport = activeRun?.exports.find((item) => item.format === 'gif') ?? null;
  return {
    framePlan,
    selectedFrameKey,
    selectedFrame,
    selectedPlanFrame,
    generatedCount,
    keyframeIds,
    generatedKeyframeCount,
    nextFrameId,
    gifExport,
  };
}

function describeSharedReferences(
  contract: ReturnType<typeof createAnimationSequenceContract>,
  selectedPlanFrame: AnimationSequenceFramePlanItem | null,
  sharedReferenceCount: number,
) {
  const selectedFrameReferenceCount = selectedPlanFrame
    ? createAnimationFrameHandoff({
        contract: contract,
        frame: selectedPlanFrame,
      }).recipeParams.executableReferenceFrameIds.length
    : 0;
  // Frame references go first in the request; shared references fill what is left.
  const sentSharedReferenceCount = Math.min(
    sharedReferenceCount,
    Math.max(0, ANIMATION_SEQUENCE_MAX_REQUEST_IMAGES - selectedFrameReferenceCount),
  );
  if (sharedReferenceCount === 0) {
    return { text: t('recipe.animation.noSharedReferences'), dropped: false };
  }
  const frame = selectedPlanFrame?.id ?? t('recipe.animation.eachFrame');
  const frameReferences = t('recipe.animation.frameReferenceCount', {
    count: selectedFrameReferenceCount,
  });
  return sentSharedReferenceCount === sharedReferenceCount
    ? {
        text: t('recipe.animation.sharedReferencesSent', {
          frame,
          shared: t('recipe.animation.sharedReferenceCount', { count: sharedReferenceCount }),
          frameReferences,
        }),
        dropped: false,
      }
    : {
        text: t('recipe.animation.sharedReferencesDropped', {
          frame,
          sent: sentSharedReferenceCount,
          total: sharedReferenceCount,
          max: ANIMATION_SEQUENCE_MAX_REQUEST_IMAGES,
          frameReferences,
          dropped: sharedReferenceCount - sentSharedReferenceCount,
        }),
        dropped: true,
      };
}

function describeSequenceExecution(
  activeRun: AnimationSequenceRun | null,
  frameJobs: Record<string, FrameJobStatus>,
) {
  const executionLabel = activeRun?.frames.some((frame) =>
    listAnimationSequenceFrameJobIds(frame).some((jobId) =>
      ['queued', 'running'].includes(frameJobs[jobId]),
    ),
  )
    ? t('recipe.animation.generatingFrames')
    : activeRun?.frames.some(isAnimationSequenceFrameAwaitingJob)
      ? t('recipe.animation.reviewFrameResults')
      : t(activeRun ? STATUS_LABELS[activeRun.status] : STATUS_LABELS.draft);
  return executionLabel;
}

function useAnimationFramePrompt(
  activeRunId: string | null,
  resolvedSelectedFrameId: string | null,
  selectedPlanFrame: AnimationSequenceFramePlanItem | null,
) {
  const [promptLoadState, setPromptLoadState] = React.useState<{
    loadedPrompt: LoadedAnimationSequenceFramePrompt | null;
    isLoading: boolean;
    error: string | null;
  }>({ loadedPrompt: null, isLoading: false, error: null });
  const { loadedPrompt, isLoading: isPromptLoading, error: promptLoadError } = promptLoadState;
  const [promptReloadVersion, setPromptReloadVersion] = React.useState(0);
  const hasCurrentLoadedPrompt = isAnimationSequenceFramePromptCurrent({
    loadedPrompt,
    runId: activeRunId,
    frameId: resolvedSelectedFrameId,
  });
  const selectedPrompt = activeRunId
    ? hasCurrentLoadedPrompt
      ? (loadedPrompt?.prompt ?? '')
      : ''
    : (selectedPlanFrame?.prompt ?? '');
  const isSelectedPromptReady = Boolean(
    selectedPlanFrame && (!activeRunId || hasCurrentLoadedPrompt),
  );
  React.useEffect(() => {
    if (!activeRunId || !resolvedSelectedFrameId) {
      setPromptLoadState({ loadedPrompt: null, isLoading: false, error: null });
      return;
    }

    let cancelled = false;
    const runId = activeRunId;
    const frameId = resolvedSelectedFrameId;
    setPromptLoadState({ loadedPrompt: null, isLoading: true, error: null });
    void getAnimationSequenceFramePrompt(runId, frameId)
      .then((payload) => {
        if (!cancelled) {
          setPromptLoadState({
            loadedPrompt: { runId, frameId, prompt: payload.prompt },
            isLoading: false,
            error: null,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPromptLoadState({
            loadedPrompt: null,
            isLoading: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeRunId, promptReloadVersion, resolvedSelectedFrameId]);

  return {
    isPromptLoading,
    promptLoadError,
    selectedPrompt,
    isSelectedPromptReady,
    setPromptReloadVersion,
  };
}

function useAnimationSequenceRecipeController({
  workspaceId,
  config,
  updateConfig,
  onGenerate,
  isGenerating,
  images = EMPTY_IMAGES,
  onSelectImage,
}: AnimationSequenceRecipeProps) {
  useT();
  const params = React.useMemo(() => getParams(config.recipeParams), [config.recipeParams]);
  const prompt = config.prompt ?? '';
  useWorkflowPrompt({
    value: prompt,
    onChange: (value) => updateConfig('prompt', value),
    label: t('recipe.animation.motionPrompt'),
    placeholder: t('recipe.animation.motionPromptPlaceholder'),
  });
  const [runs, setRuns] = React.useState<AnimationSequenceRun[]>([]);
  const [isRunsLoading, setIsRunsLoading] = React.useState(true);
  const [runsLoadError, setRunsLoadError] = React.useState<string | null>(null);
  const [activeRun, setActiveRun] = React.useState<AnimationSequenceRun | null>(null);
  const [selectedFrameId, setSelectedFrameId] = React.useState<string | null>(null);
  const [isBusy, setIsBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const providerBlock = React.useContext(RecipeWorkbenchContext).generateBlock ?? null;

  const contract = React.useMemo(
    () =>
      createAnimationSequenceContract({
        ...params,
        ...projectGenerationBackgroundParams({
          ...config,
          recipeId: 'animation-sequence',
          recipeParams: params,
        }),
        imageSize: config.imageSize,
        prompt,
      }),
    [params, prompt, config],
  );
  const draftFramePlan = React.useMemo(
    () => createAnimationSequenceFramePlan(contract),
    [contract],
  );
  const {
    framePlan,
    selectedFrameKey,
    selectedFrame,
    selectedPlanFrame,
    generatedCount,
    keyframeIds,
    generatedKeyframeCount,
    nextFrameId,
    gifExport,
  } = projectSequenceFrames(activeRun, draftFramePlan, selectedFrameId);
  const activeRunId = activeRun?.id ?? null;
  const resolvedSelectedFrameId = selectedFrame?.id ?? null;
  const {
    isPromptLoading,
    promptLoadError,
    selectedPrompt,
    isSelectedPromptReady,
    setPromptReloadVersion,
  } = useAnimationFramePrompt(activeRunId, resolvedSelectedFrameId, selectedPlanFrame);
  const busy = isBusy || isGenerating;

  const refreshRuns = React.useCallback(async () => {
    setIsRunsLoading(true);
    setRunsLoadError(null);
    try {
      const payload = await listAnimationSequenceRuns();
      setRuns(payload.runs);
      setActiveRun((current) => {
        if (!current) return null;
        return payload.runs.find((run) => run.id === current.id) ?? current;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setRunsLoadError(message);
      throw err;
    } finally {
      setIsRunsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    updateConfig('recipeId', 'animation-sequence');
  }, [updateConfig]);

  React.useEffect(() => {
    let cancelled = false;
    setIsRunsLoading(true);
    setRunsLoadError(null);
    void listAnimationSequenceRuns()
      .then((payload) => {
        if (cancelled) return;
        setRuns(payload.runs);
      })
      .catch((err) => {
        if (!cancelled) setRunsLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setIsRunsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const awaitedJobIds =
    activeRun?.frames.flatMap((frame) =>
      isAnimationSequenceFrameAwaitingJob(frame) ? listAnimationSequenceFrameJobIds(frame) : [],
    ) ?? [];
  const frameJobs = useFrameJobStatuses(awaitedJobIds);
  const isFrameJobActive = (frame: AnimationSequenceRun['frames'][number]) =>
    isAnimationSequenceFrameAwaitingJob(frame) &&
    listAnimationSequenceFrameJobIds(frame).some((jobId) => {
      const status = frameJobs[jobId];
      return status === undefined || status === 'queued' || status === 'running';
    });
  const resolveFrameImage = useFrameCatalogImages(
    activeRun?.frames.flatMap((frame) => (frame.catalogImageId ? [frame.catalogImageId] : [])) ??
      [],
    images,
  );
  const applyRunUpdate = React.useCallback((run: AnimationSequenceRun) => {
    setActiveRun((current) => (current?.id === run.id ? run : current));
    setRuns((current) => current.map((item) => (item.id === run.id ? run : item)));
  }, []);
  // The backend settles frame jobs; the view refetches when it reports a change or reconnects.
  React.useEffect(() => {
    if (!activeRunId) return;
    const runId = activeRunId;
    let cancelled = false;
    const refetchRun = () => {
      void getAnimationSequenceRun(runId)
        .then((run) => {
          if (!cancelled) applyRunUpdate(run);
        })
        .catch(() => undefined);
    };
    const stream = createStudioEventStream();
    const unsubscribers = [
      stream.onWorkflowRunUpdated((payload) => {
        if (payload.recipeId === 'animation-sequence' && payload.runId === runId) refetchRun();
      }),
      stream.onConnectionChange((connected) => {
        if (connected) refetchRun();
      }),
      stream.onRevisionGap?.(refetchRun),
    ];
    return () => {
      cancelled = true;
      for (const unsubscribe of unsubscribers) unsubscribe?.();
      stream.close();
    };
  }, [activeRunId, applyRunUpdate]);
  const executionLabel = describeSequenceExecution(activeRun, frameJobs);
  // A frame whose job may still run cannot be queued again; that would spend twice.
  const isSelectedFrameJobActive = Boolean(selectedFrame && isFrameJobActive(selectedFrame));
  const selectedFrameImage = resolveFrameImage(selectedFrame?.catalogImageId);
  const selectedCatalogMatch =
    activeRun && selectedFrame
      ? findAttachableFrameImage(images, activeRun.id, selectedFrame)
      : null;
  const frameAssets = (activeRun?.frames ?? []).flatMap((frame) => {
    const image = resolveFrameImage(frame.catalogImageId);
    if (!image || !frame.catalogImageId) return [];
    // The selected frame is its own correction input; other frames must hold an accepted image.
    if (frame.id !== selectedFrame?.id && !hasAcceptedFrameImage(frame)) return [];
    return [{ frameId: frame.id, catalogId: frame.catalogImageId, sourceUrl: image.src }];
  });
  const sharedReferenceNote = describeSharedReferences(
    activeRun?.contract ?? contract,
    selectedPlanFrame,
    config.attachments.length,
  );

  const setParam = React.useCallback(
    (key: string, value: unknown) => {
      updateConfig('recipeId', 'animation-sequence');
      updateConfig('recipeParams', {
        ...params,
        [key]: value,
      });
    },
    [params, updateConfig],
  );

  const runAction = React.useCallback(
    async (action: () => Promise<AnimationSequenceRun | null | void>, success: string) => {
      setIsBusy(true);
      setError(null);
      setMessage(null);
      try {
        const result = await action();
        if (result) setActiveRun(result);
        await refreshRuns();
        setMessage(success);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsBusy(false);
      }
    },
    [refreshRuns],
  );

  const handleCreateRun = () =>
    void runAction(
      () =>
        createAnimationSequenceRun({
          workspaceId,
          title: prompt ? `${contract.frameCount}-frame ${contract.method} sequence` : undefined,
          prompt,
          identityAnchor: contract.identityAnchor,
          motionDriver: contract.motionDriver,
          frameCount: contract.frameCount,
          fps: contract.fps,
          aspectRatio: contract.aspectRatio,
          imageSize: contract.imageSize,
          method: contract.method,
          cyclic: contract.cyclic,
          pinEdges: contract.pinEdges,
          continuity: contract.continuity,
          styleLock: contract.styleLock,
          background: contract.background,
          matteColor: contract.matteColor,
          variantsPerFrame: contract.variantsPerFrame,
          outputFormats: ['gif'],
        }),
      t('recipe.animation.runPrepared'),
    );

  const generateFrame = (correctionMode: boolean) => {
    if (providerBlock) {
      setError(providerBlock);
      return;
    }
    if (!activeRun || !selectedPlanFrame || !isSelectedPromptReady || isSelectedFrameJobActive) {
      return;
    }
    if (
      selectedPlanFrame.index > 0 &&
      !activeRun.frames.some((frame) => frame.index === 0 && hasAcceptedFrameImage(frame))
    ) {
      setError(t('recipe.animation.attachFirstFrame'));
      return;
    }
    const handoff = createAnimationFrameHandoff({
      runId: activeRun.id,
      contract: activeRun.contract,
      frame: selectedPlanFrame,
      correctionMode,
      availableFrames: frameAssets,
    });
    if (!handoff.ready) {
      const isLoadingFrameImage = activeRun.frames.some(
        (frame) => frame.catalogImageId && resolveFrameImage(frame.catalogImageId) === undefined,
      );
      setError(
        isLoadingFrameImage ? t('recipe.animation.frameImagesLoading') : handoff.blockingReason,
      );
      return;
    }
    const frameAttachments = [
      ...handoff.assets.map((asset) => ({
        id: `${activeRun.id}-${asset.frameId}-${asset.role}`,
        name: asset.name,
        dataUrl: asset.sourceUrl,
        catalogImageId: asset.catalogId,
        sourceUrl: asset.sourceUrl,
        strength: 1,
      })),
      ...config.attachments,
    ]
      .filter(
        (attachment, index, attachments) =>
          attachments.findIndex((candidate) => candidate.id === attachment.id) === index,
      )
      .slice(0, ANIMATION_SEQUENCE_MAX_REQUEST_IMAGES);
    onGenerate(
      selectedPrompt || selectedPlanFrame.prompt,
      {
        recipeId: 'animation-sequence',
        outputBackground:
          activeRun.contract.background === 'transparent' ? 'transparent' : 'workflow',
        recipeParams: handoff.recipeParams,
        aspectRatio: activeRun.contract.aspectRatio,
        imageSize: activeRun.contract.imageSize,
        batchCount: handoff.outputCount,
        attachments: frameAttachments,
      },
      // The backend records the frame dispatch when it accepts the jobs.
      { preventModal: true },
    );
    setMessage(t('recipe.animation.frameQueued', { frame: selectedPlanFrame.id }));
  };

  const syncRun = () => {
    if (!activeRun) return;
    void runAction(
      () => reconcileAnimationSequenceRun(activeRun.id),
      t('recipe.animation.frameJobsSynced'),
    );
  };

  const attachSelectedGeneratedFrame = () => {
    if (!activeRun || !selectedFrame) return;
    const image = selectedCatalogMatch;
    if (!image) {
      setError(t('recipe.animation.noMatchingImage'));
      return;
    }
    void runAction(
      () =>
        attachAnimationSequenceFrame(activeRun.id, {
          frameId: selectedFrame.id,
          catalogImageId: image.id,
        }),
      t('recipe.animation.frameAttached'),
    );
  };

  const exportGif = () => {
    if (!activeRun) return;
    void runAction(async () => {
      const result = await exportAnimationSequenceGif(activeRun.id, {
        fps: activeRun.contract.fps,
        loop: activeRun.contract.cyclic,
      });
      return result.run;
    }, t('recipe.animation.gifExported'));
  };

  const runQa = () => {
    if (!activeRun) return;
    void runAction(() => runAnimationSequenceQa(activeRun.id), t('recipe.animation.checkFinished'));
  };

  return {
    selectedFrame,
    selectedPlanFrame,
    isPromptLoading,
    promptLoadError,
    activeRun,
    prompt,
    selectedPrompt,
    setPromptReloadVersion,
    generateFrame,
    isSelectedPromptReady,
    isSelectedFrameJobActive,
    busy,
    attachSelectedGeneratedFrame,
    selectedCatalogMatch,
    frameJobs,
    selectedFrameImage,
    onSelectImage,
    contract,
    updateConfig,
    params,
    setParam,
    sharedReferenceNote,
    handleCreateRun,
    isRunsLoading,
    runsLoadError,
    refreshRuns,
    runs,
    setActiveRun,
    setSelectedFrameId,
    syncRun,
    nextFrameId,
    exportGif,
    generatedCount,
    framePlan,
    resolveFrameImage,
    gifExport,
    selectedFrameKey,
    generatedKeyframeCount,
    keyframeIds,
    executionLabel,
    runQa,
    message,
    error,
    providerBlock,
  };
}

type AnimationSequenceRecipeViewModel = ReturnType<typeof useAnimationSequenceRecipeController>;

function AnimationSequenceRecipeView({
  selectedFrame,
  selectedPlanFrame,
  isPromptLoading,
  promptLoadError,
  activeRun,
  prompt,
  selectedPrompt,
  setPromptReloadVersion,
  generateFrame,
  isSelectedPromptReady,
  isSelectedFrameJobActive,
  busy,
  attachSelectedGeneratedFrame,
  selectedCatalogMatch,
  frameJobs,
  selectedFrameImage,
  onSelectImage,
  contract,
  updateConfig,
  params,
  setParam,
  sharedReferenceNote,
  handleCreateRun,
  isRunsLoading,
  runsLoadError,
  refreshRuns,
  runs,
  setActiveRun,
  setSelectedFrameId,
  syncRun,
  nextFrameId,
  exportGif,
  generatedCount,
  framePlan,
  resolveFrameImage,
  gifExport,
  selectedFrameKey,
  generatedKeyframeCount,
  keyframeIds,
  executionLabel,
  runQa,
  message,
  error,
  providerBlock,
}: AnimationSequenceRecipeViewModel) {
  return (
    <div className="studio-surface flex h-full min-h-0 min-w-0 flex-col bg-[color:var(--wb-panel)] text-[color:var(--wb-ink)]">
      <div data-animation-workbench="true" className="recipe-run-stage">
        <AnimationFrameDetails
          selectedFrame={selectedFrame}
          selectedPlanFrame={selectedPlanFrame}
          isPromptLoading={isPromptLoading}
          promptLoadError={promptLoadError}
          activeRun={activeRun}
          prompt={prompt}
          selectedPrompt={selectedPrompt}
          setPromptReloadVersion={setPromptReloadVersion}
          generateFrame={generateFrame}
          isSelectedPromptReady={isSelectedPromptReady}
          isSelectedFrameJobActive={isSelectedFrameJobActive}
          busy={busy}
          providerBlock={providerBlock}
          attachSelectedGeneratedFrame={attachSelectedGeneratedFrame}
          selectedCatalogMatch={selectedCatalogMatch}
          frameJobs={frameJobs}
          selectedFrameImage={selectedFrameImage}
          onSelectImage={onSelectImage}
        />
        <AnimationSequenceControls
          activeRun={activeRun}
          contract={contract}
          prompt={prompt}
          updateConfig={updateConfig}
          params={params}
          setParam={setParam}
          sharedReferenceNote={sharedReferenceNote}
          selectedFrame={selectedFrame}
          handleCreateRun={handleCreateRun}
          busy={busy}
          isRunsLoading={isRunsLoading}
          runsLoadError={runsLoadError}
          refreshRuns={refreshRuns}
          runs={runs}
          setActiveRun={setActiveRun}
        />

        <AnimationSequenceStage
          activeRun={activeRun}
          setActiveRun={setActiveRun}
          setSelectedFrameId={setSelectedFrameId}
          syncRun={syncRun}
          busy={busy}
          nextFrameId={nextFrameId}
          exportGif={exportGif}
          generatedCount={generatedCount}
          contract={contract}
          framePlan={framePlan}
          resolveFrameImage={resolveFrameImage}
          gifExport={gifExport}
          selectedFrameKey={selectedFrameKey}
          frameJobs={frameJobs}
          generatedKeyframeCount={generatedKeyframeCount}
          keyframeIds={keyframeIds}
          executionLabel={executionLabel}
          runQa={runQa}
          message={message}
          error={error}
        />
      </div>
    </div>
  );
}

export const AnimationSequenceRecipe: React.FC<AnimationSequenceRecipeProps> = (props) => {
  const view = useAnimationSequenceRecipeController(props);
  return <AnimationSequenceRecipeView {...view} />;
};

function AnimationFrameDetails({
  selectedFrame,
  selectedPlanFrame,
  isPromptLoading,
  promptLoadError,
  activeRun,
  prompt,
  selectedPrompt,
  setPromptReloadVersion,
  generateFrame,
  isSelectedPromptReady,
  isSelectedFrameJobActive,
  busy,
  providerBlock,
  attachSelectedGeneratedFrame,
  selectedCatalogMatch,
  frameJobs,
  selectedFrameImage,
  onSelectImage,
}: Pick<
  AnimationSequenceRecipeViewModel,
  | 'selectedFrame'
  | 'selectedPlanFrame'
  | 'isPromptLoading'
  | 'promptLoadError'
  | 'activeRun'
  | 'prompt'
  | 'selectedPrompt'
  | 'setPromptReloadVersion'
  | 'generateFrame'
  | 'isSelectedPromptReady'
  | 'isSelectedFrameJobActive'
  | 'busy'
  | 'providerBlock'
  | 'attachSelectedGeneratedFrame'
  | 'selectedCatalogMatch'
  | 'frameJobs'
  | 'selectedFrameImage'
  | 'onSelectImage'
>) {
  return (
    <RecipeOptionsPanel title={t('recipe.animation.frameDetails')}>
      <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] lg:col-span-2 xl:col-span-1 xl:min-h-0">
        <div className="border-b border-[color:var(--wb-line)] p-3">
          <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            {t('recipe.animation.selectedFrame')}
          </div>
          <h3 className="mt-1 truncate text-sm font-semibold text-[color:var(--wb-ink)]">
            {selectedFrame?.id ?? selectedPlanFrame?.id ?? t('recipe.animation.noFrame')}
          </h3>
        </div>

        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
          <Textarea
            aria-label={t('recipe.animation.framePrompt')}
            value={
              isPromptLoading
                ? t('recipe.animation.loadingPrompt')
                : promptLoadError
                  ? ''
                  : !activeRun && !prompt.trim()
                    ? t('recipe.animation.enterPromptHint')
                    : selectedPrompt
            }
            readOnly
            rows={12}
            aria-describedby={promptLoadError ? 'animation-frame-prompt-error' : undefined}
            className="w-full resize-none rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2 font-mono text-[11px] leading-relaxed text-[color:var(--wb-ink)] focus-visible:outline-2 focus-visible:outline-[color:var(--wb-accent-ink)]"
          />

          {promptLoadError ? (
            <div
              id="animation-frame-prompt-error"
              role="alert"
              className="mt-2 rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] p-2 text-xs text-[color:var(--wb-danger)] "
            >
              <div>{promptLoadError}</div>
              <Button
                variant="ghost"
                type="button"
                onClick={() => setPromptReloadVersion((version) => version + 1)}
                className="mt-2 h-8 rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] px-3 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-danger)] "
              >
                {t('recipe.animation.retryPrompt')}
              </Button>
            </div>
          ) : null}

          {selectedFrame?.blocked ? (
            <div
              role="status"
              className="mt-2 rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] p-2 text-xs text-[color:var(--wb-danger)] "
            >
              <div className="font-semibold">{selectedFrame.blocked.userMessage}</div>
              <div className="mt-1">{selectedFrame.blocked.suggestion}</div>
            </div>
          ) : null}

          <AnimationFrameActions
            generateFrame={generateFrame}
            activeRun={activeRun}
            selectedPlanFrame={selectedPlanFrame}
            isSelectedPromptReady={isSelectedPromptReady}
            isSelectedFrameJobActive={isSelectedFrameJobActive}
            busy={busy}
            providerBlock={providerBlock}
            selectedFrame={selectedFrame}
            attachSelectedGeneratedFrame={attachSelectedGeneratedFrame}
            selectedCatalogMatch={selectedCatalogMatch}
          />

          {activeRun && selectedFrame ? (
            <AnimationFrameJobStatus
              selectedFrame={selectedFrame}
              frameJobs={frameJobs}
              selectedFrameImage={selectedFrameImage}
              onSelectImage={onSelectImage}
            />
          ) : null}
        </div>
      </aside>
    </RecipeOptionsPanel>
  );
}

function AnimationSequenceControls({
  activeRun,
  contract,
  prompt,
  updateConfig,
  params,
  setParam,
  sharedReferenceNote,
  selectedFrame,
  handleCreateRun,
  busy,
  isRunsLoading,
  runsLoadError,
  refreshRuns,
  runs,
  setActiveRun,
}: Pick<
  AnimationSequenceRecipeViewModel,
  | 'activeRun'
  | 'contract'
  | 'prompt'
  | 'updateConfig'
  | 'params'
  | 'setParam'
  | 'sharedReferenceNote'
  | 'selectedFrame'
  | 'handleCreateRun'
  | 'busy'
  | 'isRunsLoading'
  | 'runsLoadError'
  | 'refreshRuns'
  | 'runs'
  | 'setActiveRun'
>) {
  const providerNeed = useProviderRunNeed();
  return (
    <RecipeControls>
      <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] xl:min-h-0">
        <details open={!activeRun} className="recipe-draft-settings">
          <summary>{t('recipe.animation.newSequenceSettings')}</summary>
          <div className="border-b border-[color:var(--wb-line)] p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-warning)] ">
                  {t('recipe.animation.newSequenceDraft')}
                </div>
                <h2 className="mt-1 truncate text-base font-semibold text-[color:var(--wb-ink)]">
                  {t('recipe.animation.frameSequence')}
                </h2>
                <p className="mt-1 truncate text-xs text-[color:var(--wb-muted)]">
                  {t('recipe.animation.sequenceSummary', {
                    frames: contract.frameCount,
                    fps: contract.fps,
                    width: contract.dimensions.width,
                    height: contract.dimensions.height,
                  })}
                </p>
              </div>
              <span
                role="img"
                aria-label={t('recipe.animation.transparencyHelp')}
                data-tooltip={t('recipe.animation.transparencyHelp')}
                className="grid size-10 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-warning)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)] text-[color:var(--wb-warning)] "
              >
                <Gif width={20} height={20} aria-hidden="true" />
              </span>
            </div>
          </div>

          <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
            <label className="mt-3 grid gap-1.5">
              <span className="flex items-center gap-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                {t('recipe.animation.identityAnchor')}
                <SettingsInfo
                  label={t('recipe.animation.identityAnchor')}
                  text={sharedReferenceNote.text}
                />
              </span>
              <Input
                value={
                  typeof params.identityAnchor === 'string'
                    ? params.identityAnchor
                    : contract.identityAnchor
                }
                onChange={(event) => setParam('identityAnchor', event.target.value)}
                placeholder={t('recipe.animation.identityAnchorPlaceholder')}
                className="h-9 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 text-xs text-[color:var(--wb-ink)] outline-none transition-colors focus-visible:outline-2 focus-visible:outline-[color:var(--wb-accent-ink)]"
              />
            </label>
            <label className="mt-2 grid gap-1.5">
              <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                {t('recipe.animation.motionDriver')}
              </span>
              <Input
                value={
                  typeof params.motionDriver === 'string'
                    ? params.motionDriver
                    : contract.motionDriver
                }
                onChange={(event) => setParam('motionDriver', event.target.value)}
                placeholder={t('recipe.animation.motionDriverPlaceholder')}
                className="h-9 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 text-xs text-[color:var(--wb-ink)] outline-none transition-colors focus-visible:outline-2 focus-visible:outline-[color:var(--wb-accent-ink)]"
              />
            </label>

            {/* Dropped references change the result, so that note stays on screen. */}
            {sharedReferenceNote.dropped ? (
              <p role="status" className="studio-warning-notice">
                {sharedReferenceNote.text}
              </p>
            ) : null}

            {selectedFrame?.warning && (
              <p role="status" className="studio-warning-notice">
                {selectedFrame.warning}
              </p>
            )}
            <div className="mt-3 grid min-w-0 grid-cols-2 gap-2">
              <NumberField
                label={t('recipe.animation.frames')}
                value={contract.frameCount}
                min={2}
                max={48}
                onChange={(value) => setParam('frameCount', value)}
              />
              <NumberField
                label={t('recipe.animation.fps')}
                value={contract.fps}
                min={1}
                max={30}
                onChange={(value) => setParam('fps', value)}
              />
              <Field className="grid min-w-0 gap-1.5">
                <FieldLabel className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                  {t('recipe.animation.aspectRatio')}
                </FieldLabel>
                <RatioPicker
                  value={contract.aspectRatio}
                  ratios={ANIMATION_RATIOS}
                  aria-label={t('recipe.animation.aspectRatioValue', {
                    ratio: contract.aspectRatio,
                  })}
                  className="h-9 w-full min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 text-[15px] font-bold text-[color:var(--wb-ink)]"
                  onValueChange={(value) => {
                    setParam('aspectRatio', value);
                    updateConfig('aspectRatio', value as ImageGenerationConfig['aspectRatio']);
                  }}
                />
              </Field>
              <SelectField
                label={t('recipe.animation.method')}
                value={contract.method}
                options={['recursive', 'sequential']}
                onChange={(value) => setParam('method', value)}
              />
              <SelectField
                label={t('recipe.animation.continuity')}
                value={contract.continuity}
                options={['loose', 'balanced', 'strict']}
                onChange={(value) => setParam('continuity', value)}
              />
              <fieldset
                aria-label={t('recipe.animation.exportBackground')}
                disabled={contract.background === 'transparent'}
                className="grid min-w-0 gap-1.5 disabled:opacity-50"
              >
                <SelectField
                  label={t('recipe.animation.backgroundFill')}
                  value={contract.background === 'solid' ? 'solid' : 'preserve'}
                  options={['preserve', 'solid']}
                  onChange={(value) => {
                    updateConfig('outputBackground', 'workflow');
                    setParam('background', value);
                  }}
                />
              </fieldset>
              <label className="grid min-w-0 gap-1.5">
                <span className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                  {t('recipe.animation.fillColor')}
                </span>
                <Input
                  type="color"
                  disabled={contract.background !== 'solid'}
                  aria-label={t('recipe.animation.solidBackgroundColor')}
                  value={contract.matteColor}
                  onChange={(event) => setParam('matteColor', event.target.value)}
                  className="h-9 w-full min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)]"
                />
              </label>
            </div>

            <div className="mt-3 grid min-w-0 grid-cols-2 gap-2">
              <ToggleField
                label={t('recipe.animation.loop')}
                value={contract.cyclic}
                onChange={(v) => setParam('cyclic', v)}
              />
              <ToggleField
                label={t('recipe.animation.lockStyle')}
                value={contract.styleLock}
                onChange={(v) => setParam('styleLock', v)}
              />
            </div>

            {!activeRun && (
              <RecipePrimaryAction execute={handleCreateRun} disabled={busy || !prompt.trim()}>
                <Button
                  type="button"
                  variant="default"
                  onClick={handleCreateRun}
                  disabled={busy || !prompt.trim()}
                  className="workflow-primary-button w-full min-w-0"
                >
                  {busy ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Sparkles width={13} height={13} />
                  )}
                  {t('recipe.animation.prepare')}
                </Button>
                {/* Preparing plans the frames and spends nothing; the provider is needed for the frames. */}
                {!prompt.trim() ? (
                  <WorkflowStatusLine
                    id="animation-prompt-requirement"
                    line={{ tone: 'is-waiting', text: t('recipe.animation.promptRequired') }}
                  />
                ) : providerNeed ? (
                  <WorkflowStatusLine line={needLine(providerNeed)} />
                ) : null}
              </RecipePrimaryAction>
            )}
          </div>
        </details>
        <AnimationRecentRuns
          activeRun={activeRun}
          isRunsLoading={isRunsLoading}
          runsLoadError={runsLoadError}
          refreshRuns={refreshRuns}
          runs={runs}
          setActiveRun={setActiveRun}
        />
      </aside>
    </RecipeControls>
  );
}

function AnimationSequenceStage({
  activeRun,
  setActiveRun,
  setSelectedFrameId,
  syncRun,
  busy,
  nextFrameId,
  exportGif,
  generatedCount,
  contract,
  framePlan,
  resolveFrameImage,
  gifExport,
  selectedFrameKey,
  frameJobs,
  generatedKeyframeCount,
  keyframeIds,
  executionLabel,
  runQa,
  message,
  error,
}: Pick<
  AnimationSequenceRecipeViewModel,
  | 'activeRun'
  | 'setActiveRun'
  | 'setSelectedFrameId'
  | 'syncRun'
  | 'busy'
  | 'nextFrameId'
  | 'exportGif'
  | 'generatedCount'
  | 'contract'
  | 'framePlan'
  | 'resolveFrameImage'
  | 'gifExport'
  | 'selectedFrameKey'
  | 'frameJobs'
  | 'generatedKeyframeCount'
  | 'keyframeIds'
  | 'executionLabel'
  | 'runQa'
  | 'message'
  | 'error'
>) {
  return (
    <div
      data-recipe-stage
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] xl:min-h-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--wb-line)] p-3">
        <div className="min-w-0">
          <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            {activeRun
              ? t('recipe.animation.selectedSequence')
              : t('recipe.animation.newSequenceDraft')}
          </div>
          <h3 className="truncate text-sm font-semibold text-[color:var(--wb-ink)]">
            {activeRun?.title ?? t('recipe.animation.draftPlan')}
          </h3>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setActiveRun(null);
              setSelectedFrameId(null);
            }}
          >
            {t('recipe.animation.newSequence')}
          </Button>
          <Button type="button" variant="secondary" onClick={syncRun} disabled={!activeRun || busy}>
            <RefreshCw width={13} height={13} />
            {t('recipe.animation.sync')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => nextFrameId && setSelectedFrameId(nextFrameId)}
            disabled={!activeRun || !nextFrameId || busy}
          >
            <Play width={13} height={13} />
            {t('recipe.animation.nextFrame')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={exportGif}
            disabled={!activeRun || generatedCount < (activeRun?.frames.length ?? 1) || busy}
          >
            <Download width={13} height={13} />
            {t('recipe.animation.exportGif')}
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] overflow-hidden">
        <AnimationFrameGrid
          activeRun={activeRun}
          contract={contract}
          framePlan={framePlan}
          resolveFrameImage={resolveFrameImage}
          gifExport={gifExport}
          selectedFrameKey={selectedFrameKey}
          frameJobs={frameJobs}
          setSelectedFrameId={setSelectedFrameId}
        />

        <AnimationSequenceStatus
          activeRun={activeRun}
          generatedKeyframeCount={generatedKeyframeCount}
          keyframeIds={keyframeIds}
          generatedCount={generatedCount}
          gifExport={gifExport}
          contract={contract}
          executionLabel={executionLabel}
          runQa={runQa}
          busy={busy}
          message={message}
          error={error}
        />
      </div>
    </div>
  );
}

function AnimationFrameActions({
  generateFrame,
  activeRun,
  selectedPlanFrame,
  isSelectedPromptReady,
  isSelectedFrameJobActive,
  busy,
  providerBlock,
  selectedFrame,
  attachSelectedGeneratedFrame,
  selectedCatalogMatch,
}: Pick<
  AnimationSequenceRecipeViewModel,
  | 'generateFrame'
  | 'activeRun'
  | 'selectedPlanFrame'
  | 'isSelectedPromptReady'
  | 'isSelectedFrameJobActive'
  | 'busy'
  | 'providerBlock'
  | 'selectedFrame'
  | 'attachSelectedGeneratedFrame'
  | 'selectedCatalogMatch'
>): React.ReactElement {
  const providerNeed = useProviderRunNeed();
  return (
    <div className="mt-3 grid min-w-0 gap-2">
      {providerNeed ? <WorkflowStatusLine line={needLine(providerNeed)} /> : null}
      <Button
        type="button"
        variant="default"
        onClick={() => generateFrame(false)}
        disabled={
          !activeRun ||
          !selectedPlanFrame ||
          !isSelectedPromptReady ||
          isSelectedFrameJobActive ||
          busy ||
          Boolean(providerBlock)
        }
      >
        <Play width={13} height={13} />
        {selectedFrame?.status === 'blocked'
          ? t('recipe.animation.retry')
          : t('recipe.animation.generate')}
      </Button>
      <Button
        type="button"
        variant="secondary"
        onClick={() => generateFrame(true)}
        disabled={
          !activeRun ||
          !selectedPlanFrame ||
          !isSelectedPromptReady ||
          isSelectedFrameJobActive ||
          busy ||
          Boolean(providerBlock)
        }
      >
        <Sparkles width={13} height={13} />
        {t('recipe.animation.correct')}
      </Button>
      <Button
        type="button"
        variant="secondary"
        onClick={attachSelectedGeneratedFrame}
        disabled={!selectedCatalogMatch || busy}
      >
        <RefreshCw width={13} height={13} />
        {t('recipe.animation.attach')}
      </Button>
    </div>
  );
}

function AnimationFrameJobStatus({
  selectedFrame,
  frameJobs,
  selectedFrameImage,
  onSelectImage,
}: Pick<
  AnimationSequenceRecipeViewModel,
  'selectedFrame' | 'frameJobs' | 'selectedFrameImage' | 'onSelectImage'
>): React.ReactElement | null {
  if (!selectedFrame) return null;
  return (
    <div className="mt-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-2 text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
      <div className="flex justify-between gap-2">
        <span>{t('recipe.animation.jobStatus')}</span>
        <span className="font-semibold text-[color:var(--wb-ink)]">
          {selectedFrame.jobId && isAnimationSequenceFrameAwaitingJob(selectedFrame)
            ? getJobStatusLabel(frameJobs[selectedFrame.jobId])
            : t(FRAME_STATUS_LABELS[selectedFrame.status])}
        </span>
      </div>
      <div className="mt-1 flex justify-between gap-2">
        <span>{t('recipe.animation.libraryImage')}</span>
        <span className="truncate font-mono text-[color:var(--wb-ink)]">
          {selectedFrame.catalogImageId ?? t('recipe.animation.none')}
        </span>
      </div>
      {selectedFrameImage && onSelectImage ? (
        <Button
          variant="ghost"
          type="button"
          onClick={() => onSelectImage(selectedFrameImage)}
          className="mt-2 h-8 w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]"
        >
          {t('recipe.animation.preview')}
        </Button>
      ) : null}
    </div>
  );
}

function AnimationFrameGrid({
  activeRun,
  contract,
  framePlan,
  resolveFrameImage,
  gifExport,
  selectedFrameKey,
  frameJobs,
  setSelectedFrameId,
}: Pick<
  AnimationSequenceRecipeViewModel,
  | 'activeRun'
  | 'contract'
  | 'framePlan'
  | 'resolveFrameImage'
  | 'gifExport'
  | 'selectedFrameKey'
  | 'frameJobs'
  | 'setSelectedFrameId'
>): React.ReactElement {
  return (
    <div className="custom-scrollbar overflow-y-auto p-3">
      <div
        className={
          activeRun?.frames.some((frame) => frame.catalogImageId)
            ? undefined
            : 'animation-draft-preview'
        }
      >
        <AnimationFramePreview
          key={activeRun?.id ?? 'draft'}
          fps={activeRun?.contract.fps ?? contract.fps}
          frames={framePlan.frames.map((frame) => {
            const catalogImageId = activeRun?.frames.find(
              (item) => item.id === frame.id,
            )?.catalogImageId;
            const image = resolveFrameImage(catalogImageId);
            return {
              id: frame.id,
              catalogImageId,
              src: image ? (image.preview ?? image.src) : undefined,
              unavailable: image === null,
            };
          })}
        />
      </div>
      {activeRun && gifExport ? (
        <a
          className="mb-3 inline-block text-xs underline"
          href={getAnimationSequenceGifUrl(activeRun.id)}
          download
        >
          {t('recipe.animation.downloadGif')}
        </a>
      ) : null}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(148px,1fr))] gap-2">
        {framePlan.frames.map((planFrame) => {
          const state = activeRun?.frames.find((frame) => frame.id === planFrame.id) ?? null;
          const generatedImage = resolveFrameImage(state?.catalogImageId);
          const selected = selectedFrameKey === planFrame.id;
          const frameLabel = getFrameDisplayLabel(planFrame.ordinal);
          const frameStatus =
            state && isAnimationSequenceFrameAwaitingJob(state)
              ? t('recipe.animation.frameJobPending', {
                  status: getJobStatusLabel(frameJobs[state.jobId!]),
                })
              : getFrameDisplayStatus(planFrame, state);
          const blockedNote = state?.blocked ? `: ${state.blocked.userMessage}` : '';
          return (
            <Button
              variant="ghost"
              key={planFrame.id}
              type="button"
              onClick={() => setSelectedFrameId(planFrame.id)}
              aria-label={t('recipe.animation.selectFrame', {
                frame: frameLabel,
                status: frameStatus,
                blocked: blockedNote,
              })}
              aria-pressed={selected}
              className={`group flex h-auto min-h-28 min-w-0 flex-col items-stretch justify-start whitespace-normal overflow-hidden p-0 rounded-[var(--wb-radius)] border text-left transition-colors ${
                selected ? 'border-[color:var(--wb-line)] bg-accent-tint' : getFrameTone(state)
              }`}
            >
              <div className="aspect-video bg-[color:var(--wb-well)]">
                {generatedImage ? (
                  <img
                    src={generatedImage.thumbnail ?? generatedImage.src}
                    alt={t('recipe.animation.generatedPreview', { frame: frameLabel })}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="grid h-full place-items-center text-[color:var(--wb-dim)]">
                    {state?.status === 'generated' ? (
                      <Check width={20} height={20} />
                    ) : (
                      <Play width={20} height={20} />
                    )}
                  </div>
                )}
              </div>
              <div className="p-2">
                <div className="font-mono text-[length:var(--wbp-label)] font-semibold">
                  {frameLabel}
                </div>
                <div className="mt-0.5 break-words text-[length:var(--wbp-label)] font-semibold tracking-normal">
                  <span className="block">{planFrame.semanticPhase}</span>
                  <span className="block">{frameStatus}</span>
                </div>
              </div>
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function AnimationSequenceStatus({
  activeRun,
  generatedKeyframeCount,
  keyframeIds,
  generatedCount,
  gifExport,
  contract,
  executionLabel,
  runQa,
  busy,
  message,
  error,
}: Pick<
  AnimationSequenceRecipeViewModel,
  | 'activeRun'
  | 'generatedKeyframeCount'
  | 'keyframeIds'
  | 'generatedCount'
  | 'gifExport'
  | 'contract'
  | 'executionLabel'
  | 'runQa'
  | 'busy'
  | 'message'
  | 'error'
>): React.ReactElement {
  return (
    <div className="border-t border-[color:var(--wb-line)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[length:var(--wbp-label)] font-normal tracking-normal text-[color:var(--wb-muted)]">
          <span className={activeRun ? 'text-[color:var(--wb-success)]' : ''}>
            {t('recipe.animation.stepPlan')}
          </span>
          <span
            className={
              generatedKeyframeCount === keyframeIds.size && activeRun
                ? 'text-[color:var(--wb-success)]'
                : ''
            }
          >
            {t('recipe.animation.stepKeyframes', {
              done: generatedKeyframeCount,
              total: keyframeIds.size,
            })}
          </span>
          <span
            className={
              activeRun && generatedCount === activeRun.frames.length
                ? 'text-[color:var(--wb-success)]'
                : ''
            }
          >
            {t('recipe.animation.stepInBetweens')}
          </span>
          <span className={gifExport ? 'text-[color:var(--wb-success)]' : ''}>
            {t('recipe.animation.stepExport')}
          </span>
          <span>
            {t('recipe.animation.framesDone', {
              done: generatedCount,
              total: activeRun?.frames.length ?? contract.frameCount,
            })}
          </span>
          <span>{executionLabel}</span>
          {activeRun?.qa ? (
            <span
              className={
                activeRun.qa.ok
                  ? 'text-[color:var(--wb-success)] '
                  : 'text-[color:var(--wb-danger)] '
              }
            >
              {activeRun.qa.ok
                ? t('recipe.animation.checkPassed')
                : t('recipe.animation.checkIssues')}
            </span>
          ) : null}
        </div>
        <Button type="button" variant="secondary" onClick={runQa} disabled={!activeRun || busy}>
          <Check width={13} height={13} />
          {t('recipe.animation.check')}
        </Button>
      </div>
      <AnimationActionFeedback message={message} error={error} />
    </div>
  );
}

function AnimationRecentRuns({
  activeRun,
  isRunsLoading,
  runsLoadError,
  refreshRuns,
  runs,
  setActiveRun,
}: Pick<
  AnimationSequenceRecipeViewModel,
  'activeRun' | 'isRunsLoading' | 'runsLoadError' | 'refreshRuns' | 'runs' | 'setActiveRun'
>) {
  return (
    <div className="p-3">
      <div className="mt-4">
        <div className="mb-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
          {t('recipe.animation.recentRuns')}
        </div>
        <div className="grid gap-2">
          {isRunsLoading ? (
            <div
              role="status"
              className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-3 py-4 text-xs text-[color:var(--wb-muted)]"
            >
              {t('recipe.animation.loadingRuns')}
            </div>
          ) : null}
          {!isRunsLoading && runsLoadError ? (
            <div
              role="alert"
              className="rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] p-3 text-xs text-[color:var(--wb-danger)] "
            >
              <div>{runsLoadError}</div>
              <Button
                variant="ghost"
                type="button"
                onClick={() => void refreshRuns().catch(() => {})}
                className="mt-2 h-8 rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] px-3 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-danger)] "
              >
                {t('recipe.animation.retry')}
              </Button>
            </div>
          ) : null}
          {!isRunsLoading && !runsLoadError && runs.length === 0 ? (
            <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] px-3 py-4 text-xs leading-relaxed text-[color:var(--wb-dim)]">
              {t('recipe.animation.noRuns')}
            </div>
          ) : null}
          {runs.map((run) => (
            <Button
              variant="ghost"
              key={run.id}
              type="button"
              onClick={() => setActiveRun(run)}
              aria-pressed={activeRun?.id === run.id}
              className={`w-full min-w-0 rounded-[var(--wb-radius)] border p-2 text-left transition-colors ${
                activeRun?.id === run.id
                  ? 'border-[color:color-mix(in_srgb,var(--wb-warning)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)]'
                  : 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)] hover:border-[color:var(--wb-border)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-[color:var(--wb-ink)]">
                  {run.title}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[length:var(--wbp-label)] font-semibold ${getRunTone(run.status)}`}
                >
                  {t(STATUS_LABELS[run.status])}
                </span>
              </div>
              <div className="mt-1 truncate font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                {run.id}
              </div>
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

function AnimationActionFeedback({
  message,
  error,
}: Pick<AnimationSequenceRecipeViewModel, 'message' | 'error'>) {
  if (!message && !error) return null;
  return (
    <div
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'polite'}
      className={`mt-2 flex items-center gap-2 rounded-[var(--wb-radius)] border px-2 py-1.5 text-xs ${
        error
          ? 'border-[color:var(--wb-danger)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)] '
          : 'border-[color:var(--wb-success)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] '
      }`}
    >
      {error ? <AlertTriangle width={14} height={14} /> : <Check width={14} height={14} />}
      <span className="min-w-0 break-words [overflow-wrap:anywhere]">{error ?? message}</span>
    </div>
  );
}
