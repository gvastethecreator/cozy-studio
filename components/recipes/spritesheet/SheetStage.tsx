// The sheet as it will be cut: its shape, its color and one prompt for each cell.
import React, { useEffect, useRef, useState } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { useT } from '../../../lib/i18n';

const MOVES: Record<string, (cols: number) => number> = {
  ArrowLeft: () => -1,
  ArrowRight: () => 1,
  ArrowUp: (cols) => -cols,
  ArrowDown: (cols) => cols,
};

export function SheetStage({
  cols,
  rows,
  ratio,
  fill,
  divider,
  guides,
  prompts,
  onPrompt,
}: {
  cols: number;
  rows: number;
  /** Width over height of the whole sheet. */
  ratio: number;
  /** The color behind the cells, or null for a transparent sheet. */
  fill: string | null;
  divider: string | null;
  guides: boolean;
  prompts: Record<number, string>;
  onPrompt: (cell: number, prompt: string) => void;
}) {
  const { t } = useT();
  const count = cols * rows;
  const [editing, setEditing] = useState<number | null>(null);
  // One cell takes the Tab key; the arrows move between them.
  const [current, setCurrent] = useState(0);
  const cells = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const open = editing !== null && editing < count ? editing : null;
  const filled = Array.from({ length: count }, (_, cell) => prompts[cell]).filter((prompt) =>
    prompt?.trim(),
  ).length;

  useEffect(() => {
    if (open !== null) input.current?.focus();
  }, [open]);

  const focusCell = (cell: number) => {
    setCurrent(cell);
    cells.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus();
  };

  return (
    <div className="sheet-stage">
      <div className="workflow-picture">
        <div
          ref={cells}
          role="group"
          aria-label={t('sheet.cells')}
          className="sheet-cells"
          data-guides={guides || undefined}
          data-clear={fill === null || undefined}
          data-divided={divider ? '' : undefined}
          style={
            {
              '--picture-ratio': ratio,
              '--sheet-fill': fill ?? 'transparent',
              '--sheet-line': divider ?? 'transparent',
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
            } as React.CSSProperties
          }
          onKeyDown={(event) => {
            const move = MOVES[event.key]?.(cols);
            const from = Number((event.target as HTMLElement).dataset.cell);
            if (!move || !Number.isInteger(from)) return;
            event.preventDefault();
            const next = from + move;
            if (next >= 0 && next < count) focusCell(next);
          }}
        >
          {Array.from({ length: count }, (_, cell) => (
            <button
              key={cell}
              type="button"
              data-cell={cell}
              data-open={open === cell || undefined}
              data-filled={prompts[cell]?.trim() ? '' : undefined}
              aria-label={t('recipe.spritesheet.editCellPrompt', { number: cell + 1 })}
              aria-description={prompts[cell] || undefined}
              data-tooltip={prompts[cell] || undefined}
              tabIndex={cell === Math.min(current, count - 1) ? 0 : -1}
              className="sheet-cell"
              onClick={() => {
                setCurrent(cell);
                setEditing(cell);
              }}
            >
              <span className="sheet-cell-number">{cell + 1}</span>
              {prompts[cell] ? <span className="sheet-cell-prompt">{prompts[cell]}</span> : null}
            </button>
          ))}
        </div>
      </div>
      <div className="sheet-foot">
        {open === null ? (
          <p>{filled ? t('sheet.cells.filled', { filled, count }) : t('sheet.cells.note')}</p>
        ) : (
          <div className="sheet-editor">
            <span aria-hidden="true">{t('recipe.spritesheet.cell', { number: open + 1 })}</span>
            <Textarea
              key={open}
              ref={input}
              rows={1}
              variant="ghost"
              size="sm"
              value={prompts[open] ?? ''}
              aria-label={t('recipe.spritesheet.cellPrompt', { number: open + 1 })}
              placeholder={t('sheet.cells.placeholder')}
              className="sheet-editor-input custom-scrollbar"
              onChange={(event) => onPrompt(open, event.target.value)}
              onBlur={() => setEditing((cell) => (cell === open ? null : cell))}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                const enter = event.key === 'Enter' && !event.shiftKey;
                if (!enter && event.key !== 'Escape') return;
                event.preventDefault();
                if (enter && open + 1 < count) {
                  setCurrent(open + 1);
                  setEditing(open + 1);
                } else {
                  setEditing(null);
                  focusCell(open);
                }
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
