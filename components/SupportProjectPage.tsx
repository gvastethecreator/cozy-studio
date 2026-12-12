import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';

const SUPPORT_LINKS = [
  {
    href: 'https://github.com/sponsors/gvastethecreator/',
    label: 'Support on GitHub',
    tone: 'primary',
  },
  {
    href: 'https://ko-fi.com/gvaste',
    label: 'Buy me a coffee',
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
          Help keep Cozy Studio moving.
        </h2>
        <p className="mt-3 text-sm leading-6 text-[color:var(--wb-muted)]">
          Cozy Studio is an independent, open-source project. Your support helps make time for
          development, bug fixes, integration testing, and documentation.
        </p>
        <p className="mt-3 text-sm leading-6 text-[color:var(--wb-muted)]">
          Contributions are optional. You do not need to donate to use the app, and supporting Cozy
          does not buy image-generation credits.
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
                {link.label}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </Button>
          ))}
        </div>
        <p className="mt-4 text-sm leading-6 text-[color:var(--wb-muted)]">
          You can also help by{' '}
          <a
            href="https://github.com/gvastethecreator/cozy-studio/issues"
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            reporting a clear bug
          </a>
          , improving documentation, or sharing what you make.
        </p>
        <Button
          variant="secondary"
          type="button"
          onClick={onClose}
          size="lg"
          className="mt-5 px-4 text-sm font-semibold"
        >
          Back
        </Button>
      </DialogContent>
    </Dialog>
  );
}
