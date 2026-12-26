import {
  IconFolderOpen as FolderIcon,
  IconFolderPlus as FolderPlus,
  IconPencil as TypeIcon,
} from '@tabler/icons-react';
import { useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useT } from '../lib/i18n';
import type { PickFolderPurpose } from '../packages/shared/src/systemContracts';
import { StudioApiError } from '../services/studio-api/http';
import { pickFolder } from '../services/studio-api/system';

/** Remembered for the page: a system without a folder dialog will not grow one. */
let dialogUnavailable = false;

const PICKER_TITLES = {
  images: 'onboarding.library.pickerTitleImages',
  'studio-data': 'onboarding.library.pickerTitleData',
  comfy: 'onboarding.library.pickerTitleComfy',
} as const satisfies Record<PickFolderPurpose, string>;

/**
 * "Choose folder…" opens the operating system's dialog through the local server. Typing the path
 * stays available, and is the only way when the system has no dialog.
 */
export function FolderPicker({
  purpose,
  value,
  onPick,
  disabled = false,
  allowTyping = true,
  addLabel,
  dialogTitle,
  draftKey,
  draftHint,
}: {
  purpose: PickFolderPurpose;
  value: string;
  onPick: (path: string) => void;
  disabled?: boolean;
  /** False where a path input is already on screen. */
  allowTyping?: boolean;
  /** Adds one more folder to a list, from its heading: this names the button. */
  addLabel?: string;
  /** The title of the system's dialog, when the purpose alone does not say it. */
  dialogTitle?: string;
  /** An unconfirmed path for this tab only. Restoring it must never call onPick. */
  draftKey?: string;
  draftHint?: (path: string) => string;
}) {
  const { t } = useT();
  const inputId = useId();
  const actionsRef = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(dialogUnavailable);
  const [isPicking, setPicking] = useState(false);
  const [draft, setTyped] = useState<string | null>(() => {
    if (!draftKey) return null;
    try {
      return sessionStorage.getItem(draftKey);
    } catch {
      return null;
    }
  });
  const setDraft = (text: string | null) => {
    setTyped(text);
    if (!draftKey) return;
    try {
      if (text) sessionStorage.setItem(draftKey, text);
      else sessionStorage.removeItem(draftKey);
    } catch {
      /* Typing still works when browser storage is unavailable. */
    }
  };
  const [message, setMessage] = useState<string | null>(null);

  const choose = async () => {
    setPicking(true);
    setMessage(null);
    try {
      const result = await pickFolder({
        purpose,
        initialPath: value || undefined,
        title: dialogTitle ?? t(PICKER_TITLES[purpose]),
      });
      if ('path' in result) {
        setDraft(null);
        onPick(result.path);
      } else if ('unavailable' in result) {
        dialogUnavailable = true;
        setUnavailable(true);
        if (allowTyping) setDraft(draft ?? value);
      }
    } catch (error) {
      setMessage(
        error instanceof StudioApiError && error.code === 'picker_busy'
          ? t('onboarding.library.pickerBusy')
          : error instanceof Error
            ? error.message
            : String(error),
      );
    } finally {
      setPicking(false);
    }
  };

  /** The field goes away with the focus in it: the button that opened it takes the focus back. */
  const closeDraft = () => {
    setDraft(null);
    requestAnimationFrame(() =>
      actionsRef.current?.querySelector<HTMLElement>('button:last-of-type')?.focus(),
    );
  };

  const applyDraft = () => {
    if (disabled || isPicking) return;
    const path = draft?.trim() ?? '';
    if (!/^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(path)) {
      setMessage(t('onboarding.library.invalidPath'));
      return;
    }
    setMessage(null);
    closeDraft();
    onPick(path);
  };

  return (
    <div className="studio-folder-picker" data-add={addLabel ? '' : undefined}>
      <div ref={actionsRef} className="studio-folder-picker-actions">
        {addLabel && allowTyping && !unavailable && draft === null ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            aria-label={t('onboarding.library.typePath')}
            data-tooltip={t('onboarding.library.typePath')}
            onClick={() => setDraft(value)}
          >
            <TypeIcon aria-hidden="true" />
          </Button>
        ) : null}
        {unavailable && !addLabel ? null : (
          <Button
            type="button"
            variant={addLabel ? 'secondary' : 'outline'}
            size="sm"
            disabled={disabled || isPicking}
            onClick={() => (unavailable ? setDraft(draft ?? value) : void choose())}
          >
            {addLabel ? <FolderPlus aria-hidden="true" /> : <FolderIcon aria-hidden="true" />}
            {addLabel ?? t('onboarding.library.choose')}
          </Button>
        )}
        {allowTyping && draft === null && !addLabel ? (
          <Button
            type="button"
            variant="link"
            size="sm"
            disabled={disabled}
            onClick={() => setDraft(value)}
          >
            {t('onboarding.library.typePath')}
          </Button>
        ) : null}
      </div>
      {unavailable && (!addLabel || draft !== null) ? (
        <p className="studio-folder-picker-note">{t('onboarding.library.pickerUnavailable')}</p>
      ) : null}
      {draft !== null ? (
        <div className="studio-folder-picker-typed">
          <label htmlFor={inputId} className="sr-only">
            {t('onboarding.library.paste')}
          </label>
          <Input
            id={inputId}
            autoFocus
            value={draft}
            placeholder={t('onboarding.library.paste')}
            disabled={disabled}
            aria-describedby={message || draftHint ? inputId + '-hint' : undefined}
            onChange={(event) => {
              setMessage(null);
              setDraft(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              applyDraft();
            }}
          />
          <Button type="button" size="sm" disabled={disabled} onClick={applyDraft}>
            {t('onboarding.library.use')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              closeDraft();
              setMessage(null);
            }}
          >
            {t('onboarding.library.cancel')}
          </Button>
        </div>
      ) : null}
      {message ? (
        <p id={inputId + '-hint'} className="studio-folder-picker-error" role="alert">
          {message}
        </p>
      ) : draftHint && draft !== null ? (
        <p className="studio-folder-picker-note" role="status" id={inputId + '-hint'}>
          {draftHint(draft.trim())}
        </p>
      ) : null}
    </div>
  );
}
