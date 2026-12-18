import { isManagedGenerationAssetPath } from './managedAssetPolicy';
import { captureWorkflowOutput } from './outputDestination';
import { toPublicAssetUrl } from './library';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { authoringSharp } from './sharpAuthoringAdapter';
import {
  createAnimationSequenceContract,
  createAnimationSequenceFramePlan,
  isAnimationSequenceFrameAwaitingJob,
  listAnimationSequenceFrameJobIds,
  type AnimationSequenceBlockedReason,
  type AnimationSequenceExportRecord,
  type AnimationSequenceFramePromptResponse,
  type AnimationSequenceFrameState,
  type AnimationSequenceQaReport,
  type AnimationSequenceRun,
  type AnimationSequenceRunPaths,
  type AttachAnimationSequenceFrameRequest,
  type CreateAnimationSequenceRunRequest,
  type ExportAnimationSequenceGifRequest,
} from '../../../packages/shared/src/animationSequenceContracts';
import type { GenerationTaskSpec } from '../../../packages/shared/src/generationContracts';
import type { JobLibraryContext, CatalogImage, Job } from '../../../packages/shared/src/types';
import { encodeGif, type GifRgbaFrame } from './animationGifEncoder';
import { resolveLibraryPathFromRoot } from './library';
import { isPathInside } from './pathContainment';
import {
  createRunLock,
  fileExists,
  listRunRecords,
  readRunRecord,
  safeSegment,
  writeJson,
} from './runFolderStore';
import { getJob as getStoredJob } from './db/jobs';
import type { WorkflowRunDispatchIssue } from './workflowRunReconciler';

export interface AnimationSequenceService {
  listRuns(): Promise<AnimationSequenceRun[]>;
  getRun(runId: string): Promise<AnimationSequenceRun | null>;
  createRun(input: CreateAnimationSequenceRunRequest): Promise<AnimationSequenceRun>;
  readFramePrompt(
    runId: string,
    frameId: string,
  ): Promise<AnimationSequenceFramePromptResponse | null>;
  /** Manual Attach of a user-chosen image. */
  attachFrame(
    runId: string,
    input: AttachAnimationSequenceFrameRequest,
  ): Promise<AnimationSequenceRun | null>;
  /** Rejects a frame job whose run or frame does not exist. */
  validateDispatch(
    spec: GenerationTaskSpec,
    workspaceId?: string,
  ): Promise<WorkflowRunDispatchIssue | null>;
  /** Links accepted frame jobs to their frames before a worker can start them. */
  recordDispatch(jobs: Job[]): Promise<void>;
  /** Folds a settled or requeued frame job into its run. True when the run changed. */
  settleJob(job: Job): Promise<boolean>;
  /** Re-reads every linked job of one run and settles what finished. */
  reconcileRun(runId: string): Promise<AnimationSequenceRun | null>;
  /** Startup repair: links unrecorded recoverable jobs and settles finished ones. */
  recoverRuns(recoverableJobs: Job[]): Promise<void>;
  exportGif(
    runId: string,
    input?: ExportAnimationSequenceGifRequest,
  ): Promise<{
    run: AnimationSequenceRun;
    export: AnimationSequenceExportRecord;
  } | null>;
  runQa(runId: string): Promise<AnimationSequenceRun | null>;
}

export interface CreateAnimationSequenceServiceOptions {
  readLibraryDir: () => string;
  allocateOutputGeneration?: (ownerKey: string) => number;
  readOutputContext?: (workspaceId?: string) => JobLibraryContext;
  getCatalogImage?: (imageId: string) => CatalogImage | null;
  /** Stored job reads for reconciliation. Defaults to the Studio database. */
  getJob?: (jobId: string) => Job | null;
  createId?: () => string;
  now?: () => string;
}

