import { useEffect, useRef, useState } from 'react';
import {
  IconAlertTriangle as Alert,
  IconCircleCheck as Check,
  IconDownload as Download,
  IconFileZip as Archive,
  IconLoader2 as Loading,
  IconPackage as Installed,
  IconRefresh as Refresh,
  IconShieldCheck as Shield,
  IconStack2 as Layers,
  IconWifiOff as Offline,
} from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import '../../styles/workflow-offer.css';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useT } from '../../lib/i18n';
import {
  enableReviewedExtension,
  extensionWorkflowTitle,
  refreshCodeExtensions,
} from '../../lib/codeExtensionState';
import { isRegisteredRecipeId } from '../../lib/recipeIds';
import { localizeExtension } from '../../packages/shared/src/extensionApi/manifest';
import type { CodeExtensionListItem } from '../../packages/shared/src/extensionApi/api';
import {
  REMOVED_OPTIONAL_RECIPE_IDS,
  REMOVED_STARTER_RECIPE_IDS,
  type WorkflowOffer,
  type WorkflowOffersResponse,
  type WorkflowUpgradeReview,
} from '../../packages/shared/src/extensions';
import { listCodeExtensions } from '../../services/studio-api/codeExtensions';
import {
  installWorkflowOffer,
  installWorkflowZip,
  reviewWorkflowUpgrade,
  workflowOffers,
} from '../../services/studio-api/extensions';
import { PERMISSION_KEYS } from './permissionKeys';

type Choice = WorkflowOffer & { installed: boolean };

// A refreshed version or archive always needs a new selection.
function choiceKey(choice: WorkflowOffer) {
  return JSON.stringify([choice.id, choice.version, choice.source, choice.sha256]);
}

const REMOVED_RECIPE_IDS = [...REMOVED_STARTER_RECIPE_IDS, ...REMOVED_OPTIONAL_RECIPE_IDS];

function reviewChoices(
  extensions: readonly CodeExtensionListItem[],
  result: Pick<WorkflowOffersResponse, 'available' | 'state'>,
  retired?: readonly string[],
) {
  const starters = new Set(result.available.filter((offer) => offer.default).map(choiceKey));
  const known = new Set(extensions.map(({ id }) => id));
  const enabled = new Set(
    extensions
      .filter(({ state }) => state === 'enabled')
      .flatMap(({ workflows }) => workflows.map(({ recipeId }) => recipeId)),
  );
  // An upgrade offers what the user had on. A package may add recipes that are new since then, but
  // never one the user had off, one that Studio runs or one that another extension already owns.
  const wanted = ({ recipeIds }: WorkflowOffer) =>
    !retired ||
    (recipeIds.some((id) => retired.includes(id)) &&
      recipeIds.every(
        (id) =>
          !isRegisteredRecipeId(id) &&
          !enabled.has(id) &&
          (retired.includes(id) || !REMOVED_RECIPE_IDS.some((recipe) => recipe === id)),
      ));
  const local: Choice[] = extensions
    .flatMap((item) => {
      if (
        !item.official ||
        item.state !== 'disabled' ||
        !item.workflowOffer ||
        !item.workflows.length
      )
        return [];
      return [
        {
          id: item.id,
          title: item.title,
          labels: item.labels,
          version: item.version,
          publisher: item.publisher,
          permissions: item.permissions,
          recipeIds: item.workflows.map(({ recipeId }) => recipeId),
          ...item.workflowOffer,
          installed: true,
        },
      ];
    })
    .filter(wanted)
    .map((choice) => ({ ...choice, default: starters.has(choiceKey(choice)) }));
  const other = result.available
    .filter(
      (offer) =>
        !known.has(offer.id) &&
        wanted(offer) &&
        (!retired ||
          !local.some((item) => item.recipeIds.some((id) => offer.recipeIds.includes(id)))),
    )
    .map((offer) => ({ ...offer, installed: false }));
  return {
    choices: [...local, ...other],
    checking: false,
    installing: false,
    offline: result.state === 'offline' || result.state === 'failed',
  };
}

