import { useId, useState, type ReactNode } from 'react';
import { TooltipBubble } from '../../../components/ui/TooltipBubble';

export function Tooltip({ content, children }: { content: ReactNode; children: ReactNode }) {
  const id = useId();
  const [focused, setFocused] = useState<HTMLElement | null>(null);
  const [hovered, setHovered] = useState<HTMLElement | null>(null);

  return (
    <div
      className="inline-flex"
      onMouseEnter={(event) => setHovered(event.currentTarget.firstElementChild as HTMLElement)}
      onMouseLeave={() => setHovered(null)}
      onFocus={(event) => setFocused(event.target)}
      onBlur={() => setFocused(null)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        setHovered(null);
        setFocused(null);
      }}
    >
      {children}
      <TooltipBubble id={id} anchor={focused ?? hovered} content={content} />
    </div>
  );
}
