import { IconStack2 } from '@tabler/icons-react';
import { useWorkflowReview } from '../../extensions/WorkflowOfferDialog';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { useT } from '../../../lib/i18n';
import { StepFrame } from '../ui';

export function WorkflowsStep({ controller }: { controller: StudioOnboardingController }) {
  const { t } = useT();
  const { progress } = controller;
  const firstRun =
    !progress.finishedAt &&
    !progress.visited.includes('workflows') &&
    !progress.skipped.includes('workflows');
  const { body, action, busy, status, hasChoices, hasStarters } = useWorkflowReview({
    onboarding: true,
    firstRun,
  });
  const done = controller.model.steps.workflows.state === 'done';

  return (
    <StepFrame
      controller={controller}
      title={t(firstRun ? 'workflows.offer.starters' : 'workflows.offer.title')}
      lede={t(
        firstRun && hasStarters ? 'workflows.offer.starterHint' : 'workflows.offer.offByDefault',
      )}
      artwork={
        <span className="workflow-offer-icon">
          <IconStack2 size={21} aria-hidden="true" />
        </span>
      }
      hint={status}
      secondary={{
        label: t(done ? 'onboarding.continue' : 'workflows.offer.skip'),
        disabled: busy,
        onClick: () => controller.advance(done ? 'done' : 'skip'),
      }}
      primary={
        hasChoices
          ? {
              label: action.label,
              disabled: action.disabled,
              onClick: () => controller.confirmWorkflows(action.confirm),
            }
          : undefined
      }
    >
      <div className="workflow-offer workflow-onboarding">{body}</div>
    </StepFrame>
  );
}
