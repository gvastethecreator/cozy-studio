import { formatPercent, useT } from '../../../../../lib/i18n';

export interface MeasuredBadgeProps {
  /** `measured` comes from `session.measured.*`; everything else is an estimate. */
  kind: 'measured' | 'estimated';
  /** Agent confidence, 0–100. Only shown for estimates. */
  confidence?: number;
}

/** Filled dot for a measured value, dotted ring for an estimate with the agent's confidence. */
export function MeasuredBadge({ kind, confidence }: MeasuredBadgeProps) {
  const { t } = useT();
  const measured = kind === 'measured';
  const hasConfidence = !measured && typeof confidence === 'number';
  const label = measured
    ? t('promptWizard.sheet.measured')
    : hasConfidence
      ? t('promptWizard.sheet.estimatedWithConfidence', { confidence: formatPercent(confidence) })
      : t('promptWizard.sheet.estimated');
  const title = measured
    ? t('promptWizard.sheet.measuredHint')
    : hasConfidence
      ? t('promptWizard.sheet.estimatedConfidence', { confidence: formatPercent(confidence) })
      : t('promptWizard.sheet.estimatedHint');
  return (
    <span
      title={title}
      data-testid="measured-badge"
      data-kind={kind}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs font-semibold ${
        measured
          ? 'border-app-success/30 bg-app-success/10 text-app-success'
          : 'border-app-line bg-app-inset text-app-muted'
      }`}
    >
      <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
        {measured ? (
          <circle cx="4" cy="4" r="4" fill="currentColor" />
        ) : (
          <circle
            cx="4"
            cy="4"
            r="3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeDasharray="1.6 1.6"
          />
        )}
      </svg>
      {label}
    </span>
  );
}
