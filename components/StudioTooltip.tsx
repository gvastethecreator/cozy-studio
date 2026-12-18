import React, { useEffect, useRef, useState } from 'react';
import { TooltipText } from './ui/TooltipText';
import { Tooltip as TooltipRoot, TooltipContent } from './ui/tooltip';

type TooltipPosition = 'top' | 'bottom' | 'left' | 'right';

function resolveTooltipSide(anchor: HTMLElement | null): TooltipPosition {
  const side = anchor?.closest<HTMLElement>('[data-tooltip-side]')?.dataset.tooltipSide;
  return side === 'top' || side === 'bottom' || side === 'left' || side === 'right' ? side : 'top';
}

/** Studio delegates native help to one anchored customUI tooltip per active control. */
function AnchoredTooltip({
  anchor,
  content,
  position = 'top',
  className,
  delay = 300,
}: {
  anchor: HTMLElement | null;
  content: React.ReactNode;
  position?: TooltipPosition;
  className?: string;
  delay?: number;
}) {
  const [shown, setShown] = useState<{
    anchor: HTMLElement;
    content: React.ReactNode;
    position: TooltipPosition;
  } | null>(null);
  const latestContent = useRef(content);
  const latestPosition = useRef(position);
  React.useLayoutEffect(() => {
    latestContent.current = content;
    latestPosition.current = position;
  }, [content, position]);
  const [open, setOpen] = useState(false);
  const popup = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setOpen(false);
    if (!anchor || anchor.getAttribute('aria-expanded') === 'true') return;
    const timer = window.setTimeout(() => {
      if (anchor.isConnected && anchor.getAttribute('aria-expanded') !== 'true') {
        setShown({
          anchor,
          content: latestContent.current,
          position: latestPosition.current,
        });
        setOpen(true);
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [anchor, delay]);
  const visible =
    open &&
    shown?.anchor === anchor &&
    !!anchor?.isConnected &&
    anchor.getAttribute('aria-expanded') !== 'true';
  React.useLayoutEffect(() => {
    if (!visible || !anchor || !popup.current) return;
    const previous = anchor.getAttribute('aria-describedby');
    anchor.setAttribute('aria-describedby', [previous, popup.current.id].filter(Boolean).join(' '));
    return () => {
      if (previous) anchor.setAttribute('aria-describedby', previous);
      else anchor.removeAttribute('aria-describedby');
    };
  }, [visible, anchor]);
  if (!shown) return null;
  const activeSide = anchor === shown.anchor ? position : shown.position;
  return (
    <TooltipRoot
      open={visible}
      onOpenChange={setOpen}
      onOpenChangeComplete={(next) => {
        if (!next) setShown(null);
      }}
      disableHoverablePopup
    >
      <TooltipContent
        ref={popup}
        anchor={shown.anchor}
        side={activeSide}
        sideOffset={activeSide === 'right' || activeSide === 'left' ? 12 : 8}
        collisionPadding={8}
        className={`max-w-[min(22rem,calc(100vw-16px))] px-3 py-2 text-start ${className ?? ''}`}
      >
        <TooltipText
          content={anchor === shown.anchor ? content : shown.content}
          title={
            shown.anchor.dataset.tooltipTitle ??
            (shown.anchor.dataset.tooltip
              ? (shown.anchor.getAttribute('aria-label') ?? undefined)
              : undefined)
          }
        />
      </TooltipContent>
    </TooltipRoot>
  );
}

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  position?: TooltipPosition;
  className?: string;
  contentClassName?: string;
  hidden?: boolean;
  delay?: number;
}

const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  position = 'top',
  className = '',
  contentClassName = '',
  hidden = false,
  delay,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const root = ref.current;
    const close = () => setOpen(false);
    root?.addEventListener('click', close);
    root?.addEventListener('contextmenu', close, true);
    return () => {
      root?.removeEventListener('click', close);
      root?.removeEventListener('contextmenu', close, true);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', close, true);
    return () => document.removeEventListener('keydown', close, true);
  }, [open]);
  return (
    <div
      ref={ref}
      className={`tooltip inline-flex ${className}`}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') setOpen(true);
      }}
      onPointerLeave={() => {
        if (!ref.current?.contains(document.activeElement)) setOpen(false);
      }}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) setOpen(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      {children}
      <AnchoredTooltip
        anchor={
          open && !hidden
            ? (ref.current?.querySelector<HTMLElement>('button, a, input, [tabindex]') ??
              ref.current)
            : null
        }
        content={content}
        position={position}
        className={contentClassName}
        delay={delay}
      />
    </div>
  );
};

export default Tooltip;

const TEXT_FIELD =
  'textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="color"], [type="file"])';

/** Native controls share one help surface; explicit Tooltip owns rich content. */
export function ControlTooltips() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const activeAnchor = useRef<HTMLElement | null>(null);
  useEffect(() => {
    activeAnchor.current = anchor;
  }, [anchor]);
  useEffect(() => {
    const enter = (event: Event) => {
      if ('pointerType' in event && event.pointerType === 'touch') return;
      const target = event.target instanceof Element ? event.target : null;
      // Focus moved by a click or by a dialog is not keyboard navigation.
      if (event.type === 'focusin' && !target?.matches(':focus-visible')) return;
      // A text field is always focus-visible; its name must not cover what the person types.
      if (event.type === 'focusin' && target?.matches(TEXT_FIELD)) return;
      const control = target?.closest<HTMLElement>(
        '[data-tooltip], button, [role="button"][aria-label], input[aria-label], select[aria-label]',
      );
      const next =
        control &&
        control.getAttribute('aria-expanded') !== 'true' &&
        !control.closest('[data-tooltip-off]') &&
        !control.closest('.tooltip, [role="tooltip"]')
          ? control
          : null;
      activeAnchor.current = next;
      setAnchor(next);
    };
    const leave = (event: Event) => {
      const related = 'relatedTarget' in event ? event.relatedTarget : null;
      if (related instanceof Node && activeAnchor.current?.contains(related)) return;
      activeAnchor.current = null;
      setAnchor(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeAnchor.current) {
        setAnchor(null);
      }
    };
    document.addEventListener('pointerover', enter);
    document.addEventListener('focusin', enter);
    document.addEventListener('pointerout', leave);
    document.addEventListener('focusout', leave);
    document.addEventListener('click', leave);
    document.addEventListener('contextmenu', leave, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerover', enter);
      document.removeEventListener('focusin', enter);
      document.removeEventListener('pointerout', leave);
      document.removeEventListener('focusout', leave);
      document.removeEventListener('click', leave);
      document.removeEventListener('contextmenu', leave, true);
      document.removeEventListener('keydown', key, true);
    };
  }, []);
  const content =
    anchor?.dataset.tooltip ||
    anchor?.getAttribute('aria-description') ||
    anchor?.getAttribute('aria-label');
  const side = resolveTooltipSide(anchor);
  return (
    <AnchoredTooltip
      anchor={
        anchor?.isConnected && anchor.getAttribute('aria-expanded') !== 'true' && content
          ? anchor
          : null
      }
      content={content}
      position={side}
    />
  );
}
