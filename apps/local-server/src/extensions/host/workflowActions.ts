import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Job } from '../../../../../packages/shared/src';
import type { JobBatchStore } from '../../db/jobBatches';
import type { createPersistentJobIntake } from '../../persistentJobIntake';
import { ExtensionHostError, type ExtensionSupervisor } from './supervisor';
import { ownerOf, type RunOwner } from './workflowRuns';
import type { WorkflowOutputCapture } from './workflowOutputCapture';

export type RunAction = 'jobs.submit' | 'outputs.capture';
export interface RunActionServices {
  getJob: (id: string) => Job | null;
  intake: ReturnType<typeof createPersistentJobIntake>;
  batches: Pick<JobBatchStore, 'findAcceptedJobBatch' | 'createJobBatch'>;
  capture: WorkflowOutputCapture;
}

const jobId = z.string().min(1).max(200);
const file = z.string().regex(/^image-[a-f0-9-]+\.(?:png|webp|gif)$/);
const reviewRequest = z.union([
  z.strictObject({ jobId, file, recipeId: jobId, workspaceId: jobId, runId: jobId }),
  z.strictObject({ reviewId: z.uuid(), accept: z.boolean() }),
]);
const schemas = {
  'outputs.capture': z.strictObject({ operation: z.literal('outputs.capture'), jobId, file }),
  'jobs.submit': z.strictObject({
    operation: z.literal('jobs.submit'),
    jobId,
    providerId: z.literal('dry_run'),
    requestId: z.string().regex(/^[a-zA-Z0-9-]{8,128}$/),
  }),
};

export function runActionSchema(action: RunAction) {
  return z.toJSONSchema(schemas[action], { target: 'draft-7' });
}

function denied(): never {
  throw new ExtensionHostError(
    'permission_denied',
    'This run action is not authorized or has expired.',
    403,
  );
}
function hash(parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}
function matches(owner: RunOwner, value: unknown) {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<RunOwner>;
  return (
    candidate.extensionId === owner.extensionId &&
    candidate.ownerKey === owner.ownerKey &&
    candidate.runId === owner.runId &&
    candidate.workspaceId === owner.workspaceId &&
    candidate.recipeId === owner.recipeId
  );
}

/** Construct one fixed local replay, never a request supplied by a child. */
async function prepareReplay(
  services: RunActionServices,
  job: Job,
  owner: RunOwner,
  requestId: string,
) {
  const { sourceSpec } = job;
  if (
    job.providerId !== 'dry_run' ||
    job.kind !== 'dry_run' ||
    sourceSpec?.providerId !== 'dry_run' ||
    sourceSpec.assets.length
  )
    denied();
  const batchId = 'batch-run-' + hash([owner.ownerKey, requestId]);
  const digest = hash(['dry_run', owner, job.id, job.attempt, sourceSpec, job.originalPrompt]);
  const receipt = (jobs: Job[]) => {
    const result = jobs[0];
    if (
      !result ||
      jobs.length !== 1 ||
      result.providerId !== 'dry_run' ||
      result.kind !== 'dry_run' ||
      !matches(owner, ownerOf(result))
    )
      denied();
    return { jobId: result.id };
  };
  const prior = services.batches.findAcceptedJobBatch(batchId, digest);
  if (prior) return () => receipt(prior.jobs);
  const next = await services.intake.prepareJob(
    {
      kind: 'dry_run',
      providerId: 'dry_run',
      workspaceId: job.workspaceId,
      prompt: job.originalPrompt,
      sourceSpec: { ...sourceSpec, id: randomUUID(), metadata: {} },
    },
    { wildcardsResolved: true },
  );
  if (
    !next.ok ||
    next.prepared.input.kind !== 'dry_run' ||
    next.prepared.input.providerId !== 'dry_run' ||
    next.prepared.input.workspaceId !== owner.workspaceId ||
    !matches(owner, next.prepared.input.sourceSpec?.metadata.extensionRun)
  )
    denied();
  return async () => {
    if (!next.prepared.runIsCurrent?.()) denied();
    const result = services.batches.createJobBatch(batchId, digest, [next.prepared]);
    if (result.created) await services.intake.dispatchJobs(result.batch.jobs);
    return receipt(result.batch.jobs);
  };
}

type Result = { jobId: string } | { catalogId: string };
type ActionCall = {
  extensionId: string;
  dataDir: string;
  name: string;
  args: Record<string, unknown>;
  action: RunAction;
  supervisor: ExtensionSupervisor;
  services: RunActionServices;
  isAuthorized: (owner: RunOwner) => boolean;
};

