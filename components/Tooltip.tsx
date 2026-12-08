import React, { useEffect, useId, useRef, useState } from 'react';
import { TooltipBubble } from './ui/TooltipBubble';

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  position?: 'top' | 'bottom';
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
  const id = useId();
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
      <TooltipBubble
        anchor={
          open && !hidden
            ? (ref.current?.querySelector<HTMLElement>('button, a, input, [tabindex]') ??
              ref.current)
            : null
        }
        content={content}
        id={id}
        position={position}
        className={contentClassName}
        delay={delay}
      />
    </div>
  );
};

export default Tooltip;
