import { Button } from '@/components/ui/button';
import {
  IconCheck as Check,
  IconCircleCheckFilled as CircleCheck,
  IconInboxFilled as Inbox,
  IconInfoCircle as Info,
} from '@tabler/icons-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { InputStoreMoveResult, InputStoreStatus } from '../../packages/shared/src';
import { useT } from '../../lib/i18n';
import Tooltip from '../StudioTooltip';

/** "Not now" hides the notice for this session, until the number of images to move changes. */
const DISMISS_KEY = 'cozy.inputStoreNotice.dismissedCount';

function readDismissedCount() {
  try {
    const value = window.sessionStorage.getItem(DISMISS_KEY);
    return value === null ? null : Number(value);
  } catch {
    return null;
  }
}

function writeDismissedCount(count: number) {
  try {
    window.sessionStorage.setItem(DISMISS_KEY, String(count));
  } catch {
    // Without storage the notice only hides until the panel closes.
  }
}

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Keeps the last content mounted while the notice animates closed. */
function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  const lastChildren = useRef(children);
  if (open) lastChildren.current = children;
  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = window.requestAnimationFrame(() => setShown(true));
      return () => window.cancelAnimationFrame(frame);
    }
    setShown(false);
    if (prefersReducedMotion()) setMounted(false);
    return undefined;
  }, [open]);
  if (!mounted) return null;
  return (
    <div
      className="settings-notice-collapse"
      data-open={shown}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && !open) setMounted(false);
      }}
    >
      <div className="min-h-0">{lastChildren.current}</div>
    </div>
  );
}

export function InputStoreNotice({
  status,
  moving,
  result,
  error,
  disabled,
  onRetry,
  onMove,
  onDismissResult,
}: {
  status: InputStoreStatus | null;
  moving: boolean;
  result: InputStoreMoveResult | null;
  error: string | null;
  disabled: boolean;
  onRetry: () => void;
  onMove: () => void;
  onDismissResult: () => void;
}) {
  const { t, formatBytes } = useT();
  const [dismissedCount, setDismissedCount] = useState(readDismissedCount);
  const legacyFiles = status?.legacy.files ?? 0;
  const view = moving
    ? 'moving'
    : result
      ? 'done'
      : status?.moveRecommended && dismissedCount !== legacyFiles
        ? 'recommend'
        : null;

  const safety = (
    <ul className="settings-notice-checks">
      {(
        [
          'settings.inputNotice.safeImages',
          'settings.inputNotice.safeJobs',
          'settings.inputNotice.safeLinks',
        ] as const
      ).map((key) => (
        <li key={key}>
          <Check width={13} height={13} aria-hidden="true" />
          {t(key)}
        </li>
      ))}
    </ul>
  );

  let body: ReactNode = null;
  if (view === 'recommend') {
    body = (
      <section className="settings-notice" aria-label={t('settings.inputNotice.label')}>
        <span className="settings-notice-icon">
          <Inbox width={18} height={18} aria-hidden="true" />
        </span>
        <div className="grid min-w-0 gap-1">
          <div className="flex min-w-0 items-center gap-(--space-2) text-sm font-semibold text-[color:var(--wb-ink)]">
            {t('settings.inputNotice.title', { count: legacyFiles })}
            <Tooltip content={t('settings.inputNotice.what')} position="top">
              <button
                type="button"
                className="settings-notice-info"
                aria-label={t('settings.inputNotice.what')}
              >
                <Info width={14} height={14} aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
          <p className="text-xs text-[color:var(--wb-muted)]">
            {t('settings.inputNotice.why', {
              count: legacyFiles,
              size: formatBytes(status?.legacy.bytes ?? 0),
            })}
          </p>
          {safety}
          {error ? (
            <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
              {error}
            </p>
          ) : null}
        </div>
        <div className="settings-notice-actions">
          <Button
            type="button"
            size="sm"
            data-tooltip={t('settings.inputNotice.moveHint')}
            disabled={disabled}
            onClick={onMove}
          >
            {t('settings.inputNotice.move', { count: legacyFiles })}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-tooltip={t('settings.inputNotice.notNowHint')}
            onClick={() => {
              writeDismissedCount(legacyFiles);
              setDismissedCount(legacyFiles);
            }}
          >
            {t('settings.inputNotice.notNow')}
          </Button>
        </div>
      </section>
    );
  } else if (view === 'moving') {
    body = (
      <section className="settings-notice" aria-label={t('settings.inputNotice.label')} aria-busy>
        <span className="settings-notice-icon">
          <Inbox width={18} height={18} aria-hidden="true" />
        </span>
        <div className="grid min-w-0 gap-(--space-2)">
          <div className="text-sm font-semibold text-[color:var(--wb-ink)]" role="status">
            {t('settings.inputNotice.moving', { count: legacyFiles })}
          </div>
          <ol className="settings-notice-steps">
            {(
              [
                'settings.inputNotice.stepCopy',
                'settings.inputNotice.stepUpdate',
                'settings.inputNotice.stepRemove',
              ] as const
            ).map((key) => (
              <li key={key}>
                <span className="settings-notice-step-dot" aria-hidden="true" />
                {t(key)}
              </li>
            ))}
          </ol>
          <div className="settings-notice-bar" aria-hidden="true">
            <span />
          </div>
        </div>
      </section>
    );
  } else if (view === 'done' && result) {
    body = (
      <section
        className="settings-notice"
        data-tone="success"
        aria-label={t('settings.inputNotice.label')}
      >
        <span className="settings-notice-icon">
          <CircleCheck width={18} height={18} aria-hidden="true" />
        </span>
        <div className="grid min-w-0 gap-1" role="status">
          <div className="text-sm font-semibold text-[color:var(--wb-ink)]">
            {result.skipped.length > 0
              ? t('settings.inputNotice.doneSome', { count: result.skipped.length })
              : t('settings.inputNotice.done')}
          </div>
          <p className="text-xs text-[color:var(--wb-muted)]">
            {t('settings.inputNotice.doneSummary', { count: result.moved })}
          </p>
        </div>
        <div className="settings-notice-actions">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-tooltip={t('settings.inputNotice.dismissHint')}
            onClick={onDismissResult}
          >
            {t('settings.inputNotice.dismiss')}
          </Button>
        </div>
      </section>
    );
  }

  // A failed status read has no files to offer: still say why nothing showed.
  if (body === null && error) {
    body = (
      <section className="settings-notice" aria-label={t('settings.inputNotice.label')}>
        <span className="settings-notice-icon">
          <Inbox width={18} height={18} aria-hidden="true" />
        </span>
        <div className="grid min-w-0 gap-1">
          <div className="text-sm font-semibold">{t('settings.inputNotice.label')}</div>
          <p role="alert" className="text-xs wrap-anywhere text-[color:var(--wb-danger)]">
            {error}
          </p>
        </div>
        <div className="settings-notice-actions">
          <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onRetry}>
            {t('settings.retry')}
          </Button>
        </div>
      </section>
    );
  }

  return <Collapse open={body !== null}>{body}</Collapse>;
}
