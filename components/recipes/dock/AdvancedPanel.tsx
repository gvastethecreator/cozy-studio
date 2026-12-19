// The advanced settings of a workflow: one panel beside the picture, the same for every workflow.
import React, { useEffect, useRef } from 'react';
import {
  IconAdjustmentsHorizontal as Sliders,
  IconLockFilled as Lock,
  IconRestore as Restore,
  IconX as Close,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useT } from '../../../lib/i18n';

/** Opens the panel. Its dot says that a value is not the default. */
export function AdvancedButton({
  open,
  changed,
  onToggle,
  ref,
}: {
  open: boolean;
  changed: boolean;
  onToggle: () => void;
  ref?: React.Ref<HTMLButtonElement>;
}) {
  const { t } = useT();
  const label = t(changed ? 'dock.advanced.openChanged' : 'dock.advanced.open');
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-expanded={open}
      data-tooltip={label}
      data-changed={changed || undefined}
      className="dock-icon-switch dock-advanced-button"
      onClick={onToggle}
    >
      <Sliders width={18} height={18} aria-hidden="true" />
    </button>
  );
}

export function AdvancedPanel({
  open,
  changed,
  onClose,
  onReset,
  children,
}: {
  open: boolean;
  changed: boolean;
  onClose: () => void;
  onReset: () => void;
  children: React.ReactNode;
}) {
  const { t } = useT();
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) panelRef.current?.focus({ preventScroll: true });
  }, [open]);
  const resetLabel = t(changed ? 'dock.advanced.reset' : 'dock.advanced.resetOff');
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label={t('dock.advanced.title')}
      className="dock-advanced"
      data-open={open || undefined}
      inert={!open}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dock-advanced-inner">
        <header className="dock-advanced-head">
          <Sliders width={16} height={16} aria-hidden="true" />
          <h3>{t('dock.advanced.title')}</h3>
          <span data-tooltip={resetLabel}>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={resetLabel}
              disabled={!changed}
              onClick={() => {
                // Reset disables this button. Keep Escape and Tab inside the open panel.
                panelRef.current?.focus({ preventScroll: true });
                onReset();
              }}
            >
              <Restore aria-hidden="true" />
            </Button>
          </span>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t('dock.advanced.close')}
            data-tooltip={t('dock.advanced.close')}
            onClick={onClose}
          >
            <Close aria-hidden="true" />
          </Button>
        </header>
        <div className="dock-advanced-body custom-scrollbar">{children}</div>
      </div>
    </section>
  );
}

/** Settings that change the same thing in the picture. */
export function AdvancedGroup({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="dock-advanced-group" aria-label={title}>
      <h4>
        {icon}
        {title}
      </h4>
      {children}
    </section>
  );
}

export interface AutoValue {
  /** Studio chooses the value now. */
  active: boolean;
  onAuto: () => void;
}

function AutoChip({ auto, label }: { auto: AutoValue; label: string }) {
  const { t } = useT();
  return (
    <button
      type="button"
      className="dock-auto"
      aria-pressed={auto.active}
      aria-label={`${label} · ${t('dock.auto')}`}
      data-tooltip={t(auto.active ? 'dock.auto.on' : 'dock.auto.back')}
      onClick={() => {
        if (!auto.active) auto.onAuto();
      }}
    >
      {t('dock.auto')}
    </button>
  );
}

/**
 * One setting: its name, the value in use and Auto on one line, the control on the same line or
 * below. `off` disables it and says why; `fix` is what makes it work, in the same row.
 */
export function AdvancedRow({
  label,
  hint,
  value,
  auto,
  off,
  fix,
  stack = false,
  children,
}: {
  label: string;
  hint: string;
  value?: string;
  auto?: AutoValue;
  off?: string | null;
  fix?: React.ReactNode;
  stack?: boolean;
  children?: React.ReactNode;
}) {
  const control = children ? (
    <div className="dock-row-control" inert={Boolean(off)}>
      {children}
    </div>
  ) : null;
  return (
    <div
      className="dock-row"
      data-off={off ? '' : undefined}
      data-tooltip-title={label}
      data-tooltip={off ?? undefined}
    >
      <div className="dock-row-line">
        <span
          className="dock-row-label"
          tabIndex={0}
          data-tooltip-title={label}
          data-tooltip={off ?? hint}
        >
          {label}
          {off ? <Lock width={12} height={12} aria-hidden="true" /> : null}
          {off ? <span className="sr-only">{off}</span> : null}
        </span>
        {value ? <span className="dock-row-value">{value}</span> : null}
        {auto && !off ? <AutoChip auto={auto} label={label} /> : null}
        {stack ? null : control}
      </div>
      {stack ? control : null}
      {fix}
    </div>
  );
}
