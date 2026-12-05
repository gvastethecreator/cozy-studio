import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../../lib/i18n';
import { useAppStore } from '../contexts/AppContext';
import { describeComparisonReference } from '../services/ai/analysisRequest';
import { runScopedAnalysis } from '../services/ai/scopedAnalysisRun';
import { describeAnalysisError } from '../store/analysisError';
import { resultMedia, useCompareStore } from '../store/compareStore';
import { sessionImageKey, useWorkspaceStore } from '../store/workspaceStore';
import { MediaType, type AnalysisComparison, type PromptResult, type Session } from '../types';
import { CopyButton } from './MarkdownRenderer';
import { CompareDeltaBars } from './report/charts/CompareDeltaBars';
import { Button } from './ui/Button';

/** The three differences the agent found, in the order a person fixes them. */
const DIFFS = [
  ['palette_diff', 'promptWizard.compare.paletteDiff'],
  ['light_diff', 'promptWizard.compare.lightDiff'],
  ['composition_diff', 'promptWizard.compare.compositionDiff'],
] as const;

/**
 * The saved comparison of one result: what differs, the ΔE bars between the reference colors and
 * the colors of the compared result (measured now, never stored) and the corrected prompt.
 */
export function ComparisonView({
  comparison,
  session,
  onUseCorrected,
}: {
  comparison: AnalysisComparison;
  session: Session;
  onUseCorrected?: (prompt: string) => void;
}) {
  const { t } = useT();
  const referenceKey = sessionImageKey(session.media);
  const resultKey = comparison.catalogImageId;
  const measureById = useCompareStore((state) => state.measureById);
  const reference = useCompareStore((state) =>
    referenceKey ? state.images[referenceKey] : undefined,
  );
  const result = useCompareStore((state) => (resultKey ? state.images[resultKey] : undefined));
  useEffect(() => {
    // The reference was measured when the session loaded; read it again only when it was not.
    if (referenceKey && !session.measured) void measureById(referenceKey);
    if (resultKey) void measureById(resultKey);
  }, [measureById, referenceKey, resultKey, session.measured]);
  const referenceMeasured = session.measured ?? reference?.measured;
  const resultState = !resultKey
    ? 'failed'
    : !result || result.status === 'loading'
      ? 'loading'
      : result.status === 'ready'
        ? 'ready'
        : 'failed';
  return (
    <div className="space-y-3">
      <dl className="space-y-2 text-sm">
        {DIFFS.map(([key, label]) => (
          <div key={key} className="space-y-0.5">
            <dt className="text-xs font-semibold text-app-muted">{t(label)}</dt>
            <dd className="leading-relaxed text-app-text">{comparison[key]}</dd>
          </div>
        ))}
      </dl>
      <CompareDeltaBars
        reference={referenceMeasured}
        result={result?.measured}
        state={resultState}
      />
      <div className="space-y-1.5 rounded-lg border border-app-line bg-app-inset p-3">
        <div className="flex items-center justify-between gap-2">
          <h5 className="text-xs font-semibold text-app-text">
            {t('promptWizard.compare.correctedPrompt')}
          </h5>
          <CopyButton
            text={comparison.corrected_prompt}
            label={t('promptWizard.compare.correctedPrompt')}
          />
        </div>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-app-text">
          {comparison.corrected_prompt}
        </p>
        {onUseCorrected && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => onUseCorrected(comparison.corrected_prompt)}
          >
            {t('promptWizard.compare.useCorrected')}
          </Button>
        )}
      </div>
    </div>
  );
}

export interface CompareWithReferenceProps {
  prompt: PromptResult;
  /** The prompt text the card shows now: the one that made the result. */
  promptText: string;
  disabled?: boolean;
  onUseCorrected?: (prompt: string) => void;
}

