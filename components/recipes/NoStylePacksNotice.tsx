import { IconPaletteFilled as Palette } from '@tabler/icons-react';
import { useDefaultStylePack } from '../../hooks/useDefaultStylePack';
import { useT } from '../../lib/i18n';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { EmptyState } from '../EmptyState';

/** Shown where styles would be listed while Studio has no style pack installed (ADR 0011). */
export function NoStylePacksNotice({ compact = false }: { compact?: boolean }) {
  const { t } = useT();
  const defaultPack = useDefaultStylePack(true);
  const installing = defaultPack?.state === 'installing';
  const installed = defaultPack?.state === 'installed';
  return (
    <EmptyState
      role="status"
      size={compact ? 'compact' : 'page'}
      className="rounded-[var(--wb-radius)]"
      icon={<Palette />}
      title={
        installing
          ? t('stylePacks.notice.titleInstalling')
          : installed
            ? t('stylePacks.notice.titleInstalled')
            : t('stylePacks.notice.title')
      }
      info={
        installing
          ? t('stylePacks.notice.installing')
          : installed
            ? t('stylePacks.notice.installed')
            : t('stylePacks.notice.empty')
      }
      actions={
        installing
          ? undefined
          : [
              installed
                ? {
                    label: t('onboarding.stylePacks.reload'),
                    variant: 'default',
                    onClick: () => window.location.reload(),
                  }
                : {
                    label: t('onboarding.stylePacks.get'),
                    variant: 'default',
                    tooltip: t('emptyState.styles.getPacksTip'),
                    onClick: () => openStudioSettings('styles'),
                  },
            ]
      }
    />
  );
}
