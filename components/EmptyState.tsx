import React, { useEffect, useRef } from 'react';
import { IconInfoCircle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  variant?: 'default' | 'secondary' | 'ghost';
  /** The explanation of the action, shown as its tooltip. */
  tooltip?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

export interface EmptyStateProps {
  title: React.ReactNode;
  icon?: React.ReactNode;
  /** Longer explanation, shown in a tooltip on the info mark beside the title. */
  info?: string;
  /** One short line under the title, only when it carries a fact (a query, a count). */
  detail?: React.ReactNode;
  actions?: EmptyStateAction[];
  children?: React.ReactNode;
  /** `page` fills a view; `compact` sits in a list, panel or rail. */
  size?: 'page' | 'compact';
  /** `error` drops the backdrop and tints the icon. */
  tone?: 'default' | 'error';
  /** The animated backdrop. On by default, off for errors. */
  backdrop?: boolean;
  titleAs?: 'h2' | 'h3' | 'p';
  className?: string;
  role?: React.AriaRole;
  'data-testid'?: string;
}

/** Opens a top-level Studio view through the hash router. */
export function openStudioView(view: 'library' | 'recipes' | 'styles' | 'jobs') {
  window.location.hash = view;
}

type BackdropModule = typeof import('../lib/emptyBackdrop/mistRenderer');
let backdropModule: Promise<BackdropModule> | null = null;
// The shader stays out of the startup chunks: the first empty state loads it.
const loadBackdrop = () => (backdropModule ??= import('../lib/emptyBackdrop/mistRenderer'));

function useEmptyBackdrop(
  ref: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
  compact: boolean,
) {
  useEffect(() => {
    const element = ref.current;
    // Without WebGL (tests, old browsers) the CSS glow stays on its own.
    if (
      !enabled ||
      !element ||
      typeof window === 'undefined' ||
      !('WebGLRenderingContext' in window)
    )
      return;
    let detach: (() => void) | undefined;
    let cancelled = false;
    loadBackdrop().then(
      (module) => {
        if (!cancelled) detach = module.attachEmptyBackdrop(element, { compact });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      detach?.();
    };
  }, [ref, enabled, compact]);
}

/**
 * The one empty state of Studio: an icon, a short title, an optional info tooltip and up to three
 * actions over a slow mist. Explanations go in tooltips, not on screen.
 */
export function EmptyState({
  title,
  icon,
  info,
  detail,
  actions,
  children,
  size = 'page',
  tone = 'default',
  backdrop,
  titleAs,
  className,
  role,
  'data-testid': testId,
}: EmptyStateProps) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const compact = size === 'compact';
  const showBackdrop = backdrop ?? tone !== 'error';
  useEmptyBackdrop(backdropRef, showBackdrop, compact);
  const Title = titleAs ?? (compact ? 'p' : 'h2');
  return (
    <div
      className={cn('es', className)}
      data-size={size}
      data-tone={tone}
      data-empty-state=""
      role={role}
      data-testid={testId}
    >
      {showBackdrop ? <div ref={backdropRef} className="es-backdrop" aria-hidden="true" /> : null}
      <div className="es-body">
        {icon ? (
          <div className="es-icon" aria-hidden="true">
            {icon}
          </div>
        ) : null}
        <Title className="es-title">
          {title}
          {info ? (
            <span
              className="es-info"
              role="img"
              tabIndex={0}
              aria-label={info}
              data-tooltip-title={typeof title === 'string' ? title : undefined}
              data-tooltip={info}
            >
              <IconInfoCircle aria-hidden="true" />
            </span>
          ) : null}
        </Title>
        {detail ? <p className="es-detail">{detail}</p> : null}
        {actions?.length ? (
          <div className="es-actions">
            {actions.map((action) => (
              <Button
                key={action.label}
                type="button"
                variant={action.variant ?? 'secondary'}
                size={compact ? 'sm' : 'default'}
                data-tooltip={action.tooltip}
                disabled={action.disabled}
                className={action.className}
                onClick={action.onClick}
              >
                {action.icon}
                {action.label}
              </Button>
            ))}
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}