export function useWorkflowReview({
  onboarding = false,
  firstRun = false,
  retired,
  installed,
}: {
  onboarding?: boolean;
  firstRun?: boolean;
  retired?: readonly string[];
  installed?: readonly CodeExtensionListItem[];
}) {
  const { t, language } = useT();
  const file = useRef<HTMLInputElement>(null);
  const [attempt, retry] = useState(0);
  const [review, setReview] = useState<ReturnType<typeof reviewChoices> | null>(null);
  const [completed, setCompleted] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState<{
    decision: WorkflowUpgradeReview;
    close: boolean;
  } | null>(null);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [progress, setProgress] = useState<{
    label: string;
    index?: number;
    total?: number;
  } | null>(null);
  const [notice, setNotice] = useState<{
    message: string;
    error?: boolean;
    reasons?: string[];
  } | null>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const busy = progress !== null || saving;
  const locked = busy || !!unsaved;
  useEffect(() => {
    if (notice || unsaved) feedback.current?.focus();
  }, [notice, unsaved]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + 10_000;
    const read = async () => {
      try {
        if (retired) {
          // The upgrade list and verified local copies are usable while the catalog is offline.
          const owners =
            attempt === 0 && installed ? installed : (await listCodeExtensions()).extensions;
          if (!active) return;
          const remaining = retired.filter((id) => !completed.includes(id));
          const local = reviewChoices(owners, { state: 'idle', available: [] }, remaining);
          const missing = remaining.some(
            (id) => !local.choices.some((choice) => choice.recipeIds.includes(id)),
          );
          setReview({ ...local, checking: missing });
          if (!missing) return;
          const result = await workflowOffers(true).catch(() => null);
          if (active)
            setReview(
              result ? reviewChoices(owners, result, remaining) : { ...local, offline: true },
            );
          return;
        }
        const result = await workflowOffers().catch(() => null);
        if (!active) return;
        if (result?.state === 'installing') {
          if (Date.now() < deadline) timer = setTimeout(read, 750);
          else setReview({ choices: [], offline: false, installing: true, checking: false });
          return;
        }
        const [{ extensions }, offers] = await Promise.all([
          listCodeExtensions(),
          workflowOffers(true).catch(() => ({ state: 'offline' as const, available: [] })),
        ]);
        if (active) setReview(reviewChoices(extensions, offers));
      } catch {
        if (active) setReview({ choices: [], offline: true, installing: false, checking: false });
      }
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [attempt, retired, installed, completed]);

  const choices = (review?.choices ?? []).map((choice) => localizeExtension(choice, language));
  const unavailable =
    retired?.filter(
      (id) => !completed.includes(id) && !choices.some((choice) => choice.recipeIds.includes(id)),
    ) ?? [];
  // On the first upgrade there may be neither a catalog nor a cached label.
  const missingNames = unavailable.map((id) => {
    const removed = REMOVED_RECIPE_IDS.find((recipe) => recipe === id);
    return extensionWorkflowTitle(id) ?? (removed ? t(`workflows.retired.${removed}`) : id);
  });
  const selected = choices.filter((choice) =>
    selection ? selection.has(choiceKey(choice)) : firstRun && choice.default,
  );
  const hasStarters = choices.some((choice) => choice.default);
  const retryMessage = review?.offline
    ? 'workflows.offer.offline'
    : review?.installing
      ? 'workflows.offer.loading'
      : firstRun && review && !hasStarters && !notice
        ? 'workflows.offer.noStarters'
        : null;
  const allSelected = selected.length === choices.length;
  const permissions = [...new Set(selected.flatMap((offer) => offer.permissions))];

  function reload() {
    setReview(null);
    retry((n) => n + 1);
  }

  // Retrying a failed save must never repeat the install or activation.
  async function saveDecision(decision: WorkflowUpgradeReview, close: boolean) {
    setSaving(true);
    try {
      await reviewWorkflowUpgrade(decision);
      setUnsaved(null);
      return close;
    } catch {
      setUnsaved({ decision, close });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function confirm() {
    if (locked || !selected.length) return false;
    setNotice(null);
    const failed: Choice[] = [];
    const reasons: string[] = [];
    const enabled: string[] = [];
    const activated: string[] = [];
    try {
      for (const [index, choice] of selected.entries()) {
        // Keep the reviewed version and digest. Each enable may claim an ID needed by the next one.
        const step = { index: index + 1, total: selected.length };
        try {
          if (!choice.installed) {
            setProgress({
              ...step,
              label: t('workflows.offer.installing', { name: choice.title }),
            });
            await installWorkflowOffer(choice);
          }
          setProgress({ ...step, label: t('workflows.offer.enabling', { name: choice.title }) });
          await enableReviewedExtension(choice, choice.sha256);
          enabled.push(choice.title);
          activated.push(...choice.recipeIds);
        } catch (error) {
          failed.push(choice);
          if (error instanceof Error && error.message)
            reasons.push(
              error.message.includes(choice.title)
                ? error.message
                : choice.title + ' · ' + error.message,
            );
        }
      }
      await refreshCodeExtensions();
      if (retired && activated.length) {
        const close = retired.every((id) => completed.includes(id) || activated.includes(id));
        const shouldClose = await saveDecision({ action: 'complete', recipeIds: activated }, close);
        setCompleted([...completed, ...activated]);
        if (shouldClose) return true;
      }
      if (!failed.length && !retired) return true;
      setNotice({
        reasons,
        error: failed.length > 0,
        message: [
          enabled.length
            ? t('workflows.offer.enabled', { count: enabled.length, names: enabled.join(', ') })
            : '',
          failed.length
            ? t('workflows.offer.changed', {
                names: failed.map((choice) => choice.title).join(', '),
              })
            : '',
        ]
          .join(' ')
          .trim(),
      });
      // A retry cannot silently select a new offer or one the user excluded.
      setSelection(new Set(failed.map(choiceKey)));
      reload();
      return false;
    } finally {
      setProgress(null);
    }
  }

  async function importZip(zip: File) {
    if (locked) return;
    setProgress({ label: t('workflows.offer.installing', { name: zip.name }) });
    setNotice(null);
    try {
      const { id } = await installWorkflowZip(zip);
      await refreshCodeExtensions();
      setNotice({ message: t('workflows.offer.zipInstalled', { id }) });
    } catch {
      setNotice({ error: true, message: t('workflows.offer.zipError') });
    } finally {
      setProgress(null);
    }
  }

  const body = (
    <>
      {unsaved && (
        <div
          ref={feedback}
          tabIndex={-1}
          role="alert"
          className="workflow-feedback"
          data-tone="warning"
        >
          <Alert aria-hidden="true" size={18} />
          <span>{t('workflows.offer.saveFailed')}</span>
        </div>
      )}
      {notice && (
        <div
          ref={unsaved ? undefined : feedback}
          tabIndex={-1}
          role={notice.error ? 'alert' : 'status'}
          className="workflow-feedback"
          data-tone={notice.error ? 'warning' : 'success'}
        >
          {notice.error ? (
            <Alert aria-hidden="true" size={18} />
          ) : (
            <Check aria-hidden="true" size={18} />
          )}
          <div className="min-w-0 flex-1">
            {notice.message}
            {notice.reasons?.map((reason, index) => (
              <p key={index} className="mt-1">
                {reason}
              </p>
            ))}
          </div>
        </div>
      )}
      {(!review || review.checking) && (
        <div role="status" className="workflow-feedback">
          <Loading className="workflow-spinner" aria-hidden="true" size={18} />
          <span>
            {t('workflows.offer.loading')}
            {review && <strong className="block font-medium">{missingNames.join(' · ')}</strong>}
          </span>
        </div>
      )}
      {review && !review.checking && (retryMessage || missingNames.length > 0) && (
        <div role="status" className="workflow-feedback">
          {review.offline ? (
            <Offline aria-hidden="true" size={18} />
          ) : (
            <Alert aria-hidden="true" size={18} />
          )}
          <span>
            {retryMessage ? (
              <>
                {t(retryMessage)}
                {missingNames.length > 0 && (
                  <strong className="block font-medium">{missingNames.join(' · ')}</strong>
                )}
              </>
            ) : missingNames.length === 1 ? (
              t('workflows.offer.unavailable', { name: missingNames[0] })
            ) : (
              missingNames.map((name, index) => (
                <span className="block" key={unavailable[index]}>
                  {t('extensions.view.workflowMissing', { name })}
                </span>
              ))
            )}
          </span>
          {!unsaved && (
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={reload}>
              <Refresh aria-hidden="true" size={15} />
              {t('startup.retry')}
            </Button>
          )}
        </div>
      )}
      {!retired && review && !retryMessage && !choices.length && !notice && (
        <div role="status" className="workflow-feedback">
          <Check aria-hidden="true" size={18} />
          {t('workflows.offer.none')}
        </div>
      )}
      {choices.length > 0 && (
        <section className="workflow-review">
          <div className="workflow-permissions">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Shield size={17} aria-hidden="true" />
              {t('workflows.offer.permissions')}
            </h3>
            {selected.length > 0 ? (
              <>
                <ul>
                  {permissions.map((permission) => {
                    const owners = selected.filter((choice) =>
                      choice.permissions.includes(permission),
                    );
                    return (
                      <li key={permission}>
                        {t(PERMISSION_KEYS[permission])}
                        {owners.length < selected.length && (
                          <strong className="block text-xs font-medium text-[color:var(--wb-muted)]">
                            {owners.map((choice) => choice.title).join(', ')}
                          </strong>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {!permissions.length && <p>{t('workflows.offer.noPermissions')}</p>}
                <p>{t('workflows.offer.trust')}</p>
              </>
            ) : (
              <p>{t('workflows.offer.choose')}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{t('workflows.offer.extensions')}</h3>
            {choices.length > 1 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={locked}
                onClick={() => setSelection(new Set(allSelected ? [] : choices.map(choiceKey)))}
              >
                {t(allSelected ? 'workflows.offer.clear' : 'workflows.offer.selectAll')}
              </Button>
            )}
          </div>
          {choices.map((choice) => {
            const checked = selected.includes(choice);
            return (
              <label
                key={choice.id}
                className="workflow-choice"
                data-selected={checked}
                data-busy={locked}
              >
                <Checkbox
                  aria-label={choice.title}
                  disabled={locked}
                  checked={checked}
                  onCheckedChange={(next) => {
                    const ids = new Set(selected.map(choiceKey));
                    if (next) ids.add(choiceKey(choice));
                    else ids.delete(choiceKey(choice));
                    setSelection(ids);
                  }}
                />
                <span className="grid min-w-0 gap-1">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <strong className="text-sm font-semibold">{choice.title}</strong>
                    <span className="text-xs text-[color:var(--wb-muted)] tabular-nums">
                      <span className="sr-only">{t('extensions.trust.version')} </span>
                      {choice.version}
                    </span>
                  </span>
                  <span className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
                    <span className="sr-only">{t('extensions.trust.publisher')} </span>
                    {choice.publisher} ·{' '}
                    <span className="sr-only">{t('extensions.trust.source')} </span>
                    {choice.source}
                  </span>
                </span>
                <Badge>
                  {choice.installed ? (
                    <Installed size={14} aria-hidden="true" />
                  ) : (
                    <Download size={14} aria-hidden="true" />
                  )}
                  {t(choice.installed ? 'workflows.offer.installed' : 'workflows.offer.download')}
                </Badge>
              </label>
            );
          })}
        </section>
      )}
      {!retired && (!onboarding || review?.offline) && (
        <div className="workflow-zip">
          <input
            hidden
            ref={file}
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => {
              const zip = event.target.files?.[0];
              event.target.value = '';
              if (zip) void importZip(zip);
            }}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={locked}
            onClick={() => file.current?.click()}
          >
            <Archive size={16} aria-hidden="true" />
            {t('workflows.offer.zip')}
          </Button>
          <p>{t('workflows.offer.zipHint')}</p>
        </div>
      )}
    </>
  );

  const status = progress
    ? [progress.total && `${progress.index} / ${progress.total}`, progress.label]
        .filter(Boolean)
        .join(' · ')
    : choices.length
      ? t('workflows.offer.selected', { count: selected.length, total: choices.length })
      : '';
  const needsInstall = selected.length
    ? selected.some((item) => !item.installed)
    : retired && choices.every((item) => !item.installed);
  const label = t(
    needsInstall
      ? 'workflows.offer.installEnable'
      : retired
        ? 'workflows.offer.enable'
        : allSelected
          ? 'workflows.offer.enableAll'
          : 'workflows.offer.enableSelected',
  );
  return {
    body,
    status,
    busy,
    hasChoices: choices.length > 0,
    hasStarters: hasStarters && !notice,
    action: { label, disabled: locked || !selected.length, confirm },
    decline: () => saveDecision({ action: 'dismiss' }, true),
    retrySave: unsaved ? () => saveDecision(unsaved.decision, unsaved.close) : null,
  };
}

export default function WorkflowOfferDialog({
  onClose,
  retired,
  installed,
}: {
  onClose: () => void;
  /** Set by the upgrade screen only, for enabled workflows actually removed by that release. */
  retired?: readonly string[];
  installed?: readonly CodeExtensionListItem[];
}) {
  const { t } = useT();
  const [open, setOpen] = useState(true);
  const [returnToStatus] = useState(
    () => Boolean(retired) && document.activeElement === document.body,
  );
  const { body, status, busy, hasChoices, action, decline, retrySave } = useWorkflowReview({
    retired,
    installed,
  });
  async function run(operation: () => Promise<boolean>) {
    if (await operation()) setOpen(false);
  }
  return (
    <Dialog
      open={open}
      dismissible={!busy}
      onOpenChange={(next) => {
        if (!next && !busy) setOpen(false);
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus=".workflow-offer-heading"
        finalFocus={returnToStatus ? '[data-runtime-status]' : undefined}
        className="workflow-offer w-full sm:max-w-[38rem] gap-0 overflow-hidden p-0"
      >
        <header className="workflow-offer-heading" tabIndex={-1}>
          <span className="workflow-offer-icon" aria-hidden="true">
            <Layers size={21} />
          </span>
          <div>
            <DialogTitle className="text-base font-semibold text-[color:var(--wb-ink)]">
              {t(retired ? 'workflows.offer.upgrade' : 'workflows.offer.title')}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm leading-relaxed text-[color:var(--wb-muted)]">
              {t(retired ? 'workflows.offer.upgradeHint' : 'workflows.offer.review')}
            </DialogDescription>
          </div>
        </header>

        <div className="workflow-offer-body custom-scrollbar">{body}</div>

        <footer className="workflow-offer-footer">
          <div
            className={
              retired && hasChoices && !retrySave
                ? 'flex w-full items-center justify-between gap-2 sm:contents'
                : 'contents'
            }
          >
            <div role="status" aria-atomic="true" className="workflow-offer-status">
              {busy && <Loading className="workflow-spinner" size={16} aria-hidden="true" />}
              {status && <span>{status}</span>}
            </div>
            {retired && !retrySave && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => run(decline)}>
                {t('workflows.offer.decline')}
              </Button>
            )}
          </div>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
            {t(retired || hasChoices ? 'workflows.offer.later' : 'workflows.offer.close')}
          </Button>
          {retrySave ? (
            <Button type="button" disabled={busy} onClick={() => run(retrySave)}>
              {t('startup.retry')}
            </Button>
          ) : (
            hasChoices && (
              <Button type="button" disabled={action.disabled} onClick={() => run(action.confirm)}>
                {action.label}
              </Button>
            )
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
