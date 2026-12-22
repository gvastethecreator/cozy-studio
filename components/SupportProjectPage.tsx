import { Button } from '@/components/ui/button';
import { TaskDialog } from '@/components/ui/task-dialog';
import { t } from '../lib/i18n';

export const SUPPORT_LINKS = [
  {
    href: 'https://github.com/sponsors/gvastethecreator/',
    labelKey: 'support.github',
    tone: 'primary',
  },
  {
    href: 'https://ko-fi.com/gvaste',
    labelKey: 'support.coffee',
    tone: 'quiet',
  },
] as const;

export function SupportProjectPage({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <TaskDialog
      dialog={{ open: isOpen, close: onClose }}
      title={t('support.title')}
      size="md"
      bodyClassName="grid gap-3 text-sm leading-6 text-[color:var(--wb-muted)]"
      footer={SUPPORT_LINKS.map((link) => (
        <Button
          key={link.href}
          asChild
          variant={link.tone === 'primary' ? 'default' : 'ghost'}
          className={link.tone === 'primary' ? 'order-last' : undefined}
        >
          <a href={link.href} target="_blank" rel="noopener noreferrer">
            {t(link.labelKey)}
            <span className="sr-only"> {t('support.newTab')}</span>
          </a>
        </Button>
      ))}
    >
      <p>{t('support.intro')}</p>
      <p>{t('support.optional')}</p>
      <p>
        {t('support.helpBefore')}{' '}
        <a
          href="https://github.com/gvastethecreator/cozy-studio/issues"
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          {t('support.reportBug')}
        </a>
        {t('support.helpAfter')}
      </p>
    </TaskDialog>
  );
}
