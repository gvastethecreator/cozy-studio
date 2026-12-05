import React from 'react';
import { useT } from '../../../lib/i18n';
import { useAppStore } from '../contexts/AppContext';
import { Button } from './ui/Button';

/** A failed analysis stays here with its cause until it is retried or dismissed. */
export const AnalysisErrorBanner: React.FC = () => {
  const { t } = useT();
  const { analysisError, setAnalysisError, currentSession, isAnalyzing, performAnalysis } =
    useAppStore();
  if (!analysisError || isAnalyzing || analysisError.sessionId !== currentSession?.id) return null;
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
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void performAnalysis(analysisError.params)}>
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
  const { pendingMedia, setPendingMedia, createSessionWithMedia } = useAppStore();
  if (!pendingMedia) return null;
  const close = () => setPendingMedia(null);
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="pw-new-session-title"
      className="studio-scrim absolute inset-0 z-[240] grid place-items-center p-4"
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
    </div>
  );
};
