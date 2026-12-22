import { CozyMascot } from './CozyMascot';
import { useT, type TranslationKey } from '../lib/i18n';
import { modifierKey } from '../lib/modifierKey';
import { openStudioSettings } from '../lib/studioSettingsDomains';

const STEPS = [
  ['settings.guide.workflowTitle', 'settings.guide.workflowBody'],
  ['settings.guide.referencesTitle', 'settings.guide.referencesBody'],
  ['settings.guide.outputTitle', 'settings.guide.outputBody'],
  ['settings.guide.reuseTitle', 'settings.guide.reuseBody'],
] as const;

const MOD = 'mod';
/** Global and view shortcuts the shell already handles; each entry lists alternative key combos. */
const SHORTCUTS: ReadonlyArray<readonly [TranslationKey, ReadonlyArray<readonly string[]>]> = [
  ['settings.guide.shortcut.help', [['?']]],
  ['settings.guide.shortcut.generate', [[MOD, 'Enter']]],
  ['settings.guide.shortcut.sidebar', [[MOD, 'B']]],
  ['settings.guide.shortcut.selectAll', [[MOD, 'A']]],
  ['settings.guide.shortcut.clear', [['Esc']]],
  ['settings.guide.shortcut.move', [['←'], ['→']]],
  ['settings.guide.shortcut.open', [['Enter']]],
  ['settings.guide.shortcut.compare', [['Space']]],
  [
    'settings.guide.shortcut.undoMask',
    [
      [MOD, 'Z'],
      [MOD, 'Shift', 'Z'],
    ],
  ],
  ['settings.guide.shortcut.menu', [['Shift', 'F10'], ['Menu']]],
];

export function StudioHelpGuide() {
  const { t } = useT();
  const modKey = modifierKey();
  return (
    <section
      className="studio-help-guide"
      aria-label={t('settings.group.guide')}
      tabIndex={-1}
      data-settings-start
    >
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
      <section className="studio-help-shortcuts" aria-labelledby="studio-help-shortcuts-title">
        <h3 id="studio-help-shortcuts-title" tabIndex={-1}>
          {t('settings.guide.shortcutsTitle')}
        </h3>
        <dl>
          {SHORTCUTS.map(([label, combos]) => (
            <div key={label}>
              <dt>
                {combos.map((combo, comboIndex) => (
                  <span key={combo.join('+')}>
                    {comboIndex > 0 ? ` ${t('settings.guide.shortcut.or')} ` : null}
                    {combo.map((key, keyIndex) => (
                      <span key={key}>
                        {keyIndex > 0 ? '+' : null}
                        <kbd>{key === MOD ? modKey : key}</kbd>
                      </span>
                    ))}
                  </span>
                ))}
              </dt>
              <dd>{t(label)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </section>
  );
}
