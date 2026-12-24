import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { useT, type TranslationKey } from '../../lib/i18n';
import { modifierKey } from '../../lib/modifierKey';
import { plainText } from '../../lib/settingsSchema';

const MOD = 'mod';
/** Every shortcut Studio handles; each entry lists alternative key combos. */
const SHORTCUTS: ReadonlyArray<readonly [TranslationKey, ReadonlyArray<readonly string[]>]> = [
  ['settings.guide.shortcut.help', [['?']]],
  ['settings.guide.shortcut.generate', [[MOD, 'Enter']]],
  ['settings.guide.shortcut.styles', [['Alt', 'S']]],
  ['settings.guide.shortcut.sidebar', [[MOD, 'B']]],
  ['settings.guide.shortcut.selectAll', [[MOD, 'A']]],
  ['settings.guide.shortcut.select', [['Space']]],
  ['settings.guide.shortcut.clear', [['Esc']]],
  ['settings.guide.shortcut.move', [['←'], ['→']]],
  ['settings.guide.shortcut.open', [['Enter']]],
  ['settings.guide.shortcut.rename', [['F2']]],
  ['settings.guide.shortcut.trash', [['Delete']]],
  ['settings.guide.shortcut.menu', [['Shift', 'F10'], ['Menu']]],
  ['settings.guide.shortcut.compare', [['Space']]],
  ['settings.guide.shortcut.zoom', [['+'], ['-'], ['0']]],
  [
    'settings.guide.shortcut.undoMask',
    [
      [MOD, 'Z'],
      [MOD, 'Shift', 'Z'],
    ],
  ],
];

/** The shortcuts of Studio, by what they do or by their keys. */
export function KeyboardShortcuts() {
  const { t } = useT();
  const modKey = modifierKey();
  const [query, setQuery] = useState('');
  const wanted = plainText(query.trim());
  const shown = SHORTCUTS.map(([label, combos]) => ({
    text: t(label),
    combos: combos.map((combo) => combo.map((key) => (key === MOD ? modKey : key))),
  })).filter(
    ({ text, combos }) =>
      plainText(text).includes(wanted) ||
      combos.some((combo) => plainText(combo.join('+')).includes(wanted)),
  );
  return (
    <div className="studio-shortcuts">
      <Input
        type="search"
        data-settings-start
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          // The first Escape empties the search; the next one closes Settings.
          if (event.key !== 'Escape' || !query) return;
          event.preventDefault();
          event.stopPropagation();
          setQuery('');
        }}
        placeholder={t('settings.guide.shortcutsSearch')}
        aria-label={t('settings.guide.shortcutsSearch')}
      />
      {shown.length === 0 ? (
        <p role="status">{t('settings.guide.shortcutsNone')}</p>
      ) : (
        <dl>
          {shown.map(({ text, combos }) => (
            <div key={text}>
              <dt>{text}</dt>
              <dd>
                {combos.map((combo, comboIndex) => (
                  <span key={combo.join('+')}>
                    {comboIndex > 0 ? ` ${t('settings.guide.shortcut.or')} ` : null}
                    {combo.map((key, keyIndex) => (
                      <span key={key}>
                        {keyIndex > 0 ? '+' : null}
                        <kbd>{key}</kbd>
                      </span>
                    ))}
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
