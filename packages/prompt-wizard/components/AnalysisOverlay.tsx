import React, { useEffect, useRef } from 'react';
import { AnalysisLogEntry, AnalysisMetrics } from '../types';
import { IconTerminal, IconSearch, IconLoader } from './Icons';
import { SmartImage } from './ui/SmartImage';
import { formatTime, useT } from '../../../lib/i18n';
import type { WizardMessageKey } from '../i18n';
import { analysisPhaseLabel, useAnalysisStore } from '../store/analysisStore';
import { ElapsedClock } from './ElapsedClock';

/** 102 s → 1:42. */
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.max(0, Math.round(seconds) % 60)).padStart(2, '0')}`;

interface AnalysisOverlayProps {
  logs: AnalysisLogEntry[];
  metrics: AnalysisMetrics;
  sessionName?: string;
  mediaPreview?: string;
  onDismiss?: () => void;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const getFocusableElements = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getAttribute('aria-hidden') !== 'true',
  );

const inertOutsideModal = (modal: HTMLElement) => {
  const changedElements: HTMLElement[] = [];
  let current: HTMLElement | null = modal;

  while (
    current?.parentElement &&
    current.parentElement !== document.body &&
    !current.parentElement.classList.contains('prompt-wizard')
  ) {
    const parent: HTMLElement = current.parentElement;
    Array.from(parent.children).forEach((child) => {
      if (child === current || !(child instanceof HTMLElement) || child.inert) return;
      child.inert = true;
      changedElements.push(child);
    });
    current = parent;
  }

  return () => {
    changedElements.reverse().forEach((element) => {
      element.inert = false;
    });
  };
};

export const AnalysisOverlay: React.FC<AnalysisOverlayProps> = ({
  logs,
  metrics,
  sessionName,
  mediaPreview,
  onDismiss,
}) => {
  const logScrollRef = useRef<HTMLDivElement>(null);
  const followLogsRef = useRef(true);
  const overlayRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const { t } = useT();
  // The agent that runs this attempt, which can differ from the open session's choice.
  const agentName = useAnalysisStore((state) => state.agentName);
  const phase = useAnalysisStore((state) => state.phase);
  const deadlineMs = useAnalysisStore((state) => state.deadlineMs);
  const engine = useAnalysisStore((state) => state.engine);
  const skipWait = useAnalysisStore((state) => state.skipWait);
  const waitingForGpu = engine === 'waiting_gpu' || engine === 'waiting_comfy';

  useEffect(() => {
    const logScroll = logScrollRef.current;
    if (logScroll && followLogsRef.current) logScroll.scrollTop = logScroll.scrollHeight;
  }, [logs]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restoreOutside = inertOutsideModal(overlay);
    const focusInitialElement = () => {
      const firstFocusable = getFocusableElements(overlay)[0];
      (firstFocusable ?? overlay).focus({ preventScroll: true });
    };
    const frameId = requestAnimationFrame(focusInitialElement);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!onDismiss) return;
        event.preventDefault();
        onDismiss();
        return;
      }
      if (event.key !== 'Tab') return;

      if (!overlay.contains(document.activeElement)) {
        event.preventDefault();
        focusInitialElement();
        return;
      }

      const focusableElements = getFocusableElements(overlay);
      if (focusableElements.length === 0) {
        event.preventDefault();
        overlay.focus({ preventScroll: true });
        return;
      }

      const first = focusableElements[0];
      const last = focusableElements[focusableElements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(frameId);
      document.removeEventListener('keydown', handleKeyDown);
      restoreOutside();
      const previousFocus = previousFocusRef.current;
      const canRestorePreviousFocus = Boolean(
        previousFocus?.isConnected &&
        previousFocus !== document.body &&
        !previousFocus.closest('[inert]') &&
        !previousFocus.closest('[aria-hidden="true"]'),
      );
      const returnFocusTarget = canRestorePreviousFocus
        ? previousFocus
        : document.querySelector<HTMLElement>('[data-analysis-return-focus]');
      returnFocusTarget?.focus({ preventScroll: true });
    };
  }, [onDismiss]);

  const logTone: Record<string, string> = {
    ANÁLISIS: 'text-app-accent',
    GENERACIÓN: 'text-app-warning',
    SISTEMA: 'text-app-success',
  };
  // The subsystem is an internal id; the label follows Cozy's language.
  const logLabel: Record<AnalysisLogEntry['subsystem'], WizardMessageKey> = {
    ARCHIVO: 'promptWizard.analysis.log.file',
    ANÁLISIS: 'promptWizard.analysis.log.analysis',
    GENERACIÓN: 'promptWizard.analysis.log.generation',
    SISTEMA: 'promptWizard.analysis.log.system',
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        sessionName
          ? t('promptWizard.analysis.overlay.aria', { name: sessionName })
          : t('promptWizard.analysis.overlay.ariaNoName')
      }
      data-modal="analysis"
      ref={overlayRef}
      tabIndex={-1}
      className="studio-scrim wizard-analysis-overlay animate-fade-in absolute inset-0 z-[250] overflow-auto overscroll-contain p-3"
    >
      <div className="wizard-analysis-layout flex min-h-full flex-col gap-3">
        <div className="studio-surface wizard-card flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
            <IconLoader className="size-6 shrink-0 text-app-accent" />
            <div className="min-w-0">
              <h2 className="wizard-section-title">
                {t('promptWizard.analysis.overlay.title', { agent: agentName })}
              </h2>
              {phase ? (
                <p className="mt-1 text-xs text-app-muted">
                  <span role="status" className="font-semibold text-app-text">
                    {engine
                      ? t(`promptWizard.flow.engine.${engine}`)
                      : analysisPhaseLabel(phase, agentName)}
                  </span>
                  {' · '}
                  <ElapsedClock />
                </p>
              ) : (
                <p role="status" className="mt-1 text-xs text-app-muted [overflow-wrap:anywhere]">
                  {metrics.currentStep}
                </p>
              )}
              <p className="mt-1 text-xs text-app-muted">
                {t('promptWizard.analysis.overlay.hint')}
                {deadlineMs > 0 &&
                  ` ${t('promptWizard.flow.overlay.limit', { limit: clock(deadlineMs / 1000) })}`}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {waitingForGpu && skipWait && (
              <button
                type="button"
                onClick={skipWait}
                title={t('promptWizard.flow.engine.skipWaitHint')}
                className="studio-ghost-control"
              >
                {t('promptWizard.flow.engine.skipWait')}
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className="studio-ghost-control wizard-danger"
            >
              {t('promptWizard.analysis.overlay.cancel')}
            </button>
          </div>
        </div>

        <div className="wizard-analysis-body grid min-h-0 flex-1 gap-3">
          <div className="studio-well wizard-card wizard-analysis-media relative min-w-0">
            <div className="relative w-full h-full flex items-center justify-center bg-app-inset overflow-hidden">
              {mediaPreview ? (
                <SmartImage
                  src={mediaPreview}
                  className="w-full h-full object-contain z-10"
                  alt={t('promptWizard.analysis.overlay.previewAlt')}
                />
              ) : (
                <div className="absolute inset-0 grid content-center justify-items-center gap-2 text-app-muted">
                  <IconSearch className="size-5" />
                  <span className="text-xs">
                    {t('promptWizard.analysis.overlay.previewLoading')}
                  </span>
                </div>
              )}
            </div>
          </div>

          <section
            className="studio-surface wizard-card wizard-analysis-progress flex min-w-0 flex-col"
            aria-label={t('promptWizard.analysis.overlay.progress')}
          >
            <h3 className="wizard-section-title flex shrink-0 items-center gap-2 border-b border-app-line px-3 py-2">
              <IconTerminal className="size-4" aria-hidden="true" />
              {t('promptWizard.analysis.overlay.progress')}
            </h3>
            <div
              ref={logScrollRef}
              tabIndex={0}
              role="region"
              aria-label={t('promptWizard.analysis.overlay.log')}
              className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-3"
              onScroll={(event) => {
                const node = event.currentTarget;
                followLogsRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 16;
              }}
            >
              {logs.map((log) => (
                <div key={log.id} className="studio-list-row space-y-1 p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className={logTone[log.subsystem] ?? 'text-app-muted'}>
                      {t(logLabel[log.subsystem])}
                    </span>
                    <time
                      dateTime={new Date(log.timestamp).toISOString()}
                      className="font-mono text-app-muted"
                    >
                      {formatTime(log.timestamp, {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </time>
                  </div>
                  <p className="text-xs text-app-text [overflow-wrap:anywhere]">{log.message}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