/** From a generated result, ask the session's agent to compare it with the reference. */
export function CompareWithReference({
  prompt,
  promptText,
  disabled = false,
  onUseCorrected,
}: CompareWithReferenceProps) {
  const { t } = useT();
  const { currentSession } = useAppStore();
  const resultIds = useMemo(
    () => [...(prompt.cozyGenerations?.at(-1)?.catalogImageIds ?? [])],
    [prompt.cozyGenerations],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const resultId =
    picked && resultIds.includes(picked) ? picked : (resultIds[resultIds.length - 1] ?? null);
  const running = useCompareStore((state) => Boolean(state.running[prompt.id]));
  const error = useCompareStore((state) => state.errors[prompt.id] ?? null);
  if (!currentSession) return null;
  const session = currentSession;
  const media = session.media;
  const blocked = !resultId
    ? t('promptWizard.compare.blocked.noResult')
    : !media || media.type !== MediaType.IMAGE || !sessionImageKey(media)
      ? t(
          media && media.type !== MediaType.IMAGE
            ? 'promptWizard.compare.blocked.video'
            : 'promptWizard.compare.blocked.noReference',
        )
      : !promptText.trim()
        ? t('promptWizard.compare.blocked.noPrompt')
        : null;

  const compare = async () => {
    if (blocked || running || !resultId || !media) return;
    const store = useCompareStore.getState();
    store.setRunning(prompt.id, true);
    store.setError(prompt.id, null);
    try {
      const result = await store.measureById(resultId);
      if (result.status === 'missing')
        throw new Error(t('promptWizard.compare.error.imageMissing'));
      if (result.status === 'unsupported')
        throw new Error(t('promptWizard.compare.error.imageType'));
      if (result.status !== 'ready') throw new Error(t('promptWizard.compare.error.generic'));
      const answer = await runScopedAnalysis({
        session,
        scope: 'comparison',
        input: {
          comparison: {
            prompt: promptText,
            reference: session.visualAnalysis
              ? describeComparisonReference(session.visualAnalysis)
              : 'No report data: judge from the reference image.',
          },
          referenceMedia: media,
        },
        media: resultMedia(resultId, result.mimeType || 'image/webp'),
      });
      if (answer.scope !== 'comparison') return;
      await useWorkspaceStore.getState().updateSessionById(session.id, (previous) => ({
        ...previous,
        results: previous.results.map((item) =>
          item.id === prompt.id
            ? {
                ...item,
                comparison: {
                  ...answer.comparison,
                  catalogImageId: resultId,
                  comparedAt: Date.now(),
                },
              }
            : item,
        ),
      }));
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') return;
      const info = describeAnalysisError(failure, '');
      store.setError(
        prompt.id,
        t('promptWizard.compare.error', {
          message: failure instanceof Error && failure.message ? failure.message : info.message,
        }),
      );
    } finally {
      store.setRunning(prompt.id, false);
    }
  };

  return (
    <section
      aria-label={t('promptWizard.compare.title')}
      className="min-w-0 space-y-3 rounded-xl border border-app-line bg-app-inset/50 p-3"
    >
      <div className="space-y-0.5">
        <h4 className="text-xs font-semibold text-app-text">{t('promptWizard.compare.title')}</h4>
        <p className="text-xs leading-relaxed text-app-muted">{t('promptWizard.compare.intro')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {resultIds.length > 1 && (
          <select
            aria-label={t('promptWizard.compare.result')}
            value={resultId ?? ''}
            disabled={running || disabled}
            onChange={(event) => setPicked(event.target.value)}
            className="studio-field min-h-11 text-xs"
          >
            {resultIds.map((id, index) => (
              <option key={id} value={id}>
                {t('promptWizard.compare.resultOption', { index: index + 1 })}
              </option>
            ))}
          </select>
        )}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="min-h-11"
          onClick={() => void compare()}
          isLoading={running}
          disabled={Boolean(blocked) || running || disabled}
          title={blocked ?? undefined}
        >
          {running
            ? t('promptWizard.compare.running')
            : prompt.comparison
              ? t('promptWizard.compare.again')
              : t('promptWizard.compare.button')}
        </Button>
      </div>
      {blocked && !prompt.comparison && <p className="text-xs text-app-muted">{blocked}</p>}
      {error && (
        <p role="alert" className="text-xs leading-relaxed text-app-danger">
          {error}
        </p>
      )}
      {prompt.comparison && (
        <ComparisonView
          comparison={prompt.comparison}
          session={session}
          onUseCorrected={onUseCorrected}
        />
      )}
    </section>
  );
}
