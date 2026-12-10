import { Button } from '@/components/ui/button';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import {
  IconCheck as Check,
  IconCopy as Copy,
  IconDatabaseFilled as Database,
  IconPhotoFilled as FileImage,
  IconRefresh as RefreshCw,
  IconShieldCheckFilled as ShieldCheck,
} from '@tabler/icons-react';
import { useMemo, useRef, useState } from 'react';
import { ConfirmationModal } from '../ConfirmationModal';
import type {
  StorageMaintenanceAuditReport,
  StorageMaintenanceCompactResult,
  StorageMaintenanceThumbnailBackfillResult,
  ToolingLogsPruneResult,
} from '../../packages/shared/src/storageMaintenance';
import { createStorageRepairPlanFromAudit } from '../../packages/shared/src/storageMaintenance';
import { useT } from '../../lib/i18n';
import type { MessageKey } from '../../lib/i18n/en';

const MAINTENANCE_MODE_LABELS = {
  'dry-run': 'settings.maintenance.modePreview',
  write: 'settings.maintenance.modeWrite',
} as const satisfies Record<StorageMaintenanceCompactResult['mode'], MessageKey>;

const DIAGNOSTIC_PROMPTS = [
  {
    id: 'missingImages',
    titleKey: 'settings.maintenance.prompt.missingImages.title',
    summaryKey: 'settings.maintenance.prompt.missingImages.summary',
    textKey: 'settings.maintenance.prompt.missingImages.text',
  },
  {
    id: 'duplicates',
    titleKey: 'settings.maintenance.prompt.duplicates.title',
    summaryKey: 'settings.maintenance.prompt.duplicates.summary',
    textKey: 'settings.maintenance.prompt.duplicates.text',
  },
  {
    id: 'brokenThumbnails',
    titleKey: 'settings.maintenance.prompt.brokenThumbnails.title',
    summaryKey: 'settings.maintenance.prompt.brokenThumbnails.summary',
    textKey: 'settings.maintenance.prompt.brokenThumbnails.text',
  },
  {
    id: 'dbSchema',
    titleKey: 'settings.maintenance.prompt.dbSchema.title',
    summaryKey: 'settings.maintenance.prompt.dbSchema.summary',
    textKey: 'settings.maintenance.prompt.dbSchema.text',
  },
  {
    id: 'providerAuth',
    titleKey: 'settings.maintenance.prompt.providerAuth.title',
    summaryKey: 'settings.maintenance.prompt.providerAuth.summary',
    textKey: 'settings.maintenance.prompt.providerAuth.text',
  },
  {
    id: 'slowLibrary',
    titleKey: 'settings.maintenance.prompt.slowLibrary.title',
    summaryKey: 'settings.maintenance.prompt.slowLibrary.summary',
    textKey: 'settings.maintenance.prompt.slowLibrary.text',
  },
] as const satisfies readonly {
  id: string;
  titleKey: MessageKey;
  summaryKey: MessageKey;
  textKey: MessageKey;
}[];

export interface SettingsMaintenancePanelProps {
  maintenance: {
    audit: StorageMaintenanceAuditReport | null;
    compactResult: StorageMaintenanceCompactResult | null;
    thumbnailBackfillResult: StorageMaintenanceThumbnailBackfillResult | null;
    toolingLogsPruneResult: ToolingLogsPruneResult | null;
    isLoadingAudit: boolean;
    runningAction: 'compact' | 'thumbnails' | 'tooling-logs' | null;
    refreshAudit: () => void | Promise<void>;
    compactStorage: (input?: {
      write?: boolean;
      vacuum?: boolean;
      confirm?: string | null;
    }) => void | Promise<void>;
    backfillThumbnails: (input?: {
      write?: boolean;
      confirm?: string | null;
      limit?: number;
    }) => void | Promise<void>;
    pruneToolingLogs: (input?: { retainPerTask?: number }) => void | Promise<void>;
  };
}