function createRunPaths(libraryDir: string, runId: string): AnimationSequenceRunPaths {
  const runDir = resolveLibraryPathFromRoot(libraryDir, 'state', 'animation-sequence', runId);
  return {
    runDir,
    requestPath: path.join(runDir, 'animation-request.json'),
    statusPath: path.join(runDir, 'animation-sequence-run.json'),
    framePlanPath: path.join(runDir, 'frame-plan.json'),
    promptsDir: path.join(runDir, 'prompts'),
    referencesDir: path.join(runDir, 'references'),
    rawDir: path.join(runDir, 'raw'),
    framesDir: path.join(runDir, 'frames'),
    exportsDir: path.join(runDir, 'exports'),
    gifPath: path.join(runDir, 'exports', 'animation.gif'),
    qaReportPath: path.join(runDir, 'qa', 'report.json'),
  };
}

function toPublicRunAssetUrl(libraryDir: string, filePath: string) {
  const relative = path.relative(libraryDir, filePath).replaceAll(path.sep, '/');
  return `/library/${encodeURIComponent(relative).replaceAll('%2F', '/')}`;
}

async function ensureRunDirs(paths: AnimationSequenceRunPaths) {
  await Promise.all([
    mkdir(paths.runDir, { recursive: true }),
    mkdir(paths.promptsDir, { recursive: true }),
    mkdir(paths.referencesDir, { recursive: true }),
    mkdir(paths.rawDir, { recursive: true }),
    mkdir(paths.framesDir, { recursive: true }),
    mkdir(paths.exportsDir, { recursive: true }),
    mkdir(path.dirname(paths.qaReportPath), { recursive: true }),
  ]);
}

async function fileSize(filePath: string | null | undefined) {
  if (!filePath) return null;
  try {
    const result = await stat(filePath);
    return result.size;
  } catch {
    return null;
  }
}

function createFrameStates(
  run: Pick<AnimationSequenceRun, 'framePlan' | 'paths'>,
  timestamp: string,
) {
  return run.framePlan.frames.map<AnimationSequenceFrameState>((frame) => ({
    id: frame.id,
    index: frame.index,
    ordinal: frame.ordinal,
    status: 'prompt_ready',
    promptPath: path.join(run.paths.promptsDir, `${frame.id}.txt`),
    rawPath: null,
    framePath: null,
    catalogImageId: null,
    jobId: null,
    dispatch: null,
    width: null,
    height: null,
    blocked: null,
    updatedAt: timestamp,
  }));
}

function resolveRunStatus(run: AnimationSequenceRun): AnimationSequenceRun['status'] {
  if (run.frames.some((frame) => frame.status === 'blocked')) return 'blocked';
  if (run.qa?.ok) return 'qa_passed';
  if (run.frames.length > 0 && run.frames.every((frame) => frame.status === 'generated')) {
    if (run.exports.some((item) => item.format === 'gif')) return 'exported';
    return 'ready_for_review';
  }
  if (run.frames.some((frame) => frame.status === 'generating')) return 'generating';
  if (run.frames.some((frame) => frame.status === 'correcting')) return 'correcting';
  if (run.frames.some((frame) => frame.status === 'generated')) return 'waiting_for_frame';
  return 'planned';
}

function invalidateGifExport(run: AnimationSequenceRun) {
  run.exports = run.exports.filter((item) => item.format !== 'gif');
  run.qa = null;
}

interface FrameDispatchTarget {
  runId: string;
  frameId?: string;
  frameIndex?: number;
  correctionMode: boolean;
}

/** Frame jobs carry their run and frame in the Animation Frame Handoff recipe params. */
function readDispatchTarget(
  spec: GenerationTaskSpec | null | undefined,
): FrameDispatchTarget | null {
  if (spec?.recipeId !== 'animation-sequence' || Object.hasOwn(spec.metadata ?? {}, 'extensionRun'))
    return null;
  const params = spec?.recipeParams ?? {};
  const runId = typeof params.runId === 'string' ? params.runId.trim() : '';
  if (!runId) return null;
  return {
    runId,
    frameId: typeof params.frameId === 'string' ? params.frameId : undefined,
    frameIndex: typeof params.frameIndex === 'number' ? params.frameIndex : undefined,
    correctionMode: params.correctionMode === true,
  };
}

