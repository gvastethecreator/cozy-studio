import type { JobEventRecord } from '../packages/shared/src';
import {
  projectSubscriptionHttpDiagnostic,
  type SubscriptionHttpDiagnostic,
} from '../packages/shared/src/subscriptionHttpDiagnostic';
import { getLanguage, t } from './i18n';
import type { MessageKey } from './i18n/en';

const CATEGORY_LABEL: Record<SubscriptionHttpDiagnostic['classification']['category'], MessageKey> =
  {
    source_limit: 'httpDiag.category.sourceLimit',
    rate_limit: 'httpDiag.category.rateLimit',
    invalid_grant: 'httpDiag.category.invalidGrant',
    entitlement_denied: 'httpDiag.category.denied',
    moderation: 'httpDiag.category.moderation',
    http_error: 'httpDiag.category.httpError',
    invalid_request: 'httpDiag.category.invalidRequest',
    unknown: 'httpDiag.unknown',
  };

const BASIS_LABEL: Record<SubscriptionHttpDiagnostic['classification']['basis'], MessageKey> = {
  structured_code: 'httpDiag.basis.code',
  http_status: 'httpDiag.basis.status',
  message_heuristic: 'httpDiag.basis.message',
  none: 'httpDiag.basis.none',
};

const INSTANT_FORMAT: Intl.DateTimeFormatOptions = {
  timeZone: 'America/Argentina/Buenos_Aires',
  hour: '2-digit',
  minute: '2-digit',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hourCycle: 'h23',
};

export function readLatestSubscriptionHttpDiagnostic(
  events: readonly Pick<JobEventRecord, 'type' | 'metadata'>[],
): SubscriptionHttpDiagnostic | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event || (event.type !== 'job.failed' && event.type !== 'job.needs_review')) continue;
    return projectSubscriptionHttpDiagnostic(event.metadata?.diagnostic);
  }
  return null;
}

function formatReportedInstant(iso: string) {
  const utc = `${iso} UTC`;
  try {
    const local = new Intl.DateTimeFormat(
      getLanguage() === 'es' ? 'es' : 'en-GB',
      INSTANT_FORMAT,
    ).format(new Date(iso));
    return `${utc} (${local}, America/Argentina/Buenos_Aires)`;
  } catch {
    return utc;
  }
}

function reportedWindow(minutes: number) {
  const days = minutes / 1440;
  if (Number.isInteger(days) && days > 0) {
    return t('httpDiag.minutesDays', { minutes: String(minutes), count: days });
  }
  return t('httpDiag.minutes', { minutes: String(minutes) });
}

export function describeSubscriptionHttpDiagnostic(value: unknown, nowMs = Date.now()) {
  const diagnostic = projectSubscriptionHttpDiagnostic(value);
  if (!diagnostic) return null;
  const { classification, retryAfter, reset, httpStatus } = diagnostic;
  const providerTokens = [
    classification.providerCode ? t('httpDiag.code', { code: classification.providerCode }) : '',
    classification.providerType ? t('httpDiag.type', { type: classification.providerType }) : '',
  ].filter(Boolean);
  const minimumWait =
    retryAfter.status === 'parsed'
      ? t('httpDiag.wait.parsed', {
          seconds: String(retryAfter.seconds),
          when: formatReportedInstant(retryAfter.notBeforeUtc ?? diagnostic.receivedAt),
        })
      : retryAfter.status === 'invalid'
        ? t('httpDiag.wait.invalid')
        : t('httpDiag.wait.none');
  const unverifiedResetPaths = reset.candidates
    .filter((candidate) => candidate.status === 'unit_unknown')
    .map((candidate) => candidate.path);
  let resetText = t('httpDiag.reset.none');
  if (reset.status === 'conflicting' || reset.agreement === 'conflicting') {
    resetText = t('httpDiag.reset.conflict');
  } else if (reset.status === 'unknown' && unverifiedResetPaths.length > 0) {
    resetText = t('httpDiag.reset.unit', { fields: unverifiedResetPaths.join(', ') });
  } else if (
    reset.atUtc &&
    (reset.status === 'reported_future' || reset.status === 'reported_past')
  ) {
    const when = formatReportedInstant(reset.atUtc);
    resetText =
      Date.parse(reset.atUtc) <= nowMs
        ? t('httpDiag.reset.passed', { when })
        : t('httpDiag.reset.future', { when });
  }
  const tokenText = providerTokens.length
    ? `. ${t('httpDiag.provider', { details: providerTokens.join('; ') })}`
    : '';
  const scope =
    reset.windowMinutes === null
      ? t('httpDiag.unknown')
      : [
          t('httpDiag.scope.window', { window: reportedWindow(reset.windowMinutes) }),
          reset.primaryUsedPercent === null
            ? ''
            : t('httpDiag.scope.used', { percent: String(reset.primaryUsedPercent) }),
          t('httpDiag.scope.bucket'),
        ]
          .filter(Boolean)
          .join(' ');
  return {
    classification: `${t(CATEGORY_LABEL[classification.category])} (${classification.category}, ${classification.confidence})${tokenText}`,
    basis: t(BASIS_LABEL[classification.basis]),
    httpStatus: httpStatus === null ? t('httpDiag.unknown') : String(httpStatus),
    minimumWait,
    reset: resetText,
    scope,
    copyText: JSON.stringify(diagnostic, null, 2),
  };
}
