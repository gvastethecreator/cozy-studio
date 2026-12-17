import { IconPlus, IconWand as WizardIcon } from '@tabler/icons-react';
import { useState } from 'react';

import { Switch, SwitchLabel } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import WorkflowOfferDialog from '../../extensions/WorkflowOfferDialog';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { useT } from '../../../lib/i18n';
import { getWorkflowModuleTitle } from '../../../lib/recipeShellMetadata';
import type { PreferredWorkflow } from '../../../packages/shared/src/workflowCatalog';
import {
  isWorkflowModuleHidden,
  listVisibleWorkflowModules,
} from '../../../lib/workflowModuleState';
import { WorkflowCardArt } from '../../create/WorkflowCardArt';
import { StepFrame } from '../ui';

export function WorkflowsStep({ controller }: { controller: StudioOnboardingController }) {
  const { t } = useT();
  const [adding, setAdding] = useState(false);
  const { disabled, setEnabled, needsReload } = controller.workflows;
  const isDone = controller.model.steps.workflows.state === 'done';
  const modules = listVisibleWorkflowModules();

  return (
    <StepFrame
      controller={controller}
      title={t('onboarding.workflows.title')}
      lede={t('onboarding.workflows.today')}
      hint={needsReload ? t('onboarding.workflows.reload') : undefined}
      canSkip={!isDone}
      primary={{ label: t('onboarding.continue'), onClick: () => controller.advance('done') }}
    >
      <div className="ob-card ob-offer">
        <div className="ob-grow">
          <p className="ob-title">{t('workflows.offer.extensions')}</p>
          <p className="ob-sub">{t('workflows.offer.offByDefault')}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => setAdding(true)}>
          <IconPlus aria-hidden="true" />
          {t('workflows.offer.title')}
        </Button>
      </div>
      {adding && <WorkflowOfferDialog onClose={() => setAdding(false)} />}
      <p className="ob-workflow-count" aria-live="polite">
        <span className="ob-title">{t('onboarding.workflows.builtIn')}</span>
        <span className="ob-count">
          {t('onboarding.workflows.count', {
            on: modules.length - disabled.filter((id) => !isWorkflowModuleHidden(id)).length,
            n: modules.length,
          })}
        </span>
      </p>
      <ul className="ob-workflows">
        {modules.map((module) => {
          const artId = module.workflows[0] as PreferredWorkflow | undefined;
          const titleId = `ob-workflow-${module.id}`;
          return (
            <li key={module.id}>
              <SwitchLabel
                className="ob-workflow-card"
                data-enabled={!disabled.includes(module.id)}
              >
                <span className="ob-workflow-art">
                  {artId ? <WorkflowCardArt id={artId} /> : <WizardIcon aria-hidden="true" />}
                </span>
                <span className="ob-workflow-text">
                  <span id={titleId} className="ob-title">
                    {getWorkflowModuleTitle(module)}
                  </span>
                  <span className="ob-sub">{t(`onboarding.workflows.desc.${module.id}`)}</span>
                </span>
                <Switch
                  aria-labelledby={titleId}
                  checked={!disabled.includes(module.id)}
                  onCheckedChange={(enabled) => setEnabled(module.id, enabled)}
                />
              </SwitchLabel>
            </li>
          );
        })}
      </ul>
    </StepFrame>
  );
}
