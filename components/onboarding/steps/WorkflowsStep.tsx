import { IconWand as WizardIcon } from '@tabler/icons-react';
import { useState } from 'react';

import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import WorkflowOfferDialog from '../../extensions/WorkflowOfferDialog';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { useT } from '../../../lib/i18n';
import type { PreferredWorkflow } from '../../../packages/shared/src/workflowCatalog';
import { WORKFLOW_MODULES } from '../../../packages/shared/src/workflowModules';
import { WorkflowCardArt } from '../../create/WorkflowCardArt';
import { StepFrame } from '../ui';

export function WorkflowsStep({ controller }: { controller: StudioOnboardingController }) {
  const { t } = useT();
  const [adding, setAdding] = useState(false);
  const { disabled, setEnabled, needsReload } = controller.workflows;
  const isDone = controller.model.steps.workflows.state === 'done';

  return (
    <StepFrame
      controller={controller}
      title={t('onboarding.workflows.title')}
      lede={t('onboarding.workflows.today')}
      hint={needsReload ? t('onboarding.workflows.reload') : undefined}
      canSkip={!isDone}
      primary={{ label: t('onboarding.continue'), onClick: () => controller.advance('done') }}
    >
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[color:var(--wb-line)] p-3">
        <div className="min-w-[180px] flex-1">
          <p className="ob-title">{t('workflows.offer.extensions')}</p>
          <p className="ob-sub">{t('workflows.offer.offByDefault')}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => setAdding(true)}>
          {t('workflows.offer.title')}
        </Button>
      </div>
      {adding && <WorkflowOfferDialog onClose={() => setAdding(false)} />}
      <p className="ob-sub" aria-live="polite">
        {t('onboarding.workflows.count', {
          on: WORKFLOW_MODULES.length - disabled.length,
          n: WORKFLOW_MODULES.length,
        })}
      </p>
      <ul className="ob-workflows">
        {WORKFLOW_MODULES.map((module) => {
          const artId = module.workflows[0] as PreferredWorkflow | undefined;
          const titleId = `ob-workflow-${module.id}`;
          return (
            <li key={module.id}>
              <span className="ob-workflow-art">
                {artId ? <WorkflowCardArt id={artId} /> : <WizardIcon aria-hidden="true" />}
              </span>
              <span className="ob-workflow-text">
                <span id={titleId} className="ob-title">
                  {module.title}
                </span>
                <span className="ob-sub">{t(`onboarding.workflows.desc.${module.id}`)}</span>
              </span>
              <Switch
                aria-labelledby={titleId}
                checked={!disabled.includes(module.id)}
                onCheckedChange={(enabled) => setEnabled(module.id, enabled)}
              />
            </li>
          );
        })}
      </ul>
    </StepFrame>
  );
}