function groupJobsByRun(jobs: Job[]) {
  const groups = new Map<string, Job[]>();
  for (const job of jobs) {
    const runId = readDispatchTarget(job.sourceSpec)?.runId;
    if (runId) groups.set(runId, [...(groups.get(runId) ?? []), job]);
  }
  return groups;
}

const PENDING_JOB_STATUSES = new Set<Job['status']>(['queued', 'running']);

function readJobCatalogImageId(job: Job | null) {
  return job?.status === 'completed' ? (job.finalization?.catalogId ?? null) : null;
}

/** A job that may still attach an image to its frame. */
function canJobLand(job: Job | null) {
  return Boolean(job && (PENDING_JOB_STATUSES.has(job.status) || readJobCatalogImageId(job)));
}

/** Blocked frames whose jobs may still land stay linked, so a retried job can attach. */
function needsReconcile(frame: AnimationSequenceFrameState) {
  return (
    listAnimationSequenceFrameJobIds(frame).length > 0 &&
    (isAnimationSequenceFrameAwaitingJob(frame) || frame.status === 'blocked')
  );
}

function markFrameAwaiting(
  frame: AnimationSequenceFrameState,
  correctionMode: boolean,
  timestamp: string,
) {
  // A correction keeps the current image as its preview until the result lands.
  frame.status = correctionMode ? 'correcting' : 'generating';
  frame.blocked = null;
  frame.updatedAt = timestamp;
}

function blockedReason(
  reasonKind: AnimationSequenceBlockedReason['reasonKind'],
  userMessage: string,
  suggestion: string,
): AnimationSequenceBlockedReason {
  return { status: 'blocked', reasonKind, userMessage, suggestion };
}

const RETRY_SUGGESTION = 'Select Retry to queue this frame again.';

/** Why a settled job produced no frame image. */
function describeUnfinishedJob(job: Job | null) {
  if (!job) return blockedReason('unknown', 'The frame job no longer exists.', RETRY_SUGGESTION);
  if (job.status === 'failed') {
    return blockedReason(
      'runner_failed',
      job.error ? `The frame job failed: ${job.error}` : 'The frame job failed.',
      RETRY_SUGGESTION,
    );
  }
  if (job.status === 'cancelled') {
    return blockedReason('runner_failed', 'The frame job was cancelled.', RETRY_SUGGESTION);
  }
  if (job.status === 'needs_review') {
    return blockedReason(
      'no_image_returned',
      'The frame job needs review: the provider did not confirm an image.',
      'Resolve the job in Queue, then select Sync. Or select Retry to queue the frame again.',
    );
  }
  return blockedReason(
    'no_image_returned',
    'The frame job completed, but its image is not in the Catalog.',
    RETRY_SUGGESTION,
  );
}

function resolveFrame(
  run: AnimationSequenceRun,
  input: Pick<AttachAnimationSequenceFrameRequest, 'frameId' | 'frameIndex'>,
) {
  const requestedId = input.frameId?.trim();
  const requestedIndex =
    typeof input.frameIndex === 'number' && Number.isFinite(input.frameIndex)
      ? Math.round(input.frameIndex)
      : null;
  return (
    run.frames.find((frame) => frame.id === requestedId) ??
    run.frames.find((frame) => frame.index === requestedIndex) ??
    null
  );
}

function resolveSourcePath({
  input,
  workspaceId,
  getCatalogImage,
  libraryDir,
  libraryContext,
}: {
  input: AttachAnimationSequenceFrameRequest;
  workspaceId?: string;
  getCatalogImage?: (imageId: string) => CatalogImage | null;
  libraryDir: string;
  libraryContext?: JobLibraryContext;
}) {
  const catalogImageId = input.catalogImageId?.trim();
  if (catalogImageId && getCatalogImage) {
    const image = getCatalogImage(catalogImageId);
    if (
      image?.filePath &&
      !image.isDeleted &&
      (!workspaceId || (image.workspaceId ?? 'default') === workspaceId) &&
      (isPathInside(libraryDir, image.filePath) ||
        (libraryContext && isManagedGenerationAssetPath(image.filePath, libraryContext)))
    ) {
      return { sourcePath: image.filePath, catalogImageId: image.id };
    }
    return { sourcePath: null, catalogImageId };
  }

  const sourcePath = input.sourcePath?.trim();
  if (sourcePath && isPathInside(libraryDir, sourcePath)) {
    return { sourcePath, catalogImageId: catalogImageId || null };
  }

  return { sourcePath: null, catalogImageId: catalogImageId || null };
}

