import {
  IconBug,
  IconCode,
  IconCoffee,
  IconKeyboard,
  IconLicense,
  IconRoute,
  IconSchool,
  IconStar,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useT } from '../../lib/i18n';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { SUPPORT_LINKS } from '../SupportProjectPage';
import { KeyboardShortcuts } from './KeyboardShortcuts';
import { RowMark, UnfoldingRow } from './RowDetails';
import { SettingsGroup, SettingsListRow } from './SettingsLayout';

const REPOSITORY = 'https://github.com/gvastethecreator/cozy-studio';

const STEPS = [
  ['settings.guide.workflowTitle', 'settings.guide.workflowBody'],
  ['settings.guide.referencesTitle', 'settings.guide.referencesBody'],
  ['settings.guide.outputTitle', 'settings.guide.outputBody'],
  ['settings.guide.reuseTitle', 'settings.guide.reuseBody'],
] as const;

const SUPPORT_ICONS = { 'support.github': IconStar, 'support.coffee': IconCoffee };

/** Settings → Version & help: the setup guide, the first steps, the shortcuts and the links. */
export function SettingsHelpPanel({
  setupStepsLeft,
  onOpenSetup,
}: {
  /** null: not known yet. */
  setupStepsLeft: number | null;
  /** Off while there are changes to save: opening the setup would drop them. */
  onOpenSetup?: () => void;
}) {
  const { t } = useT();
  const links = [
    { href: REPOSITORY, label: t('settings.about.source'), Icon: IconCode },
    {
      href: `${REPOSITORY}/blob/main/THIRD_PARTY_LICENSES.md`,
      label: t('settings.about.licences'),
      tip: t('settings.about.licencesTip'),
      Icon: IconLicense,
    },
    { href: `${REPOSITORY}/issues`, label: t('settings.about.bug'), Icon: IconBug },
    ...SUPPORT_LINKS.map((link) => ({
      href: link.href,
      label: t(link.labelKey),
      Icon: SUPPORT_ICONS[link.labelKey],
    })),
  ];
  return (
    <>
      <SettingsGroup id="help.guide">
        <ul className="settings-list">
          <SettingsListRow
            data-settings-row="setupGuide"
            mark={
              <RowMark>
                <IconRoute className="size-5" />
              </RowMark>
            }
            name={t('onboarding.settingsRow.title')}
            detail={
              setupStepsLeft === null
                ? t('onboarding.settingsRow.description')
                : setupStepsLeft > 0
                  ? t('onboarding.settingsRow.left', { count: setupStepsLeft })
                  : t('onboarding.settingsRow.done')
            }
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!onOpenSetup}
                onClick={onOpenSetup}
              >
                {t(setupStepsLeft ? 'onboarding.settingsRow.go' : 'onboarding.settingsRow.open')}
              </Button>
            }
          />
          <UnfoldingRow
            row="gettingStarted"
            mark={
              <RowMark>
                <IconSchool className="size-5" />
              </RowMark>
            }
            name={t('settings.row.gettingStarted')}
            state={t('settings.guide.detail')}
          >
            <div className="studio-first-steps" tabIndex={-1} data-settings-start>
              <ol>
                {STEPS.map(([title, body]) => (
                  <li key={title}>
                    <strong>{t(title)}</strong>
                    <p>{t(body)}</p>
                  </li>
                ))}
              </ol>
              <Button
                variant="link"
                type="button"
                className="h-auto justify-self-start p-0"
                onClick={() => openStudioSettings('output', 'filenameTemplate')}
              >
                {t('settings.guide.filesLink')}
              </Button>
            </div>
          </UnfoldingRow>
          <UnfoldingRow
            row="keyboardShortcuts"
            mark={
              <RowMark>
                <IconKeyboard className="size-5" />
              </RowMark>
            }
            name={t('settings.guide.shortcutsTitle')}
            state={t('settings.guide.shortcutsDetail')}
          >
            <KeyboardShortcuts />
          </UnfoldingRow>
        </ul>
      </SettingsGroup>
      <nav
        className="settings-links"
        aria-label={t('settings.group.about')}
        data-settings-row="aboutStudio"
      >
        {links.map(({ href, label, tip, Icon }) => (
          <Button key={href} asChild variant="ghost" size="sm">
            <a href={href} target="_blank" rel="noopener noreferrer" data-tooltip={tip}>
              <Icon aria-hidden="true" />
              {label}
              <span className="sr-only"> {t('support.newTab')}</span>
            </a>
          </Button>
        ))}
      </nav>
    </>
  );
}
