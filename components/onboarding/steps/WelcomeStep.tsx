import { IconCheck } from '@tabler/icons-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { ACCENT_PALETTES, useTheme } from '../../../hooks/useTheme';
import { ACCENT_LABELS } from '../../../lib/accentLabels';
import { useT } from '../../../lib/i18n';
import { CozyMascot } from '../../CozyMascot';
import { Disclosure, StepFrame } from '../ui';

// Each language is named in itself so a user can find theirs whatever the current language is.
const LANGUAGES = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
] as const;

export function WelcomeStep({ controller }: { controller: StudioOnboardingController }) {
  const { t, language } = useT();
  const { savedPreferences, commitPreferences } = useTheme();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const returning = controller.progress.startedAt !== null;

  if (controller.isOffline) {
    return (
      <StepFrame
        controller={controller}
        title={t('onboarding.offline.title')}
        lede={t('onboarding.offline.lede')}
        artwork={<CozyMascot size="clamp(72px, 12vw, 116px)" state="offline" />}
        primary={{
          label: t('onboarding.offline.retry'),
          onClick: () => void controller.refresh(),
          disabled: controller.isChecking,
        }}
      >
        <Disclosure label={t('onboarding.details')}>
          <p className="ob-path">{t('onboarding.offline.detail', { url: controller.apiBase })}</p>
        </Disclosure>
      </StepFrame>
    );
  }

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(controller.setupPrompt);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };

  return (
    <StepFrame
      controller={controller}
      title={returning ? t('onboarding.welcome.backTitle') : t('onboarding.welcome.title')}
      lede={returning ? t('onboarding.welcome.backLede') : t('onboarding.welcome.lede')}
      artwork={<CozyMascot size="clamp(76px, 13vw, 132px)" state="hello" />}
      primary={{
        label: returning ? t('onboarding.continue') : t('onboarding.welcome.start'),
        onClick: () => controller.advance('done'),
      }}
    >
      <section className="ob-card" aria-labelledby="ob-yours">
        <h3 id="ob-yours" className="ob-title">
          {t('onboarding.welcome.yours')}
        </h3>
        <div className="ob-choice">
          <span id="ob-language">{t('onboarding.welcome.lang')}</span>
          <div className="ob-segments" role="group" aria-labelledby="ob-language">
            {LANGUAGES.map((option) => (
              <button
                key={option.id}
                type="button"
                lang={option.id}
                aria-pressed={language === option.id}
                onClick={() => void controller.saveSettings({ language: option.id })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <div className="ob-choice">
          <span id="ob-look">{t('onboarding.welcome.look')}</span>
          <div className="ob-segments" role="group" aria-labelledby="ob-look">
            {(['system', 'light', 'dark'] as const).map((appearance) => (
              <button
                key={appearance}
                type="button"
                aria-pressed={savedPreferences.appearance === appearance}
                onClick={() => commitPreferences({ ...savedPreferences, appearance })}
              >
                {t(`onboarding.welcome.${appearance}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="ob-choice">
          <span id="ob-accent">{t('onboarding.welcome.accent')}</span>
          <div className="ob-swatches" role="group" aria-labelledby="ob-accent">
            {ACCENT_PALETTES.map((palette) => {
              const key = ACCENT_LABELS[palette.name];
              const name = key ? t(key) : palette.name;
              return (
                <button
                  key={palette.name}
                  type="button"
                  aria-label={name}
                  data-tooltip={name}
                  aria-pressed={savedPreferences.accent === palette.name}
                  style={{ background: `rgb(${palette.colors['500']})` }}
                  onClick={() => commitPreferences({ ...savedPreferences, accent: palette.name })}
                >
                  {savedPreferences.accent === palette.name ? (
                    <IconCheck aria-hidden="true" size={16} stroke={3} />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </section>
      <p className="ob-agent-prompt">
        <Button
          type="button"
          variant="link"
          disabled={!controller.health}
          onClick={() => void copyPrompt()}
        >
          {t('onboarding.welcome.agent')}
        </Button>
        <span role="status">
          {copyState === 'copied'
            ? t('onboarding.welcome.copied')
            : copyState === 'failed'
              ? t('onboarding.welcome.copyFailed')
              : ''}
        </span>
      </p>
      {copyState === 'failed' ? <pre className="ob-snippet">{controller.setupPrompt}</pre> : null}
    </StepFrame>
  );
}