function getCompactOmittedBytes(result: StorageMaintenanceCompactResult | null) {
  return result?.results.reduce((total, item) => total + item.omittedBytes, 0) ?? 0;
}

function getCompactChangedRows(result: StorageMaintenanceCompactResult | null) {
  return result?.results.reduce((total, item) => total + item.changedRows, 0) ?? 0;
}

function MaintenanceToolGuide({
  checksKey,
  whenKey,
  safetyKey,
}: {
  checksKey: MessageKey;
  whenKey: MessageKey;
  safetyKey: MessageKey;
}) {
  const { t } = useT();
  return (
    <dl className="settings-maintenance-guide">
      <div>
        <dt>{t('settings.maintenance.labelChecks')}</dt>
        <dd>{t(checksKey)}</dd>
      </div>
      <div>
        <dt>{t('settings.maintenance.labelWhen')}</dt>
        <dd>{t(whenKey)}</dd>
      </div>
      <div>
        <dt>{t('settings.maintenance.labelSafety')}</dt>
        <dd>{t(safetyKey)}</dd>
      </div>
    </dl>
  );
}

function SafetyBadge({ labelKey }: { labelKey: MessageKey }) {
  const { t } = useT();
  return (
    <span className="settings-maintenance-badge">
      <ShieldCheck width={13} height={13} aria-hidden="true" />
      {t(labelKey)}
    </span>
  );
}

