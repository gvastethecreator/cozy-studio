import { createHash } from 'node:crypto';
import type {
  ProviderUsageStatus,
  ChatgptUsageDetail,
} from '../../../packages/shared/src/providerUsage';
import { roundCredits } from '../../../packages/shared/src/chatgptUsage';
import { missingEditInput } from '../../../packages/shared/src/jobBatches';
import { z } from 'zod';
import { studioMcpTools } from '../../../packages/shared/src/studioMcp';
import type { RunOperation } from '../../../packages/shared/src/extensionApi';
import { runReferences, usableRunImage } from '../../../packages/shared/src/workflowRunReferences';
import type { CatalogImage, Job } from '../../../packages/shared/src';
import type { ExtensionHost } from './extensions/host/extensionHost';
import { ownerOf } from './extensions/host/workflowRuns';

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,199}$/);
const runSnapshot = z.object({
  runId: id.optional(),
  selection: studioMcpTools.studio_plan_run.schema.shape.selection,
  steps: z
    .array(
      z.object({
        id,
        dependsOn: z.array(id).max(64),
        images: z.number().int().min(1).max(16),
        state: z.enum(['pending', 'running', 'failed', 'done', 'review']),
        catalogId: id.nullish(),
        error: z.string().max(2000).optional(),
        jobIds: z.array(id).max(16).optional(),
      }),
    )
    .min(1)
    .max(128),
  handoff: z
    .object({
      prompt: z.string().max(32000),
      params: z.record(z.string(), z.json()),
      referenceImageIds: z.array(id).max(16),
      aspectRatio: z.string(),
      imageSize: z.string().optional(),
      outputBackground: z.string().optional(),
    })
    .optional(),
  output: z.object({ jobId: id, file: z.string().min(1).max(512) }).optional(),
  paused: z.boolean().optional(),
  resultId: id.optional(),
  viewRequired: z.string().max(500).optional(),
});
type Input = z.infer<typeof studioMcpTools.studio_run.schema> & { action: string };
type Review = z.infer<typeof studioMcpTools.studio_plan_run.schema>;
type Host = Pick<ExtensionHost, 'findWorkflow' | 'callTool'> & Partial<Pick<ExtensionHost, 'runs'>>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function workflowOperation(
  input: Review | Input,
  host: Host,
  {
    image,
    get,
    post,
    canWrite,
    build,
    usage,
  }: {
    usage: (provider: string) => Promise<ProviderUsageStatus | null>;
    image: (id: string) => Promise<CatalogImage | null>;
    get: (path: string) => Promise<Response>;
    post: (path: string, args?: unknown) => Promise<Response>;
    canWrite: () => boolean;
    build: (
      args: Record<string, unknown>,
      key: string,
      owner: string,
    ) => Promise<{ items: Record<string, unknown>[] } | { error: string }>;
  },
): Promise<Response> {
  const { workspaceId, recipeId, runId, settings, prompt, selection } = input;
  const command = 'action' in input ? input : null;
  const bad = (error: string, status = 409) => Response.json({ error }, { status });
  const owner = await host.findWorkflow(recipeId);
  const declaration = owner?.workflow.runs?.agent;
  if (!host.runs || !owner?.enabled || !declaration || owner.workflow.recipeId !== recipeId)
    return bad(
      'This workflow has no enabled run operations. Check studio_recipes and update Studio and the workflow.',
    );
  const max = owner.workflow.references?.max ?? 0;
  const { extensionId } = owner;
  if (!command && !runId && !selection && !prompt && !settings) {
    const list = await host.runs.operate(extensionId, recipeId, { workspaceId, action: 'list' });
    return Response.json(
      z
        .object({
          runs: z.array(z.object({ runId: id, updatedAt: z.string(), status: z.string() })),
        })
        .parse(list),
    );
  }
  if (!runId && (!selection || !prompt?.trim() || (command && command.action !== 'start')))
    return bad('A new run needs a prompt and selection. Use start after planning.', 400);
  if (runId && (settings || prompt || command?.action === 'start'))
    return bad('Use the saved run settings and prompt.', 400);
  if (selection) {
    if (selection.referenceIds.length > max) return bad('Too many Library references.', 400);
    const images = await Promise.all(selection.referenceIds.map(image));
    if (images.some((item) => !item || !usableRunImage(item, workspaceId, selection.providerId)))
      return bad('Choose available Library images in this workspace.', 400);
  }
  const operate = async (action: RunOperation['action']) => {
    if (action !== 'plan' && action !== 'status' && !canWrite())
      throw new Error('Full control required.');
    const reply = runSnapshot.parse(
      await host.runs!.operate(extensionId, recipeId, {
        workspaceId,
        action,
        runId,
        selection,
        prompt,
        settings,
        stepId: command?.stepId,
        imageId: command?.imageId,
        format: command?.format,
        allowReduced: command?.allowReduced,
      }),
    );
    if (runId && reply.runId !== runId) throw new Error('Workflow returned a different run.');
    return reply;
  };
  const snapshot = await operate(runId ? 'status' : 'plan');
  const { steps, selection: chosen, handoff } = snapshot;
  const next = steps.find((step) => step.state !== 'done');
  const busy = steps.some((step) => step.state === 'running' || step.state === 'review');
  const allowed = !runId
    ? ['start']
    : busy
      ? ['cancel']
      : !next
        ? ['export']
        : [
            'attach',
            'cancel',
            ...(handoff && !missingEditInput(next.error)
              ? [next.state === 'failed' ? 'retry' : 'continue']
              : []),
          ];
  const planId = hash({
    extensionId,
    version: owner.version,
    recipeId,
    workspaceId,
    runId,
    settings,
    prompt,
    chosen,
    steps,
    paused: snapshot.paused,
    handoff: handoff && { ...handoff, params: { ...handoff.params, dispatchId: null } },
  });
  const progress = (value: typeof snapshot) => {
    const current = value.steps.find((step) => step.state !== 'done');
    return {
      recipeId,
      workspaceId,
      runId: value.runId,
      selection: value.selection,
      steps: value.steps,
      currentStep: current?.id ?? null,
      error: current?.error,
      paused: value.paused,
      viewRequired: value.viewRequired,
      resultId: value.resultId,
      imageCount: value.steps
        .filter((step) => step.state !== 'done')
        .reduce((n, step) => n + step.images, 0),
      warnings: value.steps.some(
        (step) => step.dependsOn.length + (value.selection?.referenceIds.length ?? 0) > max,
      )
        ? ['Step references take priority. Later steps may omit shared references.']
        : [],
    };
  };
  const summary = { ...progress(snapshot), allowed, planId };
  if (command && !allowed.includes(command.action))
    return bad('This operation is unavailable. Read studio_plan_run again.');
  if (command?.action === 'start') {
    if (command.planId !== planId) return bad('Review the latest plan before starting.');
    return Response.json(progress(await operate('start')));
  }
  if (command?.action === 'attach') {
    if (!command.imageId || !steps.some((step) => step.id === command.stepId))
      return bad('Choose a stepId and imageId.', 400);
    return Response.json(progress(await operate('attach')));
  }
  if (command?.action === 'cancel') {
    for (const step of steps.filter((item) => item.state === 'running')) {
      for (const jobId of step.jobIds ?? []) {
        const response = await get('/api/jobs/' + jobId);
        if (!response.ok) return response;
        const { job } = (await response.json()) as { job: Job };
        const bound = ownerOf(job);
        if (
          !bound ||
          bound.runId !== runId ||
          bound.recipeId !== recipeId ||
          bound.workspaceId !== workspaceId ||
          bound.extensionId !== extensionId ||
          !(await host.runs.retryGuard(job))?.() ||
          !canWrite()
        )
          return bad('The job no longer belongs to this run.');
        if (job.status === 'running' || job.status === 'queued') {
          const result = await post('/api/jobs/' + jobId + '/cancel');
          if (!result.ok) return result;
        }
      }
    }
    return Response.json(progress(await operate('cancel')));
  }
  if (command?.action === 'export') {
    const exported = await operate('export');
    if (!exported.output) return Response.json(progress(exported));
    const captured = await host.callTool(
      declaration.captureTool,
      { operation: 'outputs.capture', ...exported.output },
      { extensionId, action: 'outputs.capture', canWrite },
    );
    const result = z.object({ catalogId: id }).parse(captured);
    return Response.json({ ...progress(exported), resultId: result.catalogId });
  }
  if (!runId || !next || busy || !handoff || !chosen) {
    if (command) return bad('Review a step with a provider and model first.');
    return Response.json(summary);
  }
  if (
    handoff.params.runId !== runId ||
    handoff.params.runItemId !== next.id ||
    next.dependsOn.some((dep) => !steps.some((step) => step.id === dep && step.state === 'done'))
  )
    return bad('The next step or its dependencies changed. Open this run in Create.');
  const requestId = 'batch-' + planId;
  const refs = runReferences(
    handoff.referenceImageIds,
    chosen.referenceIds,
    max,
    (a, b) => a === b,
  );
  const args = {
    ...chosen,
    referenceIds: refs,
    workspaceId,
    recipeId,
    prompt: handoff.prompt,
    count: next.images,
    aspectRatio: handoff.aspectRatio,
    imageSize: handoff.imageSize,
    ...(handoff.outputBackground === 'transparent' && { outputBackground: 'transparent' }),
    recipeParams: { ...handoff.params, dispatchId: requestId },
    confirmCreditSpend: command?.confirmCreditSpend,
  };
  const built = await build(args, requestId, extensionId);
  if ('error' in built)
    return Response.json(
      { ...summary, ready: false, blocker: built },
      { status: command ? 400 : 200 },
    );
  const providerApprovalId = built.items[0]?.expectedProviderApprovalId;
  const approvalPlan = providerApprovalId ? hash({ planId, providerApprovalId }) : planId;
  const providerUsage = await usage(chosen.providerId);
  const cost =
    chosen.providerId === 'chatgpt'
      ? (providerUsage?.detail as ChatgptUsageDetail | undefined)?.creditCost?.find(
          (item) => item.imageModel === chosen.model,
        )
      : undefined;
  const previewInfo = {
    ...summary,
    providerId: chosen.providerId,
    model: chosen.model,
    jobCount: next.images,
    prompt: handoff.prompt,
    usage: providerUsage,
    providerApprovalId,
    planId: approvalPlan,
    creditEstimate:
      cost?.perImage != null
        ? { creditsPerImage: cost.perImage, credits: roundCredits(cost.perImage * next.images) }
        : null,
  };
  const preview = await post('/api/jobs/batches/plan', { items: built.items });
  const details = (await preview.json()) as {
    items?: { providerId: string; model: string }[];
    usage?: unknown;
    code?: string;
    error?: string;
  };
  if (!preview.ok || !details.items?.length)
    return Response.json(
      { ...previewInfo, ready: false, blocker: details },
      { status: command ? 400 : 200 },
    );
  const first = details.items[0]!;
  if (first.providerId !== chosen.providerId || first.model !== chosen.model)
    return bad('The provider or model changed. Review the selection in Create.');
  if (!command) return Response.json({ ...previewInfo, ready: true, referenceIds: refs });
  if (
    !command.confirmed ||
    command.planId !== approvalPlan ||
    command.stepId !== next.id ||
    !canWrite()
  )
    return bad('Confirm the current step and planId before spending.');
  const fresh = await operate(command.action);
  if (
    JSON.stringify(fresh.steps) !== JSON.stringify(steps) ||
    fresh.handoff?.prompt !== handoff.prompt ||
    JSON.stringify(fresh.handoff?.referenceImageIds) !== JSON.stringify(handoff.referenceImageIds)
  )
    return bad('Run changed. Review the new step.');
  if (!canWrite()) return bad('Full control required.', 403);
  return post('/api/jobs/batches', { requestId, items: built.items });
}
