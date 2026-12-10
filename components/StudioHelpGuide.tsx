import { CozyMascot } from './CozyMascot';
import { useT } from '../lib/i18n';
import { openStudioSettings } from '../lib/studioSettingsDomains';

const STEPS = [
  ['settings.guide.workflowTitle', 'settings.guide.workflowBody'],
  ['settings.guide.referencesTitle', 'settings.guide.referencesBody'],
  ['settings.guide.outputTitle', 'settings.guide.outputBody'],
  ['settings.guide.reuseTitle', 'settings.guide.reuseBody'],
] as const;

export function StudioHelpGuide() {
  const { t } = useT();
  return (
    <section className="studio-help-guide" aria-label={t('settings.group.guide')} tabIndex={-1}>
      <div className="studio-help-intro">
        <CozyMascot state="welcome" />
      </div>
      <ol>
        {STEPS.map(([title, body]) => (
          <li key={title}>
            <strong>{t(title)}</strong>
            <p>{t(body)}</p>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="studio-help-link"
        onClick={() => openStudioSettings('output', 'filenameTemplate')}
      >
        {t('settings.guide.filesLink')}
      </button>
    </section>
  );
}
