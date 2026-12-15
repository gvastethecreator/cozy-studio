import { Button } from '@/components/ui/button';
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react';
import { IconDots as MoreHoriz } from '@tabler/icons-react';
import { t } from '../lib/i18n';

/** A compact caption and an upward disclosure, shared by image catalogs. */
export function CatalogCardBackdrop({
  title,
  label,
  children,
  interactive = true,
  onExpandedChange,
}: {
  title: ReactNode;
  label: string;
  children?: ReactNode;
  interactive?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const notifyClosed = useEffectEvent(() => onExpandedChange?.(false));
  useEffect(() => {
    if (!expanded) return;
    const closeOutside = (event: PointerEvent) => {
      const card = ref.current?.closest('.catalog-art-card');
      if (event.target instanceof Node && !card?.contains(event.target)) {
        setExpanded(false);
        notifyClosed();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [expanded]);
  return (
    <div
      ref={ref}
      className="catalog-backdrop"
      data-expanded={expanded}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          setExpanded(false);
          onExpandedChange?.(false);
          ref.current?.querySelector<HTMLButtonElement>('.catalog-backdrop-toggle')?.focus();
        }
      }}
    >
      <div className="catalog-backdrop-caption">
        <div className="catalog-backdrop-title" data-tooltip={label}>
          {title}
        </div>
        {interactive && children ? (
          <Button
            variant="ghost"
            type="button"
            aria-label={t('catalogCard.actionsFor', { name: label })}
            aria-expanded={expanded}
            aria-controls={id}
            onClick={(event) => {
              event.stopPropagation();
              setExpanded(!expanded);
              onExpandedChange?.(!expanded);
            }}
            className="catalog-backdrop-toggle"
          >
            <MoreHoriz width={16} height={16} />
          </Button>
        ) : null}
      </div>
      {children ? (
        <div id={id} className="catalog-backdrop-content">
          {children}
        </div>
      ) : null}
    </div>
  );
}
