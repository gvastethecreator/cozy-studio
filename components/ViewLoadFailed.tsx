import { IconAlertTriangle } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useT } from '../lib/i18n';
import { getStudioHealth } from '../services/studio-api/runtime';
import { EmptyState } from './EmptyState';
import { StudioOffline } from './StudioOffline';
import { LazySurfaceFallback } from './ui/LazySurfaceFallback';

/** True when the browser could not fetch the code of a view, not when the view itself failed. */
export function isViewLoadError(error: Error | null) {
  return /dynamically imported module|importing a module script|unable to preload css/i.test(
    error?.message ?? '',
  );
}

/**
 * A view whose code did not arrive. With the server down this is the offline screen; once it
 * answers, only a reload can fetch the view, and the person decides when.
 */
export function ViewLoadFailed({ message }: { message: string }) {
  const { t } = useT();
  const [server, setServer] = useState<'checking' | 'up' | 'down'>('checking');
  const check = () =>
    void getStudioHealth(AbortSignal.timeout(5000)).then(
      () => setServer('up'),
      () => setServer('down'),
    );
  useEffect(check, []);
  if (server === 'checking')
    return (
      <LazySurfaceFallback
        label={t('errorBoundary.checking')}
        className="grid h-full min-h-40 place-items-center text-center"
      />
    );
  if (server === 'down') return <StudioOffline onRetry={check} />;
  return (
    <EmptyState
      role="alert"
      tone="error"
      icon={<IconAlertTriangle />}
      title={message}
      detail={t('errorBoundary.loadHint')}
      actions={[
        {
          label: t('errorBoundary.reload'),
          variant: 'default',
          onClick: () => window.location.reload(),
        },
      ]}
    />
  );
}
