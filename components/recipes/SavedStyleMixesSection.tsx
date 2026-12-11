import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconBookmarkFilled as Bookmark,
  IconPencilFilled as Pencil,
  IconTrashFilled as Trash2,
  IconX as X,
} from '@tabler/icons-react';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

import { addToastToStore } from '../../contexts/toastStore';
import { useT } from '../../lib/i18n';
import {
  MAX_SAVED_STYLE_MIX_NAME_LENGTH,
  type SavedStyleMix,
} from '../../packages/shared/src/savedStyleMixes';
import {
  createSavedStyleMix,
  deleteSavedStyleMix,
  listSavedStyleMixes,
  updateSavedStyleMix,
} from '../../services/studio-api/savedStyleMixes';
import {
  resolveInstalledSavedStyleMix,
  selectedStyleSlotsToSavedMixSlots,
  type ResolvedSavedStyleMix,
} from './savedStyleMixLogic';
import type { SelectedStyleSlot } from './styleLayerComposer';

export type SavedStyleMixResolverFn = (
  mix: SavedStyleMix,
  options?: { maxSlots?: number },
) => Promise<ResolvedSavedStyleMix>;

interface UseSavedStyleMixesOptions {
  selectedStyles: SelectedStyleSlot[];
  maxSlots: number;
  /** Without it the composer cannot take a mix, so the saved mixes UI stays hidden. */
  onApplyMix?: (slots: SelectedStyleSlot[]) => void;
  resolveMix?: SavedStyleMixResolverFn;
}

type ActiveMixDialog =
  | { kind: 'save' }
  | { kind: 'rename'; mix: SavedStyleMix }
  | { kind: 'delete'; mix: SavedStyleMix }
  | null;

function sortMixesByUpdatedDesc(mixes: SavedStyleMix[]) {
  return [...mixes].sort(
    (a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id),
  );
}