/** Grants live only for the authorizing tool call and its exact child process. */
export function createRunActions() {
  const reviews = new Map<
    string,
    {
      extensionId: string;
      expires: number;
      owner: RunOwner;
      jobId: string;
      attempt: number | undefined;
      catalogId: string;
      file: string;
      sameProcess: () => boolean;
    }
  >();
  const grants = new Map<
    string,
    (extensionId: string, method: RunAction, input: unknown) => Promise<Result>
  >();
  return {
    /** Host UI only. The child receives neither the review id nor an action until confirmation. */
    async review(call: Omit<ActionCall, 'args' | 'action'>, input: unknown): Promise<unknown> {
      const request = reviewRequest.safeParse(input);
      if (!request.success)
        throw new ExtensionHostError('invalid_arguments', 'Invalid output review.', 400);
      const { extensionId, services, supervisor, dataDir, isAuthorized } = call;
      const value = request.data;
      for (const [id, review] of reviews)
        if (review.expires <= Date.now() || !review.sameProcess()) reviews.delete(id);
      if ('reviewId' in value) {
        const review = reviews.get(value.reviewId);
        if (!review || review.extensionId !== extensionId) denied();
        reviews.delete(value.reviewId);
        if (!value.accept) return null;
        const current = services.getJob(review.jobId);
        if (
          !current ||
          current.attempt !== review.attempt ||
          current.finalization?.catalogId !== review.catalogId ||
          !matches(review.owner, ownerOf(current)) ||
          !isAuthorized(review.owner)
        )
          denied();
        return this.invoke({
          ...call,
          action: 'outputs.capture',
          args: { operation: 'outputs.capture', jobId: review.jobId, file: review.file },
          isAuthorized: (owner) =>
            review.sameProcess() && matches(review.owner, owner) && isAuthorized(owner),
        });
      }
      const job = services.getJob(value.jobId);
      if (!job?.finalization?.catalogId || reviews.size >= 32) denied();
      const owner = ownerOf(job);
      if (
        !owner ||
        owner.extensionId !== extensionId ||
        owner.workspaceId !== value.workspaceId ||
        owner.recipeId !== value.recipeId ||
        owner.runId !== value.runId
      )
        denied();
      const sameProcess = supervisor.currentProcess();
      const isCurrent = () => sameProcess() && isAuthorized(owner);
      const preview = await services.capture.preview(
        { job, owner, dataDir, isCurrent },
        value.file,
      );
      if (!isCurrent() || reviews.size >= 32) denied();
      const reviewId = randomUUID();
      reviews.set(reviewId, {
        extensionId,
        owner,
        jobId: job.id,
        attempt: job.attempt,
        catalogId: job.finalization.catalogId,
        file: value.file,
        sameProcess,
        expires: Date.now() + 120_000,
      });
      return { ...preview, reviewId, jobId: job.id, workspaceId: owner.workspaceId };
    },
    consume(extensionId: string, method: RunAction, args: unknown[]) {
      const token = args[0];
      if (typeof token !== 'string') denied();
      const execute = grants.get(token);
      if (!execute || args.length !== (method === 'jobs.submit' ? 1 : 2)) denied();
      grants.delete(token);
      return execute(extensionId, method, args[1]);
    },
    async invoke({
      extensionId,
      dataDir,
      name,
      args,
      action,
      supervisor,
      services,
      isAuthorized,
    }: ActionCall) {
      const parsed = schemas[action].safeParse(args);
      if (!parsed.success)
        throw new ExtensionHostError('invalid_arguments', 'Invalid run action arguments.', 400);
      const input = parsed.data;
      const job = services.getJob(input.jobId);
      if (!job || job.status !== 'completed') denied();
      const owner = ownerOf(job);
      if (!owner || owner.extensionId !== extensionId || !isAuthorized(owner)) denied();
      const fileName = input.operation === 'outputs.capture' ? input.file : null;
      if (fileName && !services.capture.isRegistered(dataDir, fileName, owner.workspaceId))
        denied();
      const repeat =
        input.operation === 'jobs.submit'
          ? await prepareReplay(services, job, owner, input.requestId)
          : null;
      await supervisor.ensureReady();
      const sameProcess = supervisor.currentProcess();
      const expiry = Date.now() + 25_000;
      let open = true;
      const isCurrent = () => {
        if (!open || Date.now() >= expiry || !sameProcess() || !isAuthorized(owner)) return false;
        const current = services.getJob(job.id);
        return (
          current?.status === 'completed' &&
          current.attempt === job.attempt &&
          matches(owner, ownerOf(current))
        );
      };
      if (!isCurrent()) denied();
      const token = randomUUID();
      let result: Result | undefined;
      grants.set(token, async (id, method, value) => {
        if (id !== extensionId || method !== action || !isCurrent()) denied();
        if (repeat) result = await repeat();
        else {
          const capture = z.strictObject({ file }).safeParse(value);
          if (!capture.success || capture.data.file !== fileName) denied();
          result = await services.capture.capture({ job, owner, dataDir, isCurrent }, capture.data);
        }
        return result;
      });
      try {
        await supervisor.callTool(name, args, undefined, token);
        // Only Studio's receipt may leave this action, never arbitrary child content.
        if (!result || !isCurrent()) denied();
        return result;
      } finally {
        open = false;
        grants.delete(token);
      }
    },
  };
}
