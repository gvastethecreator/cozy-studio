// Points and boxes on the person's picture. Each mark has one handle: drag it to move the mark.
import React, { useRef, useState } from 'react';
import { useT } from '../../../lib/i18n';
import type { VisualPerceptionAnnotation } from '../../../packages/shared/src/visualPerceptionContract';

export type MarkTool = VisualPerceptionAnnotation['kind'];

interface Place {
  x: number;
  y: number;
}

/** A smaller box is a press that slipped, not a box. */
const MIN_BOX = 12;
const KEY_MOVES: Record<string, [number, number]> = {
  ArrowLeft: [-10, 0],
  ArrowRight: [10, 0],
  ArrowUp: [0, -10],
  ArrowDown: [0, 10],
};

const clamp = (value: number, max = 1000) => Math.max(0, Math.min(max, Math.round(value)));

function moveMark(
  mark: VisualPerceptionAnnotation,
  dx: number,
  dy: number,
): VisualPerceptionAnnotation {
  if (mark.kind === 'point')
    return { ...mark, point: [clamp(mark.point[0] + dy), clamp(mark.point[1] + dx)] };
  const [top, left, bottom, right] = mark.box_2d;
  const y = clamp(top + dy, 1000 - (bottom - top));
  const x = clamp(left + dx, 1000 - (right - left));
  return { ...mark, box_2d: [y, x, y + bottom - top, x + right - left] };
}

function resizeBox(
  mark: VisualPerceptionAnnotation,
  dx: number,
  dy: number,
): VisualPerceptionAnnotation {
  if (mark.kind === 'point') return mark;
  const [top, left, bottom, right] = mark.box_2d;
  return {
    ...mark,
    box_2d: [
      top,
      left,
      Math.max(top + MIN_BOX, clamp(bottom + dy)),
      Math.max(left + MIN_BOX, clamp(right + dx)),
    ],
  };
}

export function MarkLayer({
  marks,
  tool,
  color,
  canAdd,
  selected,
  onSelect,
  onChange,
}: {
  marks: VisualPerceptionAnnotation[];
  tool: MarkTool;
  /** The color of the next mark. */
  color: string;
  canAdd: boolean;
  selected: number | null;
  onSelect: (index: number | null) => void;
  onChange: (marks: VisualPerceptionAnnotation[]) => void;
}) {
  const { t } = useT();
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    start: Place;
    index: number;
    mark: VisualPerceptionAnnotation;
    change: typeof moveMark;
  } | null>(null);
  const [drawing, setDrawing] = useState<{ from: Place; to: Place } | null>(null);

  const place = (event: React.PointerEvent): Place => {
    const box = layer.current!.getBoundingClientRect();
    return {
      x: clamp(((event.clientX - box.left) / box.width) * 1000),
      y: clamp(((event.clientY - box.top) / box.height) * 1000),
    };
  };
  const replace = (index: number, mark: VisualPerceptionAnnotation) =>
    onChange(marks.map((item, at) => (at === index ? mark : item)));
  const add = (mark: VisualPerceptionAnnotation) => {
    onChange([...marks, mark]);
    onSelect(null);
  };

  /** Drag handlers of one handle: the dot of a mark or the corner of a box. */
  const handle = (index: number, change: typeof moveMark) => ({
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { start: place(event), index, mark: marks[index]!, change };
      onSelect(index);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const current = drag.current;
      if (!current) return;
      event.stopPropagation();
      const now = place(event);
      replace(
        current.index,
        current.change(current.mark, now.x - current.start.x, now.y - current.start.y),
      );
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      if (drag.current) event.stopPropagation();
      drag.current = null;
    },
    onPointerCancel: () => {
      drag.current = null;
    },
  });

  const draft = drawing && {
    x: Math.min(drawing.from.x, drawing.to.x),
    y: Math.min(drawing.from.y, drawing.to.y),
    width: Math.abs(drawing.to.x - drawing.from.x),
    height: Math.abs(drawing.to.y - drawing.from.y),
  };

  return (
    <div
      ref={layer}
      role="group"
      aria-label={t('perceive.marks')}
      className="mark-layer"
      data-adding={canAdd || undefined}
      onPointerDown={(event) => {
        if (!canAdd || event.button !== 0) return;
        const at = place(event);
        if (tool === 'point') {
          add({
            id: `ann-${marks.length + 1}`,
            kind: 'point',
            point: [at.y, at.x],
            mask_hex_color: color,
          });
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrawing({ from: at, to: at });
      }}
      onPointerMove={(event) => {
        if (!drawing) return;
        const to = place(event);
        setDrawing((current) => current && { ...current, to });
      }}
      onPointerUp={() => {
        if (!draft) return;
        setDrawing(null);
        if (draft.width < MIN_BOX || draft.height < MIN_BOX) return;
        add({
          id: `ann-${marks.length + 1}`,
          kind: 'box_2d',
          box_2d: [draft.y, draft.x, draft.y + draft.height, draft.x + draft.width],
          mask_hex_color: color,
        });
      }}
      onPointerCancel={() => setDrawing(null)}
    >
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        {marks.map((mark, index) =>
          mark.kind === 'box_2d' ? (
            <rect
              key={index}
              x={mark.box_2d[1]}
              y={mark.box_2d[0]}
              width={mark.box_2d[3] - mark.box_2d[1]}
              height={mark.box_2d[2] - mark.box_2d[0]}
              fill={mark.mask_hex_color}
              fillOpacity={0.2}
              stroke={mark.mask_hex_color}
              strokeWidth={index === selected ? 4 : 2.5}
              vectorEffect="non-scaling-stroke"
            />
          ) : null,
        )}
        {draft ? (
          <rect
            {...draft}
            fill={color}
            fillOpacity={0.18}
            stroke={color}
            strokeWidth={2.5}
            strokeDasharray="7 5"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
      {marks.map((mark, index) => {
        const [y, x] = mark.kind === 'point' ? mark.point : mark.box_2d;
        const name = t(mark.kind === 'point' ? 'perceive.mark.point' : 'perceive.mark.box', {
          index: index + 1,
        });
        return (
          <React.Fragment key={index}>
            <button
              type="button"
              className="mark-handle"
              aria-pressed={index === selected}
              aria-label={mark.label ? `${name}: ${mark.label}` : name}
              data-tooltip={`${mark.label ? `${mark.label} · ` : ''}${t('perceive.mark.hint')}`}
              style={
                {
                  left: `${x / 10}%`,
                  top: `${y / 10}%`,
                  '--mark': mark.mask_hex_color,
                } as React.CSSProperties
              }
              onFocus={() => onSelect(index)}
              onKeyDown={(event) => {
                if (event.key === 'Delete' || event.key === 'Backspace') {
                  event.preventDefault();
                  onChange(marks.filter((_, at) => at !== index));
                  onSelect(null);
                  return;
                }
                const move = KEY_MOVES[event.key];
                if (!move) return;
                event.preventDefault();
                replace(index, (event.shiftKey ? resizeBox : moveMark)(mark, ...move));
              }}
              {...handle(index, moveMark)}
            >
              {index + 1}
            </button>
            {mark.kind === 'box_2d' ? (
              <span
                aria-hidden="true"
                className="mark-corner"
                style={
                  {
                    left: `${mark.box_2d[3] / 10}%`,
                    top: `${mark.box_2d[2] / 10}%`,
                    '--mark': mark.mask_hex_color,
                  } as React.CSSProperties
                }
                {...handle(index, resizeBox)}
              />
            ) : null}
          </React.Fragment>
        );
      })}
    </div>
  );
}
