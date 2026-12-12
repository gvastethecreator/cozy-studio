import type { AnimationSequenceService } from './animationSequenceService';
import type { WorkflowRunParticipant } from './workflowRunReconciler';

/**
 * Animation Sequence lane of the workflow run reconciler. The service is the Animation
 * Sequence Run Coordinator: it records dispatch at intake and settles frames under its run lock.
 */
export function createAnimationSequenceRunParticipant(
  service: AnimationSequenceService,
  guard: () => Promise<() => boolean> = async () => () => true,
): WorkflowRunParticipant {
  return {
    recipeId: 'animation-sequence',
    validateDispatch: async (spec, workspaceId) =>
      (await guard())()
        ? service.validateDispatch(spec, workspaceId)
        : {
            code: 'workflow_in_use',
            message: 'Animation Sequence has changed owners. Reload the workflow.',
          },
    recordDispatch: async (jobs) => {
      if ((await guard())()) await service.recordDispatch(jobs);
    },
    settle: async (job) => (await guard())() && service.settleJob(job),
    recover: async (jobs) => {
      if ((await guard())()) await service.recoverRuns(jobs);
    },
  };
}
