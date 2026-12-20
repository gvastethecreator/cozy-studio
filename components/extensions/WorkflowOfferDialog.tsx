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
import { refreshCodeExtensions } from '../../lib/codeExtensionState';
import { isRegisteredRecipeId } from '../../lib/recipeIds';
import { localizeExtension } from '../../packages/shared/src/extensionApi/manifest';
import type { WorkflowOffer } from '../../packages/shared/src/extensions';
import { enableCodeExtension, listCodeExtensions } from '../../services/studio-api/codeExtensions';
import {
  installWorkflowOffer,
  installWorkflowZip,
  workflowOffers,
} from '../../services/studio-api/extensions';
import { PERMISSION_KEYS } from './permissionKeys';

type Choice = WorkflowOffer & { installed: boolean };

// A refreshed version or archive always needs a new selection.
function choiceKey(choice: WorkflowOffer) {
  return JSON.stringify([choice.id, choice.version, choice.source, choice.sha256]);
}

async function readChoices(retired?: readonly string[]) {
  const [{ extensions }, result] = await Promise.all([
    listCodeExtensions(),
    workflowOffers(true).catch(() => ({ state: 'offline', available: [] })),
  ]);
  const starters = new Set(result.available.filter((offer) => offer.default).map(choiceKey));
  const known = new Set(extensions.map(({ id }) => id));
  const wanted = ({ recipeIds }: WorkflowOffer) =>
    !retired || recipeIds.every((id) => retired.includes(id) && !isRegisteredRecipeId(id));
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
    .filter((offer) => !known.has(offer.id) && wanted(offer))
    .map((offer) => ({ ...offer, installed: false }));
  return {
    choices: [...local, ...other],
    installing: false,
    offline: result.state === 'offline' || result.state === 'failed',
  };
}

export function useWorkflowReview({
  onboarding = false,
  firstRun = false,
  retired,
}: {
  onboarding?: boolean;
  firstRun?: boolean;
  retired?: readonly string[];
}) {
  const { t, language } = useT();
  const file = useRef<HTMLInputElement>(null);
  const [attempt, retry] = useState(0);
  const [review, setReview] = useState<Awaited<ReturnType<typeof readChoices>> | null>(null);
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
  const busy = progress !== null;
  useEffect(() => {
    if (notice) feedback.current?.focus();
  }, [notice]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + 10_000;
    const read = async () => {
      try {
        const result = await workflowOffers().catch(() => null);
        if (!active) return;
        if (result?.state === 'installing') {
          if (Date.now() < deadline) timer = setTimeout(read, 750);
          else setReview({ choices: [], offline: false, installing: true });
          return;
        }
        const available = await readChoices(retired);
        if (active) setReview(available);
      } catch {
        if (active) setReview({ choices: [], offline: true, installing: false });
      }
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [attempt, retired]);

  const choices = (review?.choices ?? []).map((choice) => localizeExtension(choice, language));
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

  async function confirm() {
    if (busy || !selected.length) return false;
    setNotice(null);
    const failed: Choice[] = [];
    const reasons: string[] = [];
    const enabled: string[] = [];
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
          await enableCodeExtension(choice, choice.sha256);
          enabled.push(choice.title);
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
      if (!failed.length) return true;
      setNotice({
        reasons,
        error: true,
        message: [
          enabled.length
            ? t('workflows.offer.enabled', { count: enabled.length, names: enabled.join(', ') })
            : '',
          t('workflows.offer.changed', {
            names: failed.map((choice) => choice.title).join(', '),
          }),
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
    if (busy) return;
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
      {notice && (
        <div
          ref={feedback}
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
      {!review && (
        <div role="status" className="workflow-feedback">
          <Loading className="workflow-spinner" aria-hidden="true" size={18} />
          {t('workflows.offer.loading')}
        </div>
      )}
      {retryMessage && (
        <div role="status" className="workflow-feedback">
          {review?.offline ? (
            <Offline aria-hidden="true" size={18} />
          ) : (
            <Alert aria-hidden="true" size={18} />
          )}
          <span>{t(retryMessage)}</span>
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={reload}>
            <Refresh aria-hidden="true" size={15} />
            {t('startup.retry')}
          </Button>
        </div>
      )}
      {review && !retryMessage && !choices.length && !notice && (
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
                disabled={busy}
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
                data-busy={busy}
              >
                <Checkbox
                  aria-label={choice.title}
                  disabled={busy}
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
            disabled={busy}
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
  const label = t(
    selected.some((item) => !item.installed)
      ? 'workflows.offer.installEnable'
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
    action: { label, disabled: busy || !selected.length, confirm },
  };
}

export default function WorkflowOfferDialog({
  onClose,
  retired,
}: {
  onClose: () => void;
  /** Set by the upgrade screen only, for enabled workflows actually removed by that release. */
  retired?: readonly string[];
}) {
  const { t } = useT();
  const [open, setOpen] = useState(true);
  const { body, status, busy, hasChoices, action } = useWorkflowReview({ retired });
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
          <div role="status" aria-atomic="true" className="workflow-offer-status">
            {busy && <Loading className="workflow-spinner" size={16} aria-hidden="true" />}
            <span>{status}</span>
          </div>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
            {t(hasChoices ? 'workflows.offer.later' : 'workflows.offer.close')}
          </Button>
          {hasChoices && (
            <Button
              type="button"
              disabled={action.disabled}
              onClick={async () => {
                if (await action.confirm()) setOpen(false);
              }}
            >
              {action.label}
            </Button>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