export function createAnimationSequenceService({
  readLibraryDir,
  allocateOutputGeneration,
  readOutputContext,
  getCatalogImage,
  getJob = (jobId) => getStoredJob(jobId),
  createId = randomUUID,
  now = () => new Date().toISOString(),
}: CreateAnimationSequenceServiceOptions): AnimationSequenceService {
  const withRunLock = createRunLock();

  async function saveRun(run: AnimationSequenceRun) {
    const updated = {
      ...run,
      status: resolveRunStatus(run),
      updatedAt: now(),
    };
    await writeJson(updated.paths.statusPath, updated);
    return updated;
  }

  async function getRun(runId: string) {
    const stored = await readRunRecord<AnimationSequenceRun>(
      readLibraryDir(),
      'animation-sequence',
      safeSegment(runId),
      'animation-sequence-run.json',
    );
    if (!stored) return null;
    const { record: run, rebasePath, runDir, statusPath } = stored;
    return {
      ...run,
      paths: {
        runDir,
        statusPath,
        outputContext: run.paths.outputContext
          ? { ...run.paths.outputContext, rootPath: rebasePath(run.paths.outputContext.rootPath) }
          : undefined,
        requestPath: rebasePath(run.paths.requestPath),
        framePlanPath: rebasePath(run.paths.framePlanPath),
        promptsDir: rebasePath(run.paths.promptsDir),
        referencesDir: rebasePath(run.paths.referencesDir),
        rawDir: rebasePath(run.paths.rawDir),
        framesDir: rebasePath(run.paths.framesDir),
        exportsDir: rebasePath(run.paths.exportsDir),
        gifPath: rebasePath(run.paths.gifPath),
        qaReportPath: rebasePath(run.paths.qaReportPath),
      },
      frames: run.frames.map((frame) => ({
        ...frame,
        promptPath: rebasePath(frame.promptPath),
        rawPath: rebasePath(frame.rawPath),
        framePath: rebasePath(frame.framePath),
      })),
      exports: run.exports.map((item) => ({ ...item, path: rebasePath(item.path) })),
    };
  }

  /** Copies a managed source image into the frame. The frame blocks when it is missing or off-size. */
  async function applyFrameSource(
    run: AnimationSequenceRun,
    frame: AnimationSequenceFrameState,
    input: Pick<AttachAnimationSequenceFrameRequest, 'catalogImageId' | 'sourcePath'>,
    options: { detachJobs?: boolean } = {},
  ) {
    const timestamp = now();
    const { sourcePath, catalogImageId } = resolveSourcePath({
      input,
      workspaceId: run.workspaceId,
      getCatalogImage,
      libraryDir: readLibraryDir(),
      libraryContext: readOutputContext?.(run.workspaceId),
    });

    if (options.detachJobs) {
      frame.dispatch = null;
      frame.jobId = null;
    }

    if (!sourcePath || !(await fileExists(sourcePath))) {
      frame.status = 'blocked';
      frame.blocked = {
        status: 'blocked',
        reasonKind: 'source_missing',
        userMessage: 'No managed source image was available for this frame.',
        suggestion: 'Generate or import the frame image into the Studio Library, then attach it.',
      };
      frame.updatedAt = timestamp;
      return;
    }

    const rawPath = path.join(run.paths.rawDir, `${frame.id}${path.extname(sourcePath) || '.png'}`);
    const framePath = path.join(run.paths.framesDir, `${frame.id}.png`);
    await copyFile(sourcePath, rawPath);
    const metadata = await authoringSharp(sourcePath).metadata();
    const { width: contractWidth, height: contractHeight } = run.contract.dimensions;
    const exactSize = metadata.width === contractWidth && metadata.height === contractHeight;
    // Providers may return the run's aspect at another resolution. A uniform scale keeps every
    // pixel of the frame; nothing is cropped or stretched. A different aspect still blocks.
    const sameAspect =
      Boolean(metadata.width && metadata.height) &&
      Math.abs(metadata.width! / metadata.height! - contractWidth / contractHeight) <=
        (contractWidth / contractHeight) * 0.01;
    const hasAlpha = metadata.hasAlpha === true;
    const hasTransparency = hasAlpha && !(await authoringSharp(sourcePath).stats()).isOpaque;
    if (!exactSize && !sameAspect) {
      frame.status = 'blocked';
      frame.rawPath = rawPath;
      frame.framePath = null;
      frame.catalogImageId = catalogImageId;
      frame.width = metadata.width ?? null;
      frame.height = metadata.height ?? null;
      frame.blocked = {
        status: 'blocked',
        reasonKind: 'geometry_mismatch',
        userMessage: `This frame is ${metadata.width ?? 0}×${metadata.height ?? 0}. The contract is ${run.contract.dimensions.width}×${run.contract.dimensions.height}.`,
        suggestion:
          'Select Retry to generate the frame at the run aspect ratio. This workflow does not crop or stretch frames.',
      };
      frame.updatedAt = timestamp;
      return;
    }

    frame.warning =
      !hasTransparency && run.contract.background === 'transparent'
        ? 'Transparent output was requested, but this frame is opaque. The original frame is preserved.'
        : null;
    const source = exactSize
      ? authoringSharp(sourcePath)
      : authoringSharp(sourcePath).resize(contractWidth, contractHeight, {
          fit: 'fill',
          kernel: 'lanczos3',
        });
    if (run.contract.background === 'solid') {
      await source.flatten({ background: run.contract.matteColor }).png().toFile(framePath);
    } else {
      await source.png().toFile(framePath);
    }
    const info = await authoringSharp(framePath).metadata();

    frame.status = 'generated';
    frame.rawPath = rawPath;
    frame.framePath = framePath;
    frame.catalogImageId = catalogImageId;
    frame.width = info.width ?? null;
    frame.height = info.height ?? null;
    frame.blocked = null;
    frame.updatedAt = timestamp;
  }

  /**
   * Every read-modify-write of one run record runs alone, so concurrent writers cannot drop
   * updates. The run is saved only when the edit reports a change.
   */
  function updateRun(runId: string, edit: (run: AnimationSequenceRun) => Promise<boolean>) {
    return withRunLock(runId, async () => {
      const run = await getRun(runId);
      if (!run) return null;
      if (!(await edit(run))) return { run, changed: false };
      invalidateGifExport(run);
      return { run: await saveRun(run), changed: true };
    });
  }

  /** A new job set replaces the frame's dispatch. Recorded jobs only reopen a blocked frame. */
  function recordFrameDispatch(run: AnimationSequenceRun, jobs: Job[]) {
    const jobsByFrame = new Map<AnimationSequenceFrameState, Job[]>();
    for (const job of jobs) {
      if (run.workspaceId && run.workspaceId !== (job.workspaceId ?? 'default')) continue;
      const target = readDispatchTarget(job.sourceSpec);
      const frame = target ? resolveFrame(run, target) : null;
      if (frame) jobsByFrame.set(frame, [...(jobsByFrame.get(frame) ?? []), job]);
    }
    const timestamp = now();
    let changed = false;
    for (const [frame, frameJobs] of jobsByFrame) {
      const correctionMode = readDispatchTarget(frameJobs[0]!.sourceSpec)?.correctionMode === true;
      const recordedJobIds = new Set(listAnimationSequenceFrameJobIds(frame));
      if (frameJobs.every((job) => recordedJobIds.has(job.id))) {
        if (frame.status !== 'blocked') continue;
      } else {
        frame.dispatch = { jobIds: frameJobs.map((job) => job.id), dispatchedAt: timestamp };
        frame.jobId = frameJobs[0]!.id;
      }
      markFrameAwaiting(frame, correctionMode, timestamp);
      changed = true;
    }
    return changed;
  }

  /**
   * Folds one job of the frame's current dispatch into the frame. The first sibling with an
   * image wins; failures block the frame only when no sibling can still land.
   */
  async function settleFrameJob(
    run: AnimationSequenceRun,
    frame: AnimationSequenceFrameState,
    jobId: string,
    job: Job | null,
  ) {
    const jobIds = listAnimationSequenceFrameJobIds(frame);
    if (!jobIds.includes(jobId)) return false;
    if (job && run.workspaceId && run.workspaceId !== (job.workspaceId ?? 'default')) return false;
    // Manual Sync reads by id, outside the reconciler's ownership routing.
    // A pre-dispatch frame may carry only a recorded job id, without a source spec.
    if (job && (job.sourceSpec || frame.dispatch)) {
      const target = readDispatchTarget(job.sourceSpec);
      if (target?.runId !== run.id || resolveFrame(run, target) !== frame) return false;
    }
    if (job && PENDING_JOB_STATUSES.has(job.status)) {
      if (frame.status !== 'blocked') return false;
      markFrameAwaiting(frame, readDispatchTarget(job.sourceSpec)?.correctionMode === true, now());
      return true;
    }
    if (frame.status === 'generated') return false;
    const catalogImageId = readJobCatalogImageId(job);
    if (catalogImageId) {
      if (frame.status === 'blocked' && frame.catalogImageId === catalogImageId) return false;
      await applyFrameSource(run, frame, { catalogImageId });
      return true;
    }
    if (!isAnimationSequenceFrameAwaitingJob(frame)) return false;
    if (
      jobIds.some((siblingId) => {
        if (siblingId === jobId) return false;
        const sibling = getJob(siblingId);
        const target = readDispatchTarget(sibling?.sourceSpec);
        return (
          (!run.workspaceId || run.workspaceId === (sibling?.workspaceId ?? 'default')) &&
          target?.runId === run.id &&
          resolveFrame(run, target) === frame &&
          canJobLand(sibling)
        );
      })
    ) {
      return false;
    }
    frame.status = 'blocked';
    frame.blocked = describeUnfinishedJob(job);
    frame.updatedAt = now();
    return true;
  }

  function reconcileRun(runId: string, recoverableJobs: Job[] = []) {
    return updateRun(runId, async (run) => {
      const recordedJobsByFrame = new Map(
        run.frames.map((frame) => [frame, new Set(listAnimationSequenceFrameJobIds(frame))]),
      );
      let changed = recordFrameDispatch(
        run,
        recoverableJobs.filter((job) => {
          const target = readDispatchTarget(job.sourceSpec);
          const frame = target ? resolveFrame(run, target) : null;
          return frame && !recordedJobsByFrame.get(frame)?.has(job.id);
        }),
      );
      for (const frame of run.frames) {
        if (!needsReconcile(frame)) continue;
        for (const jobId of listAnimationSequenceFrameJobIds(frame)) {
          // Siblings settle in dispatch order, so the first finished image wins.
          if (await settleFrameJob(run, frame, jobId, getJob(jobId))) changed = true;
        }
      }
      return changed;
    });
  }

  const service: AnimationSequenceService = {
    listRuns() {
      return listRunRecords(readLibraryDir(), 'animation-sequence', getRun);
    },
    getRun,
    async createRun(input) {
      const runId = safeSegment(`anim-${createId()}`);
      const timestamp = now();
      const paths = createRunPaths(readLibraryDir(), runId);
      const outputContext = readOutputContext?.(input.workspaceId) ?? {
        libraryId: '',
        rootPath: readLibraryDir(),
      };
      const outputInput = {
        jobId: runId,
        recipeId: 'animation-sequence',
        createdAt: new Date(timestamp),
        extension: '.gif',
      };
      paths.gifPath = captureWorkflowOutput(outputContext, outputInput, allocateOutputGeneration);
      paths.exportsDir = path.dirname(paths.gifPath);
      paths.outputContext = outputContext.output ?? outputContext;
      const contract = createAnimationSequenceContract(input);
      const framePlan = createAnimationSequenceFramePlan(contract);
      const run: AnimationSequenceRun = {
        id: runId,
        workspaceId: input.workspaceId ?? 'default',
        title: input.title?.trim() || `${contract.frameCount}-frame animation`,
        status: 'planned',
        createdAt: timestamp,
        updatedAt: timestamp,
        contract,
        framePlan,
        paths,
        frames: [],
        exports: [],
        qa: null,
      };
      run.frames = createFrameStates(run, timestamp);

      await ensureRunDirs(paths);
      await writeJson(paths.requestPath, {
        version: 1,
        prompt: contract.prompt,
        contract,
      });
      await writeJson(paths.framePlanPath, framePlan);
      await Promise.all(
        framePlan.frames.map((frame) =>
          writeFile(path.join(paths.promptsDir, `${frame.id}.txt`), frame.prompt, 'utf8'),
        ),
      );
      return saveRun(run);
    },
    async readFramePrompt(runId, frameId) {
      const run = await getRun(runId);
      if (!run) return null;
      const frame = run.frames.find((item) => item.id === frameId);
      if (!frame) return null;
      const prompt = await readFile(frame.promptPath, 'utf8').catch(() => null);
      if (prompt === null) return null;
      return { frameId: frame.id, prompt, promptPath: frame.promptPath };
    },
    async attachFrame(runId, input) {
      const result = await updateRun(runId, async (run) => {
        const frame = resolveFrame(run, input);
        if (!frame) return false;
        await applyFrameSource(run, frame, input, { detachJobs: true });
        return true;
      });
      return result?.changed ? result.run : null;
    },
    async validateDispatch(spec, workspaceId) {
      if (spec.recipeParams?.runItemId !== undefined || spec.recipeParams?.dispatchId !== undefined)
        return {
          code: 'workflow_unavailable',
          message: 'This dispatch belongs to a workflow extension. Reopen the workflow.',
        };
      const target = readDispatchTarget(spec);
      if (!target) return null;
      const run = await getRun(target.runId);
      if (!run || (workspaceId && run.workspaceId && workspaceId !== run.workspaceId)) {
        return {
          code: 'animation_sequence_run_not_found',
          message: `Animation Sequence run ${target.runId} does not exist. Select an existing run, then queue the frame again.`,
        };
      }
      if (!resolveFrame(run, target)) {
        return {
          code: 'animation_sequence_frame_not_found',
          message: `Animation Sequence run ${run.id} has no frame ${target.frameId ?? target.frameIndex ?? '(missing)'}.`,
        };
      }
      return null;
    },
    async recordDispatch(jobs) {
      await Promise.all(
        [...groupJobsByRun(jobs)].map(([runId, runJobs]) =>
          updateRun(runId, async (run) => recordFrameDispatch(run, runJobs)),
        ),
      );
    },
    async settleJob(job) {
      const target = readDispatchTarget(job.sourceSpec);
      if (!target) return false;
      const result = await updateRun(target.runId, async (run) => {
        const frame = resolveFrame(run, target);
        return frame ? settleFrameJob(run, frame, job.id, job) : false;
      });
      return result?.changed ?? false;
    },
    async reconcileRun(runId) {
      return (await reconcileRun(runId))?.run ?? null;
    },
    async recoverRuns(recoverableJobs) {
      const recoverableByRun = groupJobsByRun(recoverableJobs);
      const runs = await service.listRuns();
      const results = await Promise.allSettled(
        runs
          .filter((run) => recoverableByRun.has(run.id) || run.frames.some(needsReconcile))
          .map((run) => reconcileRun(run.id, recoverableByRun.get(run.id))),
      );
      const failure = results.find(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      if (failure) throw failure.reason;
    },
    async exportGif(runId, input = {}) {
      const run = await getRun(runId);
      if (!run) return null;
      const frames = run.frames.toSorted((a, b) => a.index - b.index);
      const missingResults = await Promise.all(
        frames.map((frame) =>
          frame.framePath ? fileExists(frame.framePath) : Promise.resolve(false),
        ),
      );
      const missingFrameIds = frames
        .filter((frame, index) => frame.status !== 'generated' || !missingResults[index])
        .map((frame) => frame.id);

      if (missingFrameIds.length > 0) {
        if (!input.force) {
          throw new Error(
            `Cannot export GIF until every frame is generated: ${missingFrameIds.join(', ')}`,
          );
        }
      }

      const fps = Math.min(30, Math.max(1, Math.round(input.fps ?? run.contract.fps)));
      const delayCentiseconds = Math.max(1, Math.round(100 / fps));
      const gifFrames = (
        await Promise.all(
          frames.map(async (frame): Promise<GifRgbaFrame | null> => {
            if (!frame.framePath || frame.status !== 'generated') return null;
            const metadata = await authoringSharp(frame.framePath).metadata();
            if (
              metadata.width !== run.contract.dimensions.width ||
              metadata.height !== run.contract.dimensions.height
            ) {
              return null;
            }
            const data = await authoringSharp(frame.framePath).ensureAlpha().raw().toBuffer();
            const expectedBytes =
              run.contract.dimensions.width * run.contract.dimensions.height * 4;
            if (data.length !== expectedBytes) return null;
            return { rgba: data, delayCentiseconds };
          }),
        )
      ).filter((frame): frame is GifRgbaFrame => frame !== null);
      if (gifFrames.length === 0) {
        throw new Error('Cannot export GIF without a frame at the contract size.');
      }

      const buffer = encodeGif({
        width: run.contract.dimensions.width,
        height: run.contract.dimensions.height,
        frames: gifFrames,
        loop: input.loop ?? run.contract.cyclic,
        matteColor: run.contract.matteColor,
        transparent: run.contract.background !== 'solid',
      });
      await mkdir(run.paths.exportsDir, { recursive: true });
      await writeFile(run.paths.gifPath, buffer);

      const record: AnimationSequenceExportRecord = {
        format: 'gif',
        path: run.paths.gifPath,
        publicUrl: run.paths.outputContext
          ? toPublicAssetUrl(run.paths.gifPath, run.paths.outputContext)
          : toPublicRunAssetUrl(readLibraryDir(), run.paths.gifPath),
        frameCount: gifFrames.length,
        fps,
        loop: input.loop ?? run.contract.cyclic,
        fileSizeBytes: await fileSize(run.paths.gifPath),
        createdAt: now(),
      };
      run.exports = [...run.exports.filter((item) => item.format !== 'gif'), record];
      run.qa = null;
      const updated = await saveRun(run);
      return { run: updated, export: record };
    },
    async runQa(runId) {
      const run = await getRun(runId);
      if (!run) return null;
      const issues: string[] = [];
      const frameChecks = await Promise.all(
        run.frames.map(async (frame) => ({
          frame,
          exists: await fileExists(frame.framePath),
        })),
      );

      for (const { frame, exists } of frameChecks) {
        if (frame.status !== 'generated' || !exists) {
          issues.push(`${frame.id} has no generated frame file.`);
        }
        if (
          frame.width !== null &&
          frame.height !== null &&
          (frame.width !== run.contract.dimensions.width ||
            frame.height !== run.contract.dimensions.height)
        ) {
          issues.push(`${frame.id} dimensions do not match the run contract.`);
        }
      }
      const gifExport = run.exports.find((item) => item.format === 'gif') ?? null;
      if (!gifExport || !(await fileExists(run.paths.gifPath))) {
        issues.push('GIF export is missing or stale.');
      }

      const report: AnimationSequenceQaReport = {
        ok: issues.length === 0,
        checkedAt: now(),
        issues,
        summary:
          issues.length === 0
            ? 'All frames are present at the contract dimensions and GIF export exists.'
            : 'Animation sequence has missing frame or export issues.',
      };
      run.qa = report;
      await writeJson(run.paths.qaReportPath, report);
      return saveRun(run);
    },
  };

  // Every read-modify-write of one run record runs alone, so concurrent writers cannot drop updates.
  return {
    ...service,
    exportGif: (runId, input) => withRunLock(runId, () => service.exportGif(runId, input)),
    runQa: (runId) => withRunLock(runId, () => service.runQa(runId)),
  };
}