export function useSavedStyleMixes({
  selectedStyles,
  maxSlots,
  onApplyMix,
  resolveMix = resolveInstalledSavedStyleMix,
}: UseSavedStyleMixesOptions) {
  const { t } = useT();
  const [mixes, setMixes] = useState<SavedStyleMix[]>([]);
  const [dialog, setDialog] = useState<ActiveMixDialog>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [applyingMixId, setApplyingMixId] = useState<string | null>(null);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const enabled = Boolean(onApplyMix);

  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) return;
    const controller = new AbortController();
    void listSavedStyleMixes({ signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted && mountedRef.current) {
          const next = sortMixesByUpdatedDesc(response.mixes ?? []);
          setMixes((current) => (current.length === 0 && next.length === 0 ? current : next));
        }
      })
      .catch(() => {
        // Passive load stays quiet when offline or in isolated unit tests without a backend.
      });
    return () => {
      mountedRef.current = false;
      controller.abort();
    };
  }, [enabled]);

  const openSaveDialog = useCallback(() => {
    setNameDraft('');
    setDialogError(null);
    setDialog({ kind: 'save' });
  }, []);

  const openRenameDialog = useCallback((mix: SavedStyleMix) => {
    setNameDraft(mix.name);
    setDialogError(null);
    setDialog({ kind: 'rename', mix });
  }, []);

  const openDeleteDialog = useCallback((mix: SavedStyleMix) => {
    setDialogError(null);
    setDialog({ kind: 'delete', mix });
  }, []);

  const closeDialog = useCallback(() => {
    if (busy) return;
    setDialog(null);
    setDialogError(null);
  }, [busy]);

  const submitSave = useCallback(async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed || selectedStyles.length === 0 || busy) return;
    setBusy(true);
    setDialogError(null);
    try {
      const created = await createSavedStyleMix({
        name: trimmed,
        slots: selectedStyleSlotsToSavedMixSlots(selectedStyles),
      });
      if (!mountedRef.current) return;
      setMixes((current) =>
        sortMixesByUpdatedDesc([created, ...current.filter((item) => item.id !== created.id)]),
      );
      setDialog(null);
      setNameDraft('');
      addToastToStore(t('styleMix.savedToast', { name: created.name }), 'success', 3000);
    } catch (error) {
      if (!mountedRef.current) return;
      setDialogError(error instanceof Error ? error.message : t('styleMix.saveError'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [busy, nameDraft, selectedStyles, t]);

  const submitRename = useCallback(async () => {
    if (dialog?.kind !== 'rename' || busy) return;
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    setBusy(true);
    setDialogError(null);
    try {
      const updated = await updateSavedStyleMix(dialog.mix.id, { name: trimmed });
      if (!mountedRef.current) return;
      setMixes((current) =>
        sortMixesByUpdatedDesc(current.map((item) => (item.id === updated.id ? updated : item))),
      );
      setDialog(null);
      setNameDraft('');
      addToastToStore(t('styleMix.renamedToast', { name: updated.name }), 'success', 3000);
    } catch (error) {
      if (!mountedRef.current) return;
      setDialogError(error instanceof Error ? error.message : t('styleMix.renameError'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [busy, dialog, nameDraft, t]);

  const confirmDelete = useCallback(async () => {
    if (dialog?.kind !== 'delete' || busy) return;
    const target = dialog.mix;
    setBusy(true);
    setDialogError(null);
    try {
      await deleteSavedStyleMix(target.id);
      if (!mountedRef.current) return;
      setMixes((current) => current.filter((item) => item.id !== target.id));
      setDialog(null);
      addToastToStore(t('styleMix.deletedToast', { name: target.name }), 'info', 3000);
    } catch (error) {
      if (!mountedRef.current) return;
      setDialogError(error instanceof Error ? error.message : t('styleMix.deleteError'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [busy, dialog, t]);

  const applyMix = useCallback(
    async (mix: SavedStyleMix) => {
      if (applyingMixId || !onApplyMix) return;
      setApplyingMixId(mix.id);
      setWarningMessage(null);
      try {
        const result = await resolveMix(mix, { maxSlots });
        if (!mountedRef.current) return;

        if (result.appliedSlots.length > 0) {
          onApplyMix(result.appliedSlots);
        }

        if (result.missingStyles.length > 0) {
          const stylesList = result.missingStyles.map((item) => item.presetName).join(', ');
          const warning =
            result.appliedSlots.length > 0
              ? t('styleMix.partialWarning', { name: mix.name, styles: stylesList })
              : t('styleMix.allMissingWarning', { name: mix.name, styles: stylesList });
          setWarningMessage(warning);
          addToastToStore(warning, 'warning', 7000);
        } else {
          addToastToStore(t('styleMix.appliedToast', { name: mix.name }), 'success', 3000);
        }
      } catch (error) {
        if (!mountedRef.current) return;
        const message = error instanceof Error ? error.message : t('styleMix.applyError');
        setWarningMessage(message);
        addToastToStore(message, 'error', 5000);
      } finally {
        if (mountedRef.current) setApplyingMixId(null);
      }
    },
    [applyingMixId, maxSlots, onApplyMix, resolveMix, t],
  );

  const dismissWarning = useCallback(() => setWarningMessage(null), []);

  return {
    enabled,
    mixes,
    dialog,
    nameDraft,
    setNameDraft,
    dialogError,
    busy,
    applyingMixId,
    warningMessage,
    dismissWarning,
    openSaveDialog,
    openRenameDialog,
    openDeleteDialog,
    closeDialog,
    submitSave,
    submitRename,
    confirmDelete,
    applyMix,
  };
}

export type SavedStyleMixesViewModel = ReturnType<typeof useSavedStyleMixes>;

export function SaveStyleMixHeaderButton({
  visible,
  onClick,
}: {
  visible: boolean;
  onClick: () => void;
}) {
  const { t } = useT();
  if (!visible) return null;
  return (
    <Button
      variant="ghost"
      type="button"
      data-save-style-mix=""
      onClick={onClick}
      className="cs-save-mix"
    >
      <Bookmark width={12} height={12} />
      <span>{t('styleMix.saveAction')}</span>
    </Button>
  );
}

export function SavedStyleMixesSection({ model }: { model: SavedStyleMixesViewModel }) {
  const { t } = useT();
  const inputId = useId();
  const {
    mixes,
    dialog,
    nameDraft,
    setNameDraft,
    dialogError,
    busy,
    applyingMixId,
    warningMessage,
    dismissWarning,
    openRenameDialog,
    openDeleteDialog,
    closeDialog,
    submitSave,
    submitRename,
    confirmDelete,
    applyMix,
  } = model;

  return (
    <>
      {warningMessage ? (
        <div className="cs-mix-warning" role="alert" data-saved-mix-warning="">
          <AlertTriangle
            width={13}
            height={13}
            className="cs-mix-warning-icon"
            aria-hidden="true"
          />
          <span className="cs-mix-warning-text">{warningMessage}</span>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={t('styleMix.dismissWarning')}
            onClick={dismissWarning}
            className="cs-mix-warning-dismiss"
          >
            <X width={12} height={12} />
          </Button>
        </div>
      ) : null}

      {mixes.length > 0 ? (
        <div className="cs-saved-mixes" data-saved-style-mixes="">
          <div className="cs-saved-mixes-heading">
            <h3>{t('styleMix.savedHeading')}</h3>
            <span className="cs-count">{mixes.length}</span>
          </div>
          <ul className="cs-saved-mixes-list">
            {mixes.map((mix) => {
              const isApplying = applyingMixId === mix.id;
              return (
                <li key={mix.id} className="cs-saved-mix-row" data-saved-mix-id={mix.id}>
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={isApplying}
                    aria-label={t('styleMix.applyAria', { name: mix.name })}
                    onClick={() => void applyMix(mix)}
                    className="cs-saved-mix-apply"
                  >
                    <span className="cs-saved-mix-name" data-tooltip={mix.name}>
                      {mix.name}
                    </span>
                    <span className="cs-saved-mix-count">
                      {t('styleMix.slotCount', { count: mix.slots.length })}
                    </span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    aria-label={t('styleMix.renameAria', { name: mix.name })}
                    data-tooltip={t('styleMix.renameSubmit')}
                    onClick={() => openRenameDialog(mix)}
                    className="cs-saved-mix-action"
                  >
                    <Pencil width={12} height={12} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    aria-label={t('styleMix.deleteAria', { name: mix.name })}
                    data-tooltip={t('styleMix.deleteSubmit')}
                    onClick={() => openDeleteDialog(mix)}
                    className="cs-saved-mix-action"
                  >
                    <Trash2 width={12} height={12} />
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {dialog?.kind === 'save' || dialog?.kind === 'rename' ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) closeDialog();
          }}
        >
          <DialogContent className="max-w-sm" data-saved-mix-dialog={dialog.kind}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (dialog.kind === 'save') void submitSave();
                else void submitRename();
              }}
              className="space-y-4"
            >
              <DialogHeader>
                <DialogTitle>
                  {dialog.kind === 'save'
                    ? t('styleMix.saveDialogTitle')
                    : t('styleMix.renameDialogTitle')}
                </DialogTitle>
                <DialogDescription>
                  {dialog.kind === 'save'
                    ? t('styleMix.saveDialogDescription')
                    : t('styleMix.renameDialogDescription', { name: dialog.mix.name })}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <label
                  htmlFor={inputId}
                  className="block text-xs font-medium text-[color:var(--wb-ink)]"
                >
                  {t('styleMix.nameLabel')}
                </label>
                <Input
                  id={inputId}
                  autoFocus
                  maxLength={MAX_SAVED_STYLE_MIX_NAME_LENGTH}
                  value={nameDraft}
                  placeholder={t('styleMix.namePlaceholder')}
                  onChange={(event) => setNameDraft(event.target.value)}
                  disabled={busy}
                />
                {dialogError ? (
                  <p className="text-xs text-[color:var(--wb-warning)]" role="alert">
                    {dialogError}
                  </p>
                ) : null}
              </div>
              <DialogFooter>
                <Button variant="ghost" type="button" onClick={closeDialog} disabled={busy}>
                  {t('styleMix.cancel')}
                </Button>
                <Button variant="default" type="submit" disabled={busy || !nameDraft.trim()}>
                  {busy
                    ? t('styleMix.saving')
                    : dialog.kind === 'save'
                      ? t('styleMix.saveSubmit')
                      : t('styleMix.renameSubmit')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}

      {dialog?.kind === 'delete' ? (
        <Dialog
          open
          role="alertdialog"
          onOpenChange={(open) => {
            if (!open) closeDialog();
          }}
        >
          <DialogContent className="max-w-sm" data-saved-mix-dialog="delete">
            <DialogHeader>
              <DialogTitle>{t('styleMix.deleteDialogTitle')}</DialogTitle>
              <DialogDescription>
                {t('styleMix.deleteDialogDescription', { name: dialog.mix.name })}
              </DialogDescription>
            </DialogHeader>
            {dialogError ? (
              <p className="text-xs text-[color:var(--wb-warning)]" role="alert">
                {dialogError}
              </p>
            ) : null}
            <DialogFooter>
              <Button variant="ghost" type="button" onClick={closeDialog} disabled={busy}>
                {t('styleMix.cancel')}
              </Button>
              <Button
                variant="destructive"
                type="button"
                onClick={() => void confirmDelete()}
                disabled={busy}
              >
                {busy ? t('styleMix.deleting') : t('styleMix.deleteSubmit')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
