import { useEffect, useEffectEvent, useState } from 'react';
import { useT } from '../lib/i18n';
import { CozyMascot } from './CozyMascot';
import { EmptyState } from './EmptyState';

const RETRY_SECONDS = 5;

/** The local server does not answer: what to do, when Studio tries again, and the way to try now. */
export function StudioOffline({ onRetry, className }: { onRetry: () => void; className?: string }) {
  const { t } = useT();
  // Zero is the second in which the attempt runs; a dead local port refuses it at once.
  const [seconds, setSeconds] = useState(RETRY_SECONDS);
  const retry = useEffectEvent(() => onRetry());
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (seconds === 1) retry();
      setSeconds(seconds > 0 ? seconds - 1 : RETRY_SECONDS);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);
  return (
    <EmptyState
      className={className ? `studio-offline ${className}` : 'studio-offline'}
      role="alert"
      icon={<CozyMascot size={112} state="offline" />}
      title={t('library.offlineTitle')}
      detail={t('startup.offlineHint')}
      actions={[
        {
          label: t('startup.retry'),
          variant: 'default',
          onClick: () => {
            setSeconds(0);
            onRetry();
          },
        },
      ]}
    >
      <p className="studio-offline-countdown" aria-hidden="true">
        {seconds > 0
          ? t('startup.retryingIn', { seconds: String(seconds) })
          : t('startup.retrying')}
      </p>
    </EmptyState>
  );
}
