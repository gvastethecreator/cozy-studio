import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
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

export function SupportProjectPage({
  isOpen,
  onClose,
  onOpenChangeComplete,
}: {
  isOpen: boolean;
  onClose: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
}) {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent
        showCloseButton={false}
        aria-labelledby="support-project-title"
        className="max-w-lg sm:max-w-lg gap-0 p-6"
      >
        <h2 id="support-project-title" className="text-xl font-semibold text-[color:var(--wb-ink)]">
          {t('support.title')}
        </h2>
        <p className="mt-3 text-sm leading-6 text-[color:var(--wb-muted)]">{t('support.intro')}</p>
        <p className="mt-3 text-sm leading-6 text-[color:var(--wb-muted)]">
          {t('support.optional')}
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {SUPPORT_LINKS.map((link) => (
            <Button
              key={link.href}
              asChild
              size="lg"
              variant={link.tone === 'primary' ? 'default' : 'ghost'}
              className="px-4 text-sm font-semibold"
            >
              <a href={link.href} target="_blank" rel="noopener noreferrer">
                {t(link.labelKey)}
                <span className="sr-only"> {t('support.newTab')}</span>
              </a>
            </Button>
          ))}
        </div>
        <p className="mt-4 text-sm leading-6 text-[color:var(--wb-muted)]">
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
        <Button
          variant="secondary"
          type="button"
          onClick={onClose}
          size="lg"
          className="mt-5 px-4 text-sm font-semibold"
        >
          {t('onboarding.back')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
