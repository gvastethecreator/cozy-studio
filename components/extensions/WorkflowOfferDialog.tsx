import { useEffect, useRef, useState } from 'react';
import { IconShieldCheckFilled as Shield } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useT } from '../../lib/i18n';
import { refreshCodeExtensions } from '../../lib/codeExtensionState';
import { isRegisteredRecipeId } from '../../lib/recipeIds';
import type { WorkflowOffer } from '../../packages/shared/src/extensions';
import { enableCodeExtension, listCodeExtensions } from '../../services/studio-api/codeExtensions';
import {
  installWorkflowOffer,
  installWorkflowZip,
  workflowOffers,
} from '../../services/studio-api/extensions';
import { PERMISSION_KEYS } from './permissionKeys';

type Choice = WorkflowOffer & { installed: boolean };

async function readChoices(retired?: readonly string[]) {
  const { extensions } = await listCodeExtensions();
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
          version: item.version,
          publisher: item.publisher,
          permissions: item.permissions,
          recipeIds: item.workflows.map(({ recipeId }) => recipeId),
          ...item.workflowOffer,
          installed: true,
        },
      ];
    })
    .filter(wanted);
  const result = await workflowOffers(true).catch(() => ({ state: 'offline', available: [] }));
  const other = result.available
    .filter((offer) => !known.has(offer.id) && wanted(offer))
    .map((offer) => ({ ...offer, installed: false }));
  return { choices: [...local, ...other], offline: result.state === 'offline' };
}