function RepairPlanDetails({
  repairPlan,
}: {
  repairPlan: ReturnType<typeof createStorageRepairPlanFromAudit> | null;
}) {
  const { t, formatBytes } = useT();
  if (!repairPlan) return null;
  return (
    <div className="mt-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
          {t('settings.maintenance.repairPlan')}
        </div>
        <div className="font-mono text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-muted)]">
          {t('settings.maintenance.planSummary', {
            count: String(repairPlan.summary.itemCount),
            bytes: formatBytes(repairPlan.summary.totalBytes),
          })}
        </div>
      </div>
      {repairPlan.items.length > 0 ? (
        <div className="grid gap-2">
          {repairPlan.items.map((item) => (
            <div
              key={item.id}
              className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
                  {item.title}
                </span>
                <span
                  className={`text-[length:var(--wbp-label)] font-semibold tracking-normal ${
                    item.severity === 'warning'
                      ? 'text-[color:var(--wb-warning)]'
                      : 'text-[color:var(--wb-muted)]'
                  }`}
                >
                  {item.severity}
                </span>
              </div>
              <div className="mt-1 text-[length:var(--wbp-label)] leading-relaxed text-[color:var(--wb-muted)]">
                {item.detail}
              </div>
              <div className="mt-2 truncate font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                {item.command}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
          {t('settings.maintenance.noRepairs')}
        </div>
      )}
    </div>
  );
}

function MaintenanceResults({
  compactResult,
  thumbnailBackfillResult,
  toolingLogsPruneResult,
}: Pick<
  SettingsMaintenancePanelProps['maintenance'],
  'compactResult' | 'thumbnailBackfillResult' | 'toolingLogsPruneResult'
>) {
  const { t, formatBytes } = useT();
  const compactRows = getCompactChangedRows(compactResult);
  const compactBytes = getCompactOmittedBytes(compactResult);
  return (
    <>
      {(compactResult || thumbnailBackfillResult || toolingLogsPruneResult) && (
        <div className="mt-3 grid gap-2 text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-muted)] md:grid-cols-3">
          {compactResult ? (
            <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
              <span className="text-[color:var(--wb-ink)]">
                {t('settings.maintenance.compactResult', {
                  mode: t(MAINTENANCE_MODE_LABELS[compactResult.mode]),
                })}
              </span>
              <div className="mt-1 font-mono text-[color:var(--wb-muted)]">
                {t('settings.maintenance.compactSummary', {
                  count: String(compactRows),
                  bytes: formatBytes(compactBytes),
                })}
              </div>
            </div>
          ) : null}
          {thumbnailBackfillResult ? (
            <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
              <span className="text-[color:var(--wb-ink)]">
                {t('settings.maintenance.thumbnailResult', {
                  mode: t(MAINTENANCE_MODE_LABELS[thumbnailBackfillResult.mode]),
                })}
              </span>
              <div className="mt-1 font-mono text-[color:var(--wb-muted)]">
                {t('settings.maintenance.thumbnailSummary', {
                  wrote: String(thumbnailBackfillResult.wroteRows),
                  planned: String(thumbnailBackfillResult.plannedRows),
                  missing: String(thumbnailBackfillResult.missingSourceFiles),
                })}
              </div>
            </div>
          ) : null}
          {toolingLogsPruneResult ? (
            <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
              <span className="text-[color:var(--wb-ink)]">
                {t('settings.maintenance.logsPruned')}
              </span>
              <div className="mt-1 font-mono text-[color:var(--wb-muted)]">
                {t('settings.maintenance.logsSummary', {
                  count: String(toolingLogsPruneResult.pruned),
                  retain: String(toolingLogsPruneResult.retainPerTask),
                })}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}

export function SettingsMaintenancePanel({ maintenance }: SettingsMaintenancePanelProps) {
  const { t, formatBytes } = useT();
  const {
    audit,
    compactResult,
    thumbnailBackfillResult,
    toolingLogsPruneResult,
    isLoadingAudit,
    runningAction,
    refreshAudit,
    compactStorage,
    backfillThumbnails,
    pruneToolingLogs,
  } = maintenance;
  const isCompactRunning = runningAction === 'compact';
  const isThumbnailRunning = runningAction === 'thumbnails';
  const isPruneRunning = runningAction === 'tooling-logs';
  const inlineBytes =
    audit?.payloadFields.reduce((total, field) => total + field.inlineBytes, 0) ?? 0;
  const compactRows = getCompactChangedRows(compactResult);
  const compactBytes = getCompactOmittedBytes(compactResult);
  const repairPlan = useMemo(
    () => (audit ? createStorageRepairPlanFromAudit(audit) : null),
    [audit],
  );

  const [confirmation, setConfirmation] = useState<{ message: string; action: () => void } | null>(
    null,
  );
  const handleWriteCompact = () =>
    setConfirmation({
      message: t('settings.maintenance.confirmCompact', {
        count: String(compactRows),
        bytes: formatBytes(compactBytes),
      }),
      action: () => {
        void compactStorage({ write: true, confirm: 'compact-inline-payloads' });
      },
    });
  const handleWriteThumbnails = () =>
    setConfirmation({
      message: t('settings.maintenance.confirmThumbnails', {
        count: String(thumbnailBackfillResult?.plannedRows ?? 0),
      }),
      action: () => {
        void backfillThumbnails({ write: true, confirm: 'backfill-thumbnails', limit: 1000 });
      },
    });

  return (
    <div className="grid gap-3">
      <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[color:var(--wb-ink)]">
              {t('settings.maintenance.audit')}
            </span>
            <SafetyBadge labelKey="settings.maintenance.safetyReadOnly" />
          </div>
          <Button
            variant="secondary"
            type="button"
            aria-label={t('settings.maintenance.audit')}
            onClick={() => void refreshAudit()}
            disabled={isLoadingAudit}
            className="w-auto shrink-0 gap-2 px-4"
          >
            {isLoadingAudit ? (
              <LoaderCircle size={13} className="animate-spin" />
            ) : (
              <RefreshCw width={13} height={13} />
            )}
            {t('settings.maintenance.audit')}
          </Button>
        </div>
        <MaintenanceToolGuide
          checksKey="settings.maintenance.auditChecks"
          whenKey="settings.maintenance.auditWhen"
          safetyKey="settings.maintenance.auditSafety"
        />
      </div>

      {audit ? (
        <div className="grid gap-2 md:grid-cols-4">
          <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
            <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
              {t('settings.maintenance.sqlite')}
            </div>
            <div className="mt-1 font-mono text-sm font-bold text-[color:var(--wb-ink)]">
              {audit.database.formattedBytes}
            </div>
          </div>
          <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
            <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
              {t('settings.maintenance.inlineData')}
            </div>
            <div className="mt-1 font-mono text-sm font-bold text-[color:var(--wb-ink)]">
              {formatBytes(inlineBytes)}
            </div>
          </div>
          <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
            <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
              {t('settings.maintenance.missingThumbnails')}
            </div>
            <div className="mt-1 font-mono text-sm font-bold text-[color:var(--wb-ink)]">
              {audit.catalog.missingThumbnails}
            </div>
          </div>
          <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
            <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
              {t('settings.maintenance.diagnosticLogs')}
            </div>
            <div className="mt-1 font-mono text-sm font-bold text-[color:var(--wb-ink)]">
              {audit.directories.toolingLogs?.formattedBytes ?? '0 B'}
            </div>
          </div>
        </div>
      ) : (
        <div
          role="status"
          className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-[length:var(--wbp-label)] font-medium text-[color:var(--wb-dim)]"
        >
          {t('settings.maintenance.empty')}
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-3">
        <div className="flex flex-col rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-[color:var(--wb-ink)]">
              <Database width={15} height={15} className="text-[color:var(--wb-muted)]" />
              {t('settings.maintenance.databaseCleanup')}
            </div>
            <SafetyBadge labelKey="settings.maintenance.safetyPreviewFirst" />
          </div>
          <MaintenanceToolGuide
            checksKey="settings.maintenance.compactChecks"
            whenKey="settings.maintenance.compactWhen"
            safetyKey="settings.maintenance.compactSafety"
          />
          <div className="mt-auto flex flex-wrap gap-2 pt-3">
            <Button
              variant="secondary"
              type="button"
              aria-label={t('settings.maintenance.planCleanup')}
              onClick={() => void compactStorage()}
              disabled={isCompactRunning}
            >
              {isCompactRunning ? <LoaderCircle size={13} className="animate-spin" /> : null}
              {t('settings.maintenance.previewCleanup')}
            </Button>
            <Button
              variant="secondary"
              type="button"
              onClick={handleWriteCompact}
              disabled={isCompactRunning || compactResult?.mode !== 'dry-run' || compactRows === 0}
              className="text-[color:var(--wb-warning)]"
            >
              {t('settings.maintenance.applyPlan')}
            </Button>
          </div>
        </div>

        <div className="flex flex-col rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-[color:var(--wb-ink)]">
              <FileImage width={15} height={15} className="text-[color:var(--wb-muted)]" />
              {t('settings.maintenance.thumbnails')}
            </div>
            <SafetyBadge labelKey="settings.maintenance.safetyPreviewFirst" />
          </div>
          <MaintenanceToolGuide
            checksKey="settings.maintenance.thumbnailsChecks"
            whenKey="settings.maintenance.thumbnailsWhen"
            safetyKey="settings.maintenance.thumbnailsSafety"
          />
          <div className="mt-auto flex flex-wrap gap-2 pt-3">
            <Button
              variant="secondary"
              type="button"
              aria-label={t('settings.maintenance.planThumbnails')}
              onClick={() => void backfillThumbnails({ limit: 1000 })}
              disabled={isThumbnailRunning}
            >
              {isThumbnailRunning ? <LoaderCircle size={13} className="animate-spin" /> : null}
              {t('settings.maintenance.previewRepair')}
            </Button>
            <Button
              variant="secondary"
              type="button"
              onClick={handleWriteThumbnails}
              disabled={
                isThumbnailRunning ||
                thumbnailBackfillResult?.mode !== 'dry-run' ||
                thumbnailBackfillResult.plannedRows === 0
              }
            >
              {t('settings.maintenance.applyPlan')}
            </Button>
          </div>
        </div>

        <div className="flex flex-col rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-[color:var(--wb-ink)]">
              <RefreshCw width={15} height={15} className="text-[color:var(--wb-muted)]" />
              {t('settings.maintenance.diagnosticLogs')}
            </div>
            <SafetyBadge labelKey="settings.maintenance.safetyKeepsImages" />
          </div>
          <MaintenanceToolGuide
            checksKey="settings.maintenance.logsChecks"
            whenKey="settings.maintenance.logsWhen"
            safetyKey="settings.maintenance.logsSafety"
          />
          <div className="mt-auto flex flex-wrap gap-2 pt-3">
            <Button
              variant="secondary"
              type="button"
              onClick={() =>
                setConfirmation({
                  message: t('settings.maintenance.confirmLogs'),
                  action: () => {
                    void pruneToolingLogs({ retainPerTask: 20 });
                  },
                })
              }
              aria-label={t('settings.maintenance.pruneLogs')}
              disabled={isPruneRunning}
            >
              {isPruneRunning ? <LoaderCircle size={13} className="animate-spin" /> : null}
              {t('settings.maintenance.removeOldLogs')}
            </Button>
          </div>
        </div>
      </div>

      <RepairPlanDetails repairPlan={repairPlan} />

      <MaintenanceResults
        compactResult={compactResult}
        thumbnailBackfillResult={thumbnailBackfillResult}
        toolingLogsPruneResult={toolingLogsPruneResult}
      />
      <ConfirmationModal
        isOpen={Boolean(confirmation)}
        title={t('settings.maintenance.confirmTitle')}
        description={confirmation?.message ?? ''}
        confirmLabel={t('settings.maintenance.continue')}
        cancelLabel={t('settings.maintenance.cancel')}
        tone="warning"
        onClose={() => setConfirmation(null)}
        onConfirm={() => {
          confirmation?.action();
          setConfirmation(null);
        }}
      />
    </div>
  );
}

export function SettingsAgentDiagnosticPromptsPanel() {
  const { t } = useT();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const copyPrompt = async (id: string, promptText: string) => {
    setCopyError(null);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error(t('settings.maintenance.promptsCopyFailed'));
      }
      await navigator.clipboard.writeText(promptText);
      setCopiedId(id);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopiedId(null), 2500);
    } catch {
      setCopyError(t('settings.maintenance.promptsCopyFailed'));
    }
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SafetyBadge labelKey="settings.maintenance.promptsReadOnlyBadge" />
        <span role="status" aria-live="polite" className="text-xs text-[color:var(--wb-muted)]">
          {copyError ?? (copiedId ? t('settings.maintenance.promptsCopied') : '')}
        </span>
      </div>
      <div className="grid gap-2.5 md:grid-cols-2">
        {DIAGNOSTIC_PROMPTS.map((item) => {
          const title = t(item.titleKey);
          const promptText = t(item.textKey);
          const isCopied = copiedId === item.id;
          return (
            <article
              key={item.id}
              data-diagnostic-prompt={item.id}
              className="flex flex-col gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="font-semibold text-[color:var(--wb-ink)]">{title}</h4>
                  <div className="mt-0.5 text-[length:var(--wbp-label)] leading-snug text-[color:var(--wb-muted)]">
                    {t(item.summaryKey)}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  type="button"
                  aria-label={`${t('settings.maintenance.promptsCopy')}: ${title}`}
                  onClick={() => void copyPrompt(item.id, promptText)}
                  className="shrink-0"
                >
                  {isCopied ? (
                    <Check width={14} height={14} aria-hidden="true" />
                  ) : (
                    <Copy width={14} height={14} aria-hidden="true" />
                  )}
                  {isCopied
                    ? t('settings.maintenance.promptsCopied')
                    : t('settings.maintenance.promptsCopy')}
                </Button>
              </div>
              <details className="settings-disclosure">
                <summary>{t('settings.maintenance.promptsPreview')}</summary>
                <pre className="settings-diagnostic-prompt-code">{promptText}</pre>
              </details>
            </article>
          );
        })}
      </div>
    </div>
  );
}
