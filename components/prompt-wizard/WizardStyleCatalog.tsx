import { useEffect, useRef, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useT } from '../../lib/i18n';
import type { WizardMessageKey as MessageKey } from '../../packages/prompt-wizard/i18n';
import { StylePresetCatalogSearchSurface } from '../recipes/StylePresetCatalogSearchSurface';
import type { StylePresetCatalogSearchResult } from '../recipes/stylePresetManifests';
import { serializeWorkflowStyle } from '../recipes/stylePromptText';
import { loadStyleRuntimePack } from '../recipes/stylesData';

/** A failure the user can act on, shown with its own text. */
class CatalogError extends Error {
  constructor(readonly key: MessageKey) {
    super(key);
    this.name = 'CatalogError';
  }
}

/** A style the chat names: its ids and display name, never its text. */
export interface PickedStyle {
  packId: string;
  presetId: string;
  name: string;
}

/**
 * The one style catalog of Prompt Wizard, Cozy's Style Packs. With `onApply` the style text
 * goes to the session notes; with `onPickStyle` (the chat) only the style's ids and name leave.
 */
export default function WizardStyleCatalog({
  onClose,
  onApply,
  onPickStyle,
}: {
  onClose: () => void;
  onApply?: (directions: string, signal: AbortSignal) => Promise<void>;
  onPickStyle?: (style: PickedStyle) => void;
}) {
  const { t } = useT();
  const dialog = useDialogFocus(true, onClose, undefined, 'input[type="search"], input');
  const pending = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<{ message: string; error?: boolean }>();
  useEffect(() => () => pending.current?.abort(), []);

  const choose = async (result: StylePresetCatalogSearchResult) => {
    if (onPickStyle) {
      onPickStyle({ packId: result.packId, presetId: result.id, name: result.name });
      onClose();
      return;
    }
    if (pending.current || !onApply) return;
    const attempt = new AbortController();
    pending.current = attempt;
    setStatus({ message: t('promptWizard.report.catalog.loading') });
    try {
      const pack = await loadStyleRuntimePack(result.packId);
      attempt.signal.throwIfAborted();
      const preset = pack?.presets.find((entry) => entry.id === result.id);
      if (!preset) throw new CatalogError('promptWizard.report.catalog.gone');
      const directions = serializeWorkflowStyle(preset);
      if (!directions) throw new CatalogError('promptWizard.report.catalog.empty');
      await onApply(directions, attempt.signal);
      if (!attempt.signal.aborted) onClose();
    } catch (error) {
      if (!attempt.signal.aborted) {
        setStatus({
          message: t(
            error instanceof CatalogError ? error.key : 'promptWizard.report.catalog.failed',
          ),
          error: true,
        });
      }
    } finally {
      pending.current = null;
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-modal="true"
      aria-label={t('promptWizard.report.catalog.label')}
      tabIndex={-1}
      className="studio-modal studio-scrim fixed inset-0 p-0 sm:p-6"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('promptWizard.shell.confirm.cancel')}
        onClick={onClose}
        className="fixed inset-0 cursor-default"
      />
      <div className="studio-dialog relative z-10 mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-hidden">
          <StylePresetCatalogSearchSurface
            workflowPromptOnly={!onPickStyle}
            applyPresetLabel={(name) =>
              t(onPickStyle ? 'styleCatalog.addToChat' : 'styleCatalog.addToNotes', { name })
            }
            onClose={onClose}
            onApplyPreset={(result) => void choose(result)}
            onSelectPreset={(result) => void choose(result)}
          />
        </div>
        {status && (
          <p
            role={status.error ? 'alert' : 'status'}
            className={`shrink-0 border-t border-app-line px-4 py-2 [overflow-wrap:anywhere] ${status.error ? 'text-app-danger' : 'text-app-muted'}`}
          >
            {status.message}
          </p>
        )}
      </div>
    </dialog>
  );
}
