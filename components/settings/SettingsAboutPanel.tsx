import { IconCoffee, IconExternalLink } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useRepositoryUpdateStatus } from '../../hooks/useRepositoryUpdateStatus';
import { useT } from '../../lib/i18n';
import { WidgetHeader, WidgetRow, WidgetRows } from '../shell/widgetParts';
import { SUPPORT_LINKS } from '../SupportProjectPage';

const REPOSITORY = 'https://github.com/gvastethecreator/cozy-studio';

/** Settings → Version & help: what this is, where it lives and how to support it. */
export function SettingsAboutPanel() {
  const { t } = useT();
  const { status } = useRepositoryUpdateStatus();
  const version = status?.currentVersion?.replace(/^v/, '');
  const links = [
    { href: REPOSITORY, label: t('settings.about.source') },
    {
      href: `${REPOSITORY}/blob/main/THIRD_PARTY_LICENSES.md`,
      label: t('settings.about.thirdParty'),
    },
    { href: `${REPOSITORY}/issues`, label: t('settings.about.bug') },
    ...SUPPORT_LINKS.map((link) => ({ href: link.href, label: t(link.labelKey) })),
  ];
  return (
    <section
      className="grid grid-cols-[minmax(0,1fr)] gap-(--space-3) text-xs"
      aria-label={t('settings.group.about')}
    >
      <WidgetHeader icon={<IconCoffee aria-hidden="true" className="size-5" />} title="Cozy Studio">
        <span className="min-w-0">{t('settings.about.tagline')}</span>
      </WidgetHeader>
      <WidgetRows>
        <WidgetRow label={t('settings.about.version')}>{version ? `v${version}` : '—'}</WidgetRow>
        <WidgetRow label={t('settings.about.licence')}>{t('settings.about.licenceName')}</WidgetRow>
      </WidgetRows>
      <div className="flex flex-wrap gap-(--space-2)">
        {links.map((link) => (
          <Button key={link.href} asChild variant="secondary" size="sm">
            <a href={link.href} target="_blank" rel="noopener noreferrer">
              {link.label}
              <IconExternalLink aria-hidden="true" className="size-3.5" />
              <span className="sr-only"> {t('support.newTab')}</span>
            </a>
          </Button>
        ))}
      </div>
    </section>
  );
}
