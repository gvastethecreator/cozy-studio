import React from 'react';
import { useT } from '../../../lib/i18n';
import { createSessionWithMedia, performAnalysis } from '../store';
import { useAnalysisStore } from '../store/analysisStore';
import { useUIStore } from '../store/uiStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { Button } from './ui/Button';
import { MAX_AGENT_TIMEOUT_MS, isAnalysisTimeoutOverride } from '../domain/analysis/limits';

/** 102 s → 1:42. */
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;

/**
 * A failed analysis stays here with its cause until it is retried or dismissed. After a cut
 * (deadline reached) Retry also offers less effort or more time, for that attempt only.
 */
export const AnalysisErrorBanner: React.FC = () => {
  const { t } = useT();
  const analysisError = useUIStore((state) => state.analysisError);
  const setAnalysisError = useUIStore((state) => state.setAnalysisError);
  const currentSessionId = useWorkspaceStore((state) => state.currentSessionId);
  const isAnalyzing = useAnalysisStore((state) => state.isAnalyzing);
  if (!analysisError || isAnalyzing || analysisError.sessionId !== currentSessionId) return null;
  const { providerId, attempt, params } = analysisError;
  const retry = (next?: typeof attempt) => void performAnalysis(params, next ?? attempt);
  const canLighten =
    analysisError.timedOut && providerId === 'claude-code' && attempt?.effort !== 'low';
  const canExtend =
    analysisError.timedOut &&
    isAnalysisTimeoutOverride(providerId, MAX_AGENT_TIMEOUT_MS) &&
    attempt?.timeoutMs !== MAX_AGENT_TIMEOUT_MS;
  return (
    <div
      role="alert"
      className="absolute inset-x-3 top-3 z-30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-app-danger/40 bg-app-surface p-3 shadow-lg"
    >
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-semibold text-app-text">
          {t('promptWizard.analysis.error.title')}
        </p>
        <p className="mt-1 text-xs text-app-muted [overflow-wrap:anywhere]">
          {analysisError.message}
        </p>
        {analysisError.detail && (
          <p className="mt-1 text-xs text-app-muted [overflow-wrap:anywhere]">
            {analysisError.detail}
          </p>
        )}
        {analysisError.elapsedSeconds !== undefined && analysisError.elapsedSeconds > 0 && (
          <p className="mt-1 text-xs text-app-muted">
            {t('promptWizard.flow.error.ran', { time: clock(analysisError.elapsedSeconds) })}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {canLighten && (
          <Button size="sm" onClick={() => retry({ ...attempt, effort: 'low' })}>
            {t('promptWizard.flow.error.retryLighter')}
          </Button>
        )}
        {canExtend && (
          <Button
            size="sm"
            variant={canLighten ? 'secondary' : undefined}
            onClick={() => retry({ ...attempt, timeoutMs: MAX_AGENT_TIMEOUT_MS })}
          >
            {t('promptWizard.flow.error.retryLonger', {
              limit: clock(MAX_AGENT_TIMEOUT_MS / 1000),
            })}
          </Button>
        )}
        <Button
          size="sm"
          variant={canLighten || canExtend ? 'secondary' : undefined}
          onClick={() => retry()}
        >
          {t('promptWizard.analysis.error.retry')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setAnalysisError(null)}>
          {t('promptWizard.analysis.error.dismiss')}
        </Button>
      </div>
    </div>
  );
};

/** Asks before a new image for an analyzed session opens another session. */
export const NewSessionConfirm: React.FC = () => {
  const { t } = useT();
  const pendingMedia = useUIStore((state) => state.pendingMedia);
  const setPendingMedia = useUIStore((state) => state.setPendingMedia);
  if (!pendingMedia) return null;
  const close = () => setPendingMedia(null);
  return (
    <dialog
      open
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="pw-new-session-title"
      className="studio-scrim absolute inset-0 z-[240] m-0 grid h-full max-h-none w-full max-w-none place-items-center border-0 bg-transparent p-4"
      onKeyDown={(event) => event.key === 'Escape' && close()}
    >
      <div className="studio-surface wizard-card w-full max-w-sm space-y-3 p-4">
        <h2 id="pw-new-session-title" className="wizard-section-title">
          {t('promptWizard.analysis.newSession.title')}
        </h2>
        <p className="text-sm text-app-muted">{t('promptWizard.analysis.newSession.body')}</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {t('promptWizard.analysis.newSession.cancel')}
          </Button>
          <Button
            autoFocus
            onClick={() => {
              const media = pendingMedia;
              close();
              void createSessionWithMedia(media);
            }}
          >
            {t('promptWizard.analysis.newSession.confirm')}
          </Button>
        </div>
      </div>
    </dialog>
  );
};
