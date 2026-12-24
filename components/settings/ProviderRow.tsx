import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../lib/i18n';
import { useComfyServer } from '../../hooks/useComfyServer';
import { getProviderManifest } from '../../packages/shared/src/providers/registry';
import { ProviderGlyph } from '../ProviderBrandMark';
import { RowDetails, RowDetailsButton, RowState, type RowTone } from './RowDetails';

export type ProviderRowTone = RowTone;

export interface ProviderRowState {
  tone: ProviderRowTone;
  text: ReactNode;
  /** The state for screen readers, when the line says how to connect instead: it has no dot. */
  spoken?: string;
}

/** What the provider in use adds to its row: its model, and its other defaults in the details. */
export interface ProviderInUse {
  model: ReactNode;
  options?: ReactNode;
  notice?: ReactNode;
}

/** A control that leaves the page takes the focus with it: it goes back to the provider's row. */
export function keepFocusOnProvider(providerId: string, within: ParentNode = document) {
  const row = [...within.querySelectorAll<HTMLElement>('[data-provider]')].find(
    (item) => item.dataset.provider === providerId,
  );
  // Anywhere else, the person has moved on.
  if (row && document.activeElement?.contains(row) && document.activeElement !== row)
    row.querySelector<HTMLElement>(':is(button, input):not(:disabled)')?.focus();
}

/**
 * One provider, the same for built-in, custom and extension providers: its icon, its name and state,
 * one action, and everything else behind the arrow.
 */
export function ProviderRow({
  providerId,
  name,
  badge,
  state,
  action,
  notice,
  details,
  startOpen = false,
  inUse = false,
}: {
  providerId: string;
  name: string;
  badge?: ReactNode;
  state: ProviderRowState;
  /** `reveal` unfolds the details and puts the focus in their first field. */
  action?: ReactNode | ((row: { open: boolean; reveal: () => void }) => ReactNode);
  /** What is wrong and its fix; it shows without opening the row. */
  notice?: ReactNode;
  details: ReactNode;
  startOpen?: boolean;
  inUse?: boolean;
}) {
  const { t } = useT();
  const nameId = useId();
  const detailsId = useId();
  const region = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(startOpen);
  const [focusField, setFocusField] = useState(false);
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);
  useEffect(() => {
    if (!focusField) return;
    // After the row unfolds: only then can the browser scroll the field into view.
    const timer = window.setTimeout(() => {
      region.current?.querySelector<HTMLElement>('input:not(:disabled)')?.focus();
      setFocusField(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [focusField]);
  const reveal = () => {
    setOpen(true);
    setFocusField(true);
  };
  const Row = inUse ? 'div' : 'li';
  return (
    <Row
      className="settings-provider-row"
      data-provider={providerId}
      data-in-use={inUse || undefined}
      data-unavailable={state.tone === 'muted' ? '' : undefined}
    >
      <div className="settings-provider-row-line">
        <span
          aria-hidden="true"
          className="settings-provider-row-icon"
          data-custom={getProviderManifest(providerId)?.origin === 'custom' || undefined}
        >
          <ProviderGlyph providerId={providerId} size={20} />
        </span>
        <span className="settings-provider-row-text">
          <span className="settings-provider-row-name">
            <span id={nameId}>{name}</span>
            {badge}
          </span>
          <RowState tone={state.spoken ? null : state.tone}>
            {state.spoken ? <span className="sr-only">{state.spoken}. </span> : null}
            {state.text}
          </RowState>
        </span>
        <span className="settings-provider-row-action">
          {typeof action === 'function' ? action({ open, reveal }) : action}
        </span>
        <RowDetailsButton
          open={open}
          onOpenChange={setOpen}
          controls={detailsId}
          label={t('extensions.row.details', { name })}
        />
      </div>
      {notice}
      <RowDetails id={detailsId} labelledBy={nameId} open={open} regionRef={region}>
        {details}
      </RowDetails>
    </Row>
  );
}

/** The state of a ComfyUI provider whose server does not run; Start is the row's action. */
export function ComfyOffState() {
  const { t } = useT();
  const starting = useComfyServer()?.launcher?.starting;
  return t(starting ? 'comfyWidget.starting' : 'comfyWidget.off');
}
