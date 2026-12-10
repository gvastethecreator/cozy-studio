import { memo, useEffect, useMemo, useState } from 'react';
import { useT } from '../../../lib/i18n';
import { describeComparisonReference } from '../services/ai/analysisRequest';
import { runScopedAnalysis } from '../services/ai/scopedAnalysisRun';
import { describeAnalysisError } from '../store/analysisError';
import { resultMedia, useCompareStore } from '../store/compareStore';
import { getCurrentSession, useCurrentSessionSelect } from '../store/currentSession';
import { sessionImageKey, useWorkspaceStore } from '../store/workspaceStore';
import {
  MediaType,
  type AnalysisComparison,
  type MeasuredImage,
  type PromptResult,
  type UploadedMedia,
} from '../types';
import { CopyButton } from './MarkdownRenderer';
import { CompareDeltaBars } from './report/charts/CompareDeltaBars';
import { comparePalettes, deltaLevel } from './report/charts/comparePalettes';
import { Button } from './ui/Button';
import { Select } from './ui/Form';

/** The three differences the agent found, in the order a person fixes them. */
const DIFFS = [
  ['palette_diff', 'promptWizard.compare.paletteDiff'],
  ['light_diff', 'promptWizard.compare.lightDiff'],
  ['composition_diff', 'promptWizard.compare.compositionDiff'],
] as const;

/**
 * The saved comparison of one result. The summary is the overall ΔE between the reference colors
 * and the colors of the compared result (measured now, never stored) and the corrected prompt;
 * "See detail" opens what differs and the bar of each color.
 */
export const ComparisonView = memo(function ComparisonView({
  comparison,
  media,
  measured,
  onUseCorrected,
}: {
  comparison: AnalysisComparison;
  /** The reference image of the session and what was measured on it when the session loaded. */
  media: UploadedMedia | undefined;
  measured: MeasuredImage | undefined;
  onUseCorrected?: (prompt: string) => void;
}) {
  const { t } = useT();
  const referenceKey = sessionImageKey(media);
  const resultKey = comparison.catalogImageId;
  const measureById = useCompareStore((state) => state.measureById);
  const reference = useCompareStore((state) =>
    referenceKey ? state.images[referenceKey] : undefined,
  );
  const result = useCompareStore((state) => (resultKey ? state.images[resultKey] : undefined));
  useEffect(() => {
    // The reference was measured when the session loaded; read it again only when it was not.
    if (referenceKey && !measured) void measureById(referenceKey);
    if (resultKey) void measureById(resultKey);
  }, [measureById, referenceKey, resultKey, measured]);
  const referenceMeasured = measured ?? reference?.measured;
  const resultState = !resultKey
    ? 'failed'
    : !result || result.status === 'loading'
      ? 'loading'
      : result.status === 'ready'
        ? 'ready'
        : 'failed';
  const overall = useMemo(
    () =>
      referenceMeasured?.palette.length && result?.measured?.palette.length
        ? comparePalettes(referenceMeasured.palette, result.measured.palette).overall
        : null,
    [referenceMeasured, result?.measured],
  );
  const [detailOpen, setDetailOpen] = useState(false);
  return (
    <div className="space-y-3">
      <p role="status" className="text-xs text-app-muted" data-testid="compare-summary-delta">
        {overall !== null
          ? t('promptWizard.compare.bars.total', {
              value: overall.toFixed(3),
              level: t(`promptWizard.compare.bars.level.${deltaLevel(overall)}`),
            })
          : t(
              resultState === 'loading'
                ? 'promptWizard.compare.bars.loading'
                : 'promptWizard.compare.bars.failed',
            )}
      </p>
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
      <details onToggle={(event) => setDetailOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer text-xs text-app-accent">
          {t('promptWizard.compare.detail')}
        </summary>
        {detailOpen && (
          <div className="mt-3 space-y-3">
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
          </div>
        )}
      </details>
    </div>
  );
});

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
  const media = useCurrentSessionSelect((session) => session?.media);
  const measured = useCurrentSessionSelect((session) => session?.measured);
  const hasSession = useCurrentSessionSelect((session) => session !== null);
  const resultIds = useMemo(
    () => [...(prompt.cozyGenerations?.at(-1)?.catalogImageIds ?? [])],
    [prompt.cozyGenerations],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const resultId =
    picked && resultIds.includes(picked) ? picked : (resultIds[resultIds.length - 1] ?? null);
  const running = useCompareStore((state) => Boolean(state.running[prompt.id]));
  const error = useCompareStore((state) => state.errors[prompt.id] ?? null);
  if (!hasSession) return null;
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
    const session = getCurrentSession();
    if (blocked || running || !resultId || !media || !session) return;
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
          <Select
            aria-label={t('promptWizard.compare.result')}
            value={resultId ?? ''}
            disabled={running || disabled}
            onValueChange={setPicked}
            className="min-h-(--control-height) text-xs"
            options={resultIds.map((id, index) => ({
              value: id,
              label: t('promptWizard.compare.resultOption', { index: index + 1 }),
            }))}
          />
        )}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="min-h-(--control-height)"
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
          media={media}
          measured={measured}
          onUseCorrected={onUseCorrected}
        />
      )}
    </section>
  );
}
