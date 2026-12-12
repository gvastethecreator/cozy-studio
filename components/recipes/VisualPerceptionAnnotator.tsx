import { t, useT } from '../../lib/i18n';
import React, { useCallback, useRef, useState } from 'react';
import {
  IconBoxMargin as BoxToolIcon,
  IconCheck as CheckIcon,
  IconCopy as CopyIcon,
  IconCrosshair as PointToolIcon,
  IconTrashFilled as TrashIcon,
  IconArrowBackUp as UndoIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  VISUAL_PERCEPTION_MASK_PALETTE,
  serializeGeometricAnnotationsJson,
  type VisualPerceptionAnnotation,
} from '../../packages/shared/src/visualPerceptionContract';

type AnnotatorTool = 'point' | 'box_2d';

interface DragBoxState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface VisualPerceptionAnnotatorProps {
  imageSrc: string | null;
  imageName?: string;
  annotations: VisualPerceptionAnnotation[];
  onChange: (next: VisualPerceptionAnnotation[]) => void;
}

function clamp1000(value: number) {
  return Math.max(0, Math.min(1000, Math.round(value)));
}

function AnnotatorToolbar({
  tool,
  selectedColor,
  count,
  onToolChange,
  onColorChange,
  onUndo,
  onClear,
}: {
  tool: AnnotatorTool;
  selectedColor: string;
  count: number;
  onToolChange: (next: AnnotatorTool) => void;
  onColorChange: (hex: string) => void;
  onUndo: () => void;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="xs"
          variant={tool === 'point' ? 'default' : 'secondary'}
          aria-pressed={tool === 'point'}
          onClick={() => onToolChange('point')}
        >
          <PointToolIcon width={14} height={14} aria-hidden="true" />
          {t('perception.marks.point')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={tool === 'box_2d' ? 'default' : 'secondary'}
          aria-pressed={tool === 'box_2d'}
          onClick={() => onToolChange('box_2d')}
        >
          <BoxToolIcon width={14} height={14} aria-hidden="true" />
          {t('perception.marks.box')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label={t('perception.marks.color')}
        >
          {VISUAL_PERCEPTION_MASK_PALETTE.map((hex) => {
            const active = selectedColor === hex;
            return (
              <button
                key={hex}
                type="button"
                aria-label={t('perception.marks.selectColor', { hex })}
                aria-pressed={active}
                onClick={() => onColorChange(hex)}
                style={{ backgroundColor: hex }}
                className={`size-4 rounded-full border transition-transform ${
                  active
                    ? 'scale-110 border-white ring-2 ring-[color:var(--wb-accent)]'
                    : 'border-black/40 opacity-85 hover:opacity-100'
                }`}
              />
            );
          })}
        </div>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={count === 0}
          onClick={onUndo}
          aria-label={t('perception.marks.undo')}
        >
          <UndoIcon width={14} height={14} aria-hidden="true" />
          {t('library.batch.undo')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={count === 0}
          onClick={onClear}
          aria-label={t('perception.marks.clearAll')}
        >
          <TrashIcon width={13} height={13} aria-hidden="true" />
          {t('perception.focus.clear')}
        </Button>
      </div>
    </div>
  );
}

function AnnotationOverlaySvg({
  annotations,
  dragBox,
  selectedColor,
}: {
  annotations: VisualPerceptionAnnotation[];
  dragBox: DragBoxState | null;
  selectedColor: string;
}) {
  return (
    <svg
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 size-full"
      aria-hidden="true"
    >
      {annotations.map((ann, index) =>
        ann.kind === 'box_2d' ? (
          <g key={ann.id}>
            <rect
              x={ann.box_2d[1]}
              y={ann.box_2d[0]}
              width={ann.box_2d[3] - ann.box_2d[1]}
              height={ann.box_2d[2] - ann.box_2d[0]}
              fill={ann.mask_hex_color}
              fillOpacity={0.22}
              stroke={ann.mask_hex_color}
              strokeWidth={6}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={ann.box_2d[1] + 10}
              y={Math.max(24, ann.box_2d[0] + 24)}
              fill="#FFFFFF"
              stroke="#000000"
              strokeWidth={3}
              paintOrder="stroke"
              fontSize={28}
              fontWeight={700}
            >
              {index + 1}
            </text>
          </g>
        ) : (
          <g key={ann.id}>
            <circle
              cx={ann.point[1]}
              cy={ann.point[0]}
              r={14}
              fill={ann.mask_hex_color}
              stroke="#FFFFFF"
              strokeWidth={4}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={ann.point[1] + 18}
              y={ann.point[0] + 8}
              fill="#FFFFFF"
              stroke="#000000"
              strokeWidth={3}
              paintOrder="stroke"
              fontSize={26}
              fontWeight={700}
            >
              {index + 1}
            </text>
          </g>
        ),
      )}
      {dragBox ? (
        <rect
          x={Math.min(dragBox.startX, dragBox.currentX)}
          y={Math.min(dragBox.startY, dragBox.currentY)}
          width={Math.abs(dragBox.currentX - dragBox.startX)}
          height={Math.abs(dragBox.currentY - dragBox.startY)}
          fill={selectedColor}
          fillOpacity={0.18}
          stroke={selectedColor}
          strokeWidth={4}
          strokeDasharray="10 6"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
    </svg>
  );
}

function AnnotationItemList({
  annotations,
  onChange,
}: {
  annotations: VisualPerceptionAnnotation[];
  onChange: (next: VisualPerceptionAnnotation[]) => void;
}) {
  const [copied, setCopied] = useState(false);
  if (annotations.length === 0) return null;
  const jsonPreview = serializeGeometricAnnotationsJson(annotations);
  const handleCopyJson = () => {
    void navigator.clipboard?.writeText(jsonPreview).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1.5">
        {annotations.map((ann, index) => (
          <div
            key={ann.id}
            className="flex min-w-0 items-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 py-1 text-xs"
          >
            <span
              className="size-3 shrink-0 rounded-full border border-white/40"
              style={{ backgroundColor: ann.mask_hex_color }}
              aria-hidden="true"
            />
            <span className="shrink-0 font-mono text-[11px] text-[color:var(--wb-muted)]">
              #{index + 1}{' '}
              {ann.kind === 'box_2d'
                ? `${t('perception.marks.boxShort')} [${ann.box_2d.join(', ')}]`
                : `${t('perception.marks.pointShort')} [${ann.point.join(', ')}]`}
            </span>
            <Input
              value={ann.label ?? ''}
              maxLength={80}
              aria-label={t('perception.marks.label', { index: index + 1 })}
              placeholder={t('perception.marks.optional')}
              className="h-6 min-w-0 flex-1 border-transparent bg-transparent px-1.5 text-xs"
              onChange={(event) => {
                const value = event.target.value;
                onChange(
                  annotations.map((entry) =>
                    entry.id === ann.id ? { ...entry, label: value || undefined } : entry,
                  ),
                );
              }}
            />
            <button
              type="button"
              aria-label={t('perception.marks.remove', { index: index + 1 })}
              onClick={() => onChange(annotations.filter((entry) => entry.id !== ann.id))}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
            >
              <TrashIcon width={12} height={12} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>

      <details className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2.5 py-1.5 text-xs">
        <summary className="flex cursor-pointer items-center justify-between font-medium text-[color:var(--wb-muted)]">
          <span>{t('perception.marks.json', { count: annotations.length })}</span>
        </summary>
        <div className="mt-2 flex flex-col gap-1.5">
          <pre className="max-h-36 overflow-auto rounded bg-black/30 p-2 font-mono text-[11px] leading-relaxed text-[color:var(--wb-ink)]">
            {jsonPreview}
          </pre>
          <div className="flex justify-end">
            <Button type="button" size="xs" variant="secondary" onClick={handleCopyJson}>
              {copied ? (
                <CheckIcon width={12} height={12} aria-hidden="true" />
              ) : (
                <CopyIcon width={12} height={12} aria-hidden="true" />
              )}
              {copied ? t('settings.maintenance.promptsCopied') : t('perception.marks.copyJson')}
            </Button>
          </div>
        </div>
      </details>
    </div>
  );
}

export const VisualPerceptionAnnotator: React.FC<VisualPerceptionAnnotatorProps> = ({
  imageSrc,
  imageName,
  annotations,
  onChange,
}) => {
  useT();
  const [tool, setTool] = useState<AnnotatorTool>('point');
  const [selectedColor, setSelectedColor] = useState<string>(VISUAL_PERCEPTION_MASK_PALETTE[0]!);
  const [dragBox, setDragBox] = useState<DragBoxState | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const nextColor = (count: number) =>
    VISUAL_PERCEPTION_MASK_PALETTE[count % VISUAL_PERCEPTION_MASK_PALETTE.length]!;

  const toCoords = useCallback((clientX: number, clientY: number) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: clamp1000(((clientX - rect.left) / rect.width) * 1000),
      y: clamp1000(((clientY - rect.top) / rect.height) * 1000),
    };
  }, []);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const coords = toCoords(event.clientX, event.clientY);
      if (!coords) return;
      if (tool === 'point') {
        const updated: VisualPerceptionAnnotation[] = [
          ...annotations,
          {
            id: `pt-${Date.now()}-${annotations.length + 1}`,
            kind: 'point',
            point: [coords.y, coords.x],
            mask_hex_color: selectedColor,
          },
        ];
        onChange(updated);
        setSelectedColor(nextColor(updated.length));
        return;
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragBox({ startX: coords.x, startY: coords.y, currentX: coords.x, currentY: coords.y });
    },
    [annotations, onChange, selectedColor, toCoords, tool],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!dragBox) return;
      const coords = toCoords(event.clientX, event.clientY);
      if (coords)
        setDragBox((cur) => (cur ? { ...cur, currentX: coords.x, currentY: coords.y } : null));
    },
    [dragBox, toCoords],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!dragBox) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      const ymin = Math.min(dragBox.startY, dragBox.currentY);
      const ymax = Math.max(dragBox.startY, dragBox.currentY);
      const xmin = Math.min(dragBox.startX, dragBox.currentX);
      const xmax = Math.max(dragBox.startX, dragBox.currentX);
      setDragBox(null);
      if (ymax - ymin < 12 || xmax - xmin < 12) return;
      const updated: VisualPerceptionAnnotation[] = [
        ...annotations,
        {
          id: `box-${Date.now()}-${annotations.length + 1}`,
          kind: 'box_2d',
          box_2d: [ymin, xmin, ymax, xmax],
          mask_hex_color: selectedColor,
        },
      ];
      onChange(updated);
      setSelectedColor(nextColor(updated.length));
    },
    [annotations, dragBox, onChange, selectedColor],
  );

  const handlePointerCancel = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragBox(null);
  }, []);

  return (
    <section
      aria-label={t('perception.marks.annotator')}
      className="flex min-w-0 flex-col gap-3 rounded-surface border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-3"
    >
      <AnnotatorToolbar
        tool={tool}
        selectedColor={selectedColor}
        count={annotations.length}
        onToolChange={setTool}
        onColorChange={setSelectedColor}
        onUndo={() => onChange(annotations.slice(0, -1))}
        onClear={() => onChange([])}
      />
      {imageSrc ? (
        <div className="flex justify-center overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2">
          <div
            ref={overlayRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            className="relative inline-block max-h-[340px] max-w-full cursor-crosshair select-none touch-none"
          >
            <img
              src={imageSrc}
              alt={
                imageName
                  ? t('perception.marks.reference', { name: imageName })
                  : t('perception.marks.image')
              }
              draggable={false}
              className="block max-h-[340px] max-w-full rounded-[4px] object-contain"
            />
            <AnnotationOverlaySvg
              annotations={annotations}
              dragBox={dragBox}
              selectedColor={selectedColor}
            />
          </div>
        </div>
      ) : (
        <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-4 py-6 text-center text-xs text-[color:var(--wb-muted)]">
          {t('perception.marks.hint')}
        </div>
      )}
      <AnnotationItemList annotations={annotations} onChange={onChange} />
    </section>
  );
};
