import { Button } from '@/components/ui/button';
import { useSettingsConsent } from '../../../hooks/useSettingsConsent';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { useT } from '../../../lib/i18n';
import { AgentConnect } from '../../AgentConnect';
import { SettingsConsentDialog } from '../../settings/SettingsConsentDialog';
import { Note, Pill, StepFrame } from '../ui';

function ConnectAgent() {
  const { t } = useT();
  return (
    <section aria-labelledby="ob-connect">
      <h3 id="ob-connect" className="ob-section">
        {t('onboarding.agents.connect')}
      </h3>
      <div className="ob-card">
        <AgentConnect />
        <p className="ob-sub">{t('onboarding.agents.connectH')}</p>
      </div>
    </section>
  );
}

export function AgentsStep({ controller }: { controller: StudioOnboardingController }) {
  const { t } = useT();
  const { consent, saveWithConsent, answerConsent } = useSettingsConsent(controller.saveSettings);
  const access = controller.settings?.mcpAccess ?? 'read';
  const isDone = controller.model.steps.agents.state === 'done';
  const options = [
    { id: 'read', label: t('onboarding.agents.read'), hint: t('onboarding.agents.readH') },
    { id: 'organize', label: t('onboarding.agents.org'), hint: t('onboarding.agents.orgH') },
    { id: 'write', label: t('onboarding.agents.full'), hint: t('onboarding.agents.fullH') },
  ] as const;

  return (
    <StepFrame
      controller={controller}
      title={t('onboarding.agents.title')}
      lede={t('onboarding.agents.lede')}
      canSkip={!isDone}
      primary={{ label: t('onboarding.finish'), onClick: () => controller.advance('done') }}
    >
      <fieldset className="ob-radios">
        <legend className="sr-only">{t('onboarding.agents.title')}</legend>
        {options.map((option) => (
          <label key={option.id} className="ob-radio">
            <input
              type="radio"
              name="ob-agent-access"
              checked={access === option.id}
              onChange={() => saveWithConsent({ mcpAccess: option.id })}
            />
            <span>
              <span className="ob-title">
                {option.label}{' '}
                {option.id === 'read' ? (
                  <Pill tone="info">{t('onboarding.agents.rec')}</Pill>
                ) : null}
              </span>
              <span className="ob-sub">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {access === 'write' ? <Note tone="warn">{t('onboarding.agents.fullWarn')}</Note> : null}
      {access === 'off' ? (
        <Note role="status">{t('onboarding.agents.off')}</Note>
      ) : (
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={() => saveWithConsent({ mcpAccess: 'off' })}
        >
          {t('onboarding.agents.offLink')}
        </Button>
      )}
      <ConnectAgent />
      <SettingsConsentDialog consent={consent} onAnswer={answerConsent} />
    </StepFrame>
  );
}