/** Each selected archive has its own version, source digest and exact permission review. */
export default function WorkflowOfferDialog({
  onClose,
  retired,
}: {
  onClose: () => void;
  /** Set by the upgrade screen only, for enabled workflows actually removed by that release. */
  retired?: readonly string[];
}) {
  const { t } = useT();
  const file = useRef<HTMLInputElement>(null);
  const [attempt, retry] = useState(0);
  const [review, setReview] = useState<Awaited<ReturnType<typeof readChoices>> | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [imported, setImported] = useState('');
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + 10_000;
    const read = async () => {
      try {
        const { state } = await workflowOffers();
        if (!active) return;
        if (state === 'installing' && Date.now() < deadline) {
          timer = setTimeout(read, 750);
          return;
        }
        const result = await readChoices(retired);
        if (active) setReview(result);
      } catch {
        if (active) setReview({ choices: [], offline: true });
      }
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [attempt, retired]);
  const choices = review?.choices ?? [];
  const selected = choices.filter(({ id }) => !excluded.includes(id));
  const permissions = [...new Set(selected.flatMap((offer) => offer.permissions))];

  async function confirm() {
    setBusy(true);
    setError('');
    const failed: string[] = [];
    const enabled: string[] = [];
    try {
      for (const choice of selected) {
        // Install and approve in order. An earlier workflow can claim an id the next one needs.
        try {
          if (!choice.installed) await installWorkflowOffer(choice);
          await enableCodeExtension(choice, choice.sha256);
          enabled.push(choice.title);
        } catch {
          failed.push(choice.title);
        }
      }
      await refreshCodeExtensions();
      if (!failed.length) onClose();
      else {
        setError(
          [
            enabled.length ? t('workflows.offer.enabled', { names: enabled.join(', ') }) : '',
            t('workflows.offer.changed', { names: failed.join(', ') }),
          ]
            .join(' ')
            .trim(),
        );
        setReview(null);
        retry((n) => n + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  async function importZip(zip: File) {
    setBusy(true);
    setError('');
    try {
      const { id } = await installWorkflowZip(zip);
      await refreshCodeExtensions();
      setImported(id);
    } catch {
      setError(t('workflows.offer.zipError'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent showCloseButton={false} className="w-full max-w-lg gap-0 overflow-hidden p-0">
        <div className="flex items-start gap-3 border-b border-[color:var(--wb-line)] p-5">
          <Shield
            width={20}
            height={20}
            className="mt-0.5 shrink-0 text-[color:var(--wb-muted)]"
            aria-hidden="true"
          />
          <div>
            <DialogTitle className="text-base font-semibold text-[color:var(--wb-ink)]">
              {t(retired ? 'workflows.offer.upgrade' : 'workflows.offer.title')}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm leading-relaxed text-[color:var(--wb-muted)]">
              {t(retired ? 'workflows.offer.upgradeHint' : 'workflows.offer.review')}
            </DialogDescription>
          </div>
        </div>
        <div className="custom-scrollbar grid max-h-[58dvh] gap-4 overflow-y-auto p-5 text-sm">
          {!review && <p role="status">{t('workflows.offer.loading')}</p>}
          {review?.offline && <p role="status">{t('workflows.offer.offline')}</p>}
          {review && !review.offline && !choices.length && (
            <p role="status">{t('workflows.offer.none')}</p>
          )}
          {choices.length > 0 && (
            <div className="grid divide-y divide-[color:var(--wb-line)] rounded-xl border border-[color:var(--wb-line)]">
              {choices.map((choice) => (
                <label key={choice.id} className="flex cursor-pointer items-start gap-3 p-3">
                  <Checkbox
                    aria-label={choice.title}
                    disabled={busy}
                    checked={!excluded.includes(choice.id)}
                    onCheckedChange={(checked) =>
                      setExcluded((ids) =>
                        checked ? ids.filter((id) => id !== choice.id) : [...ids, choice.id],
                      )
                    }
                  />
                  <span className="grid min-w-0 flex-1 gap-1 break-words text-xs text-[color:var(--wb-muted)]">
                    <span className="text-sm font-semibold text-[color:var(--wb-ink)]">
                      {choice.title} · {choice.version}
                    </span>
                    <span>
                      {choice.publisher} · {choice.source}
                    </span>
                    <span>
                      {t(
                        choice.installed ? 'workflows.offer.installed' : 'workflows.offer.download',
                      )}
                    </span>
                    {choices.length > 1 && (
                      <span>
                        {choice.permissions
                          .map((permission) => t(PERMISSION_KEYS[permission]))
                          .join(' · ')}
                      </span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          )}
          {permissions.length > 0 && (
            <div className="grid gap-2">
              <p className="font-semibold">{t('workflows.offer.permissions')}</p>
              <ul className="grid list-disc gap-1 pl-4 text-[color:var(--wb-muted)]">
                {permissions.map((permission) => (
                  <li key={permission}>{t(PERMISSION_KEYS[permission])}</li>
                ))}
              </ul>
            </div>
          )}
          {!retired && (
            <div className="grid justify-items-start gap-2 border-t border-[color:var(--wb-line)] pt-4">
              <div className="flex flex-wrap gap-2">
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
                  size="sm"
                  disabled={busy}
                  onClick={() => file.current?.click()}
                >
                  {t('workflows.offer.zip')}
                </Button>
                {review?.offline && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setReview(null);
                      retry((n) => n + 1);
                    }}
                  >
                    {t('startup.retry')}
                  </Button>
                )}
              </div>
              <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
                {t('workflows.offer.zipHint')}
              </p>
              {imported && (
                <p role="status">{t('workflows.offer.zipInstalled', { id: imported })}</p>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-[color:var(--wb-warning)]">
              {error}
            </p>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-[color:var(--wb-line)] p-4">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            {t('workflows.offer.later')}
          </Button>
          {choices.length > 0 && (
            <Button
              type="button"
              disabled={busy || !selected.length}
              onClick={() => void confirm()}
            >
              {t(
                busy
                  ? 'workflows.offer.working'
                  : selected.some((item) => !item.installed)
                    ? 'workflows.offer.installEnable'
                    : selected.length === choices.length
                      ? 'workflows.offer.enableAll'
                      : 'workflows.offer.enableSelected',
              )}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
