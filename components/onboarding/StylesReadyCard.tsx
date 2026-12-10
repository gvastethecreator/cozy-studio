import { Button } from '@/components/ui/button';
import {
  IconArrowRight as ArrowRight,
  IconPaletteFilled as Palette,
  IconRefresh as RefreshCw,
  IconSettingsFilled as Settings,
} from '@tabler/icons-react';
import React from 'react';
import { useDefaultStylePack } from '../../hooks/useDefaultStylePack';
import { useT } from '../../lib/i18n';
import { isInstalledStylePack } from '../../lib/installedStylePacks';
import { listInstalledExtensions } from '../../services/studio-api/extensions';
import {
  OnboardingSectionCard,
  OnboardingStatusPill,
  type OnboardingPillTone,
} from './OnboardingPrimitives';

interface StylePackListing {
  packs: number;
  styles: number;
  /** Installed packs this page has not loaded yet: Studio loads them at startup (ADR 0011). */
  unloaded: { name: string; styles: number }[];
}

/** Card 3: Style packs status, Re-check setup, Open Studio Settings, and Start Creating CTA. */
export function StylesReadyCard({
  isOpen,
  offline,
  isReady,
  isChecking,
  onReCheck,
  onOpenSettings,
  onOpenStylePacks,
  onComplete,
}: {
  isOpen: boolean;
  offline: boolean;
  isReady: boolean;
  isChecking: boolean;
  onReCheck: () => void;
  onOpenSettings: () => void;
  onOpenStylePacks: () => void;
  onComplete: () => void;
}) {
  const { t } = useT();
  const [listing, setListing] = React.useState<StylePackListing | 'loading' | 'error'>('loading');
  const empty = typeof listing === 'object' && listing.packs === 0;
  // With no pack yet, Studio installs the default starter pack in the background; follow its progress.
  const defaultPack = useDefaultStylePack(isOpen && !offline && empty);
  const defaultPackInstalled = defaultPack?.state === 'installed';

  React.useEffect(() => {
    if (!isOpen || offline) return;
    const controller = new AbortController();
    setListing('loading');
    listInstalledExtensions({ signal: controller.signal })
      .then(({ extensions }) => {
        const packs = extensions.flatMap((item) =>
          item.kind === 'style-pack' ? [item.stylePack] : [],
        );
        setListing({
          packs: packs.length,
          styles: packs.reduce((total, pack) => total + pack.presetCount, 0),
          unloaded: packs
            .filter((pack) => !isInstalledStylePack(pack.id))
            .map((pack) => ({ name: pack.name, styles: pack.presetCount })),
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setListing('error');
      });
    return () => controller.abort();
  }, [isOpen, offline, defaultPackInstalled]);

  let packPill: { tone: OnboardingPillTone; label: string };
  let packDetail: string;
  let packAction: React.ReactNode = null;

  if (offline) {
    packPill = { tone: 'muted', label: 'Offline' };
    packDetail = 'Style pack checks resume once the local server answers.';
  } else if (listing === 'loading') {
    packPill = { tone: 'checking', label: t('onboarding.status.checking') };
    packDetail = t('onboarding.stylePacks.checking');
  } else if (listing === 'error') {
    packPill = { tone: 'error', label: t('onboarding.status.unavailable') };
    packDetail = t('onboarding.stylePacks.error');
    packAction = (
      <Button variant="secondary" size="sm" type="button" onClick={onOpenStylePacks}>
        {t('onboarding.stylePacks.open')}
      </Button>
    );
  } else if (listing.unloaded.length > 0) {
    const [first] = listing.unloaded;
    packPill = { tone: 'warning', label: t('onboarding.status.reloadNeeded') };
    packDetail =
      listing.unloaded.length === 1
        ? t('onboarding.stylePacks.reloadOne', { name: first.name, count: first.styles })
        : t('onboarding.stylePacks.reloadMany', {
            count: listing.unloaded.reduce((total, pack) => total + pack.styles, 0),
          });
    packAction = (
      <Button
        variant="default"
        size="sm"
        type="button"
        onClick={() => window.location.reload()}
        className="gap-1.5"
      >
        <RefreshCw width={14} height={14} aria-hidden="true" />
        {t('onboarding.stylePacks.reload')}
      </Button>
    );
  } else if (listing.packs > 0) {
    packPill = { tone: 'ready', label: t('onboarding.status.ready') };
    packDetail = t('onboarding.stylePacks.ready', {
      count: listing.packs,
      styles: listing.styles,
    });
    packAction = (
      <Button variant="secondary" size="sm" type="button" onClick={onOpenStylePacks}>
        {t('onboarding.manage')}
      </Button>
    );
  } else if (defaultPack === null || defaultPackInstalled) {
    packPill = { tone: 'checking', label: t('onboarding.status.checking') };
    packDetail = t('onboarding.stylePacks.checking');
  } else if (defaultPack.state === 'installing') {
    packPill = { tone: 'info', label: t('onboarding.status.installing') };
    packDetail = t('onboarding.stylePacks.installing');
  } else {
    packPill = { tone: 'muted', label: t('onboarding.status.notInstalled') };
    packDetail =
      defaultPack.state === 'failed' || defaultPack.state === 'unavailable'
        ? t('onboarding.stylePacks.failed')
        : t('onboarding.stylePacks.empty');
    packAction = (
      <Button variant="default" size="sm" type="button" onClick={onOpenStylePacks}>
        {t('onboarding.stylePacks.get')}
      </Button>
    );
  }

  const cardStatus: { tone: OnboardingPillTone; label: string } = offline
    ? { tone: 'error', label: 'Offline' }
    : isReady
      ? { tone: 'ready', label: 'Ready to create' }
      : { tone: 'warning', label: 'Setup in progress' };

  return (
    <OnboardingSectionCard
      step={3}
      icon={<Palette width={18} height={18} />}
      title="Styles & Ready to Create"
      subtitle="Verify installed style packs, re-check readiness, or jump into Studio."
      status={cardStatus}
    >
      <div className="grid gap-3">
        <div className="flex flex-col gap-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-[color:var(--wb-ink)]">
                {t('onboarding.stylePacks.title')}
              </span>
              <OnboardingStatusPill tone={packPill.tone} label={packPill.label} />
            </div>
            <p className="mt-1 text-xs leading-5 text-[color:var(--wb-muted)]">{packDetail}</p>
          </div>
          {packAction ? <div className="shrink-0">{packAction}</div> : null}
        </div>

        <div className="flex flex-col gap-2.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-[color:var(--wb-muted)]">
            {isReady
              ? 'Studio Library, provider authentication, and runtime checks are passing.'
              : 'Complete the highlighted setup or sign-in card above, then re-check setup.'}
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={isChecking}
              onClick={onReCheck}
              className="gap-1.5"
            >
              <RefreshCw
                width={14}
                height={14}
                className={isChecking ? 'animate-spin' : undefined}
              />
              Re-check setup
            </Button>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={onOpenSettings}
              className="gap-1.5"
            >
              <Settings width={14} height={14} />
              Open Studio Settings
            </Button>
            {isReady ? (
              <Button
                variant="default"
                size="sm"
                type="button"
                onClick={onComplete}
                className="gap-1.5"
              >
                Start Creating
                <ArrowRight width={14} height={14} />
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </OnboardingSectionCard>
  );
}
