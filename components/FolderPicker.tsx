import { IconFolderOpen as FolderIcon } from '@tabler/icons-react';
import { useId, useState } from 'react';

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
  wildcards: 'wildcards.manage.pickerTitle',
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
}: {
  purpose: PickFolderPurpose;
  value: string;
  onPick: (path: string) => void;
  disabled?: boolean;
  /** False where a path input is already on screen. */
  allowTyping?: boolean;
}) {
  const { t } = useT();
  const inputId = useId();
  const [unavailable, setUnavailable] = useState(dialogUnavailable);
  const [isPicking, setPicking] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const choose = async () => {
    setPicking(true);
    setMessage(null);
    try {
      const result = await pickFolder({
        purpose,
        initialPath: value || undefined,
        title: t(PICKER_TITLES[purpose]),
      });
      if ('path' in result) {
        setDraft(null);
        onPick(result.path);
      } else if ('unavailable' in result) {
        dialogUnavailable = true;
        setUnavailable(true);
        if (allowTyping) setDraft(value);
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

  const applyDraft = () => {
    const path = draft?.trim() ?? '';
    if (!/^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(path)) {
      setMessage(t('onboarding.library.invalidPath'));
      return;
    }
    setMessage(null);
    setDraft(null);
    onPick(path);
  };

  return (
    <div className="studio-folder-picker">
      <div className="studio-folder-picker-actions">
        {unavailable ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || isPicking}
            onClick={() => void choose()}
          >
            <FolderIcon aria-hidden="true" />
            {t('onboarding.library.choose')}
          </Button>
        )}
        {allowTyping && draft === null ? (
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
      {unavailable ? (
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
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              applyDraft();
            }}
          />
          <Button type="button" size="sm" onClick={applyDraft}>
            {t('onboarding.library.use')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(null);
              setMessage(null);
            }}
          >
            {t('onboarding.library.cancel')}
          </Button>
        </div>
      ) : null}
      {message ? (
        <p className="studio-folder-picker-error" role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
