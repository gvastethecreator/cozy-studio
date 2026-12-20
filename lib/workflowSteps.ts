import type {
  WorkflowImageStep,
  WorkflowStepOutcome,
} from '../packages/shared/src/extensionApi/api';
import type { ImageGenerationConfig } from '../types';
import type { WorkflowViewProps } from './recipeModules/types';
import type { ExtensionWorkflowClaim } from './workflowExtensions';
import { getStudioJobStatus } from '../services/studio-api/jobs';
import {
  prepareWorkflowEdit,
  reviewedEdit,
  type EditConfig,
  type PixelScope,
} from './workflowEdit';

export type PreparedStep = Awaited<ReturnType<typeof prepareWorkflowEdit>> & {
  id: string;
  label: string;
};

/** Resolve the whole plan before the first approval. Each call has exactly one output. */
export async function prepareWorkflowSteps(
  claim: ExtensionWorkflowClaim,
  pixels: PixelScope,
  config: ImageGenerationConfig,
  workspace: string,
  provider: string,
  steps: WorkflowImageStep[],
  signal: AbortSignal,
): Promise<PreparedStep[]> {
  if (!claim.workflow.reviewedEdit?.steps || !Array.isArray(steps)) throw new Error();
  const count = steps.length;
  if (!Number.isInteger(count) || count < 1 || count > 4) throw new Error();
  const plan: PreparedStep[] = [];
  let encoded = 0;
  // Each pixel handle allows only one read at a time. Hold at most 64 MiB of encoded images.
  for (let index = 0; index < count; index++) {
    const step = steps[index];
    signal.throwIfAborted();
    const { id, label, clearMask, ...request } = step;
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      id.length > 80 ||
      plan.some((item) => item.id === id) ||
      typeof label !== 'string' ||
      !label.trim() ||
      label.length > 100 ||
      (clearMask !== undefined && (clearMask !== true || !request.mask)) ||
      Object.hasOwn(request, 'variants')
    )
      throw new Error();
    const prepared = await prepareWorkflowEdit(
      claim,
      pixels,
      config,
      workspace,
      provider,
      { ...request, variants: 1 },
      signal,
      clearMask,
    );
    for (const item of prepared.approval.attachments) encoded += item.dataUrl.length;
    if (encoded > 64 * 1024 * 1024) throw new Error();
    plan.push({ ...prepared, id, label: label.trim() });
  }
  return plan;
}

/** No extension callbacks between approval and submission. A lost receipt is never a safe retry. */
export async function runWorkflowSteps(
  plan: PreparedStep[],
  pixels: PixelScope,
  onGenerate: WorkflowViewProps['onGenerate'],
  current: () => boolean,
  before: (index: number) => Promise<boolean>,
  retry: (step: PreparedStep, signal?: AbortSignal) => Promise<WorkflowStepOutcome>,
): Promise<WorkflowStepOutcome> {
  const results: WorkflowStepOutcome['results'] = [];
  for (const [index, step] of plan.entries()) {
    const { id, approval, overrides } = step;
    const stopped = (status: WorkflowStepOutcome['status']): WorkflowStepOutcome => ({
      status,
      results,
      stoppedAt: id,
    });
    if (!current()) return stopped('cancelled');
    try {
      if (!(await before(index)) || !current()) return stopped('cancelled');
    } catch {
      return stopped(current() ? 'failed' : 'cancelled');
    }
    const receipt: { job?: string; image?: string } = {};
    const reviewed: Partial<EditConfig> = {
      ...overrides,
      [reviewedEdit]: {
        ...approval,
        current,
        onResult(jobId, catalogId) {
          if (current() && receipt.job === jobId) receipt.image = catalogId;
        },
      },
    };
    try {
      const outcome = await onGenerate(approval.contribution.prompt, reviewed, {
        preventModal: true,
        suppressSuccessToast: true,
        onJobCreated(job) {
          if (
            job.workspaceId === approval.workspaceId &&
            job.providerId === approval.provider &&
            job.kind === 'image_edit' &&
            (job.recipeId ?? job.sourceSpec?.recipeId) === approval.workflow.recipeId
          )
            receipt.job = job.id;
        },
      });
      if (!current() || outcome?.status === 'cancelled') return stopped('cancelled');
      if (outcome?.status === 'failed' && receipt.job) {
        const job = await getStudioJobStatus(receipt.job);
        if (!current()) return stopped('cancelled');
        if (job.id === receipt.job && job.status === 'failed') {
          let used = false;
          return {
            ...stopped('failed'),
            retry(signal) {
              if (used || !current()) return Promise.resolve({ status: 'cancelled', results: [] });
              used = true;
              return retry(step, signal);
            },
          };
        }
      }
      if (!outcome) return stopped('failed');
      if (outcome.status !== 'completed' || !receipt.job || !receipt.image)
        return stopped('needs_review');
      results.push({ id, image: pixels.result(receipt.job, receipt.image) });
    } catch {
      return stopped(current() ? 'needs_review' : 'cancelled');
    }
  }
  return { status: 'completed', results };
}
