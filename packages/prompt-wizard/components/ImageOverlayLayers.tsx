import { useState } from 'react';
import {
  IconVectorBezier as CurveArray,
  IconCrosshair as Position,
  IconSquareDashed as SquareDashed,
  IconLayoutGridFilled as ViewGrid,
} from '@tabler/icons-react';
import { useT } from '../../../lib/i18n';
import { useReportFocus } from '../store/reportFocus';
import type { Session } from '../types';

export interface ImageOverlayLayersProps {
  session: Session;
}

type LayerKey = 'thirds' | 'focal' | 'guides' | 'boxes';

const ICONS = {
  thirds: ViewGrid,
  focal: Position,
  guides: CurveArray,
  boxes: SquareDashed,
} as const;

/**
 * Thirds, focal points, guide lines and piece boxes over the reference image, in 0–1000
 * coordinates. The parent box has the image's exact size, so the layer fills it. A click on a box
 * calls `useReportFocus().focusElement`.
 */
export function ImageOverlayLayers({ session }: ImageOverlayLayersProps) {
  const { t } = useT();
  const [on, setOn] = useState<Record<LayerKey, boolean>>({
    thirds: false,
    focal: false,
    guides: false,
    boxes: false,
  });
  const focusedId = useReportFocus((state) =>
    state.sessionId === session.id ? state.elementId : null,
  );
  const focusElement = useReportFocus((state) => state.focusElement);

  const composition = session.visualAnalysis?.composition;
  const focal = (composition?.focal_points ?? []).filter(
    (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
  );
  const guides = (composition?.guide_lines ?? []).filter((line) => line.points.length >= 2);
  // Largest first: later boxes paint on top, so a small box inside a big one stays clickable.
  const boxArea = ([ymin, xmin, ymax, xmax]: [number, number, number, number]) =>
    Math.abs(ymax - ymin) * Math.abs(xmax - xmin);
  const boxes = (session.elements ?? [])
    .filter((element) => element.box_2d)
    .sort((a, b) => boxArea(b.box_2d!) - boxArea(a.box_2d!));

  const available: Record<LayerKey, boolean> = {
    thirds: true,
    focal: focal.length > 0,
    guides: guides.length > 0,
    boxes: boxes.length > 0,
  };
  const labels: Record<LayerKey, string> = {
    thirds: t('promptWizard.sheet.layers.thirds'),
    focal: t('promptWizard.sheet.layers.focal'),
    guides: t('promptWizard.sheet.layers.guides'),
    boxes: t('promptWizard.sheet.layers.boxes'),
  };
  const keys = (Object.keys(available) as LayerKey[]).filter((key) => available[key]);

  return (
    <div className="absolute inset-0" data-testid="image-overlay">
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        {on.thirds && (
          <g
            className="stroke-white"
            strokeOpacity="0.85"
            strokeWidth="1.25"
            vectorEffect="non-scaling-stroke"
            data-layer="thirds"
          >
            {[1000 / 3, 2000 / 3].map((p) => (
              <g key={p}>
                <line x1={p} x2={p} y1="0" y2="1000" vectorEffect="non-scaling-stroke" />
                <line x1="0" x2="1000" y1={p} y2={p} vectorEffect="non-scaling-stroke" />
              </g>
            ))}
          </g>
        )}
        {on.guides &&
          guides.map((line, index) => (
            <polyline
              key={index}
              data-layer="guides"
              points={line.points.map(([x, y]) => `${x},${y}`).join(' ')}
              fill="none"
              stroke="#fbbf24"
              strokeWidth="2"
              strokeDasharray="8 5"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
      </svg>

      {on.focal &&
        focal.map((point, index) => (
          <span
            key={index}
            data-layer="focal"
            title={point.label}
            className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-red-500/70 shadow"
            style={{ left: `${point.x / 10}%`, top: `${point.y / 10}%` }}
          />
        ))}

      {on.boxes &&
        boxes.map((element) => {
          const [ymin, xmin, ymax, xmax] = element.box_2d!;
          const active = focusedId === element.id;
          return (
            <button
              key={element.id}
              type="button"
              data-layer="boxes"
              data-active={active}
              aria-label={t('promptWizard.sheet.layers.box', { label: element.label })}
              title={element.label}
              onClick={() => focusElement(session.id, element.id, 'overlay')}
              className={`absolute border-2 text-left ${
                active
                  ? 'border-sky-300 bg-sky-400/25'
                  : 'border-sky-400 bg-sky-400/10 hover:bg-sky-400/25'
              }`}
              style={{
                left: `${xmin / 10}%`,
                top: `${ymin / 10}%`,
                width: `${(xmax - xmin) / 10}%`,
                height: `${(ymax - ymin) / 10}%`,
              }}
            >
              <span className="absolute left-0 top-0 max-w-full truncate bg-sky-500 px-1 text-[9px] font-semibold leading-tight text-white">
                {element.label}
              </span>
            </button>
          );
        })}

      <div
        role="group"
        aria-label={t('promptWizard.sheet.layers.label')}
        className="absolute bottom-1.5 right-1.5 flex gap-1 rounded-lg bg-black/60 p-1"
      >
        {keys.map((key) => {
          const Icon = ICONS[key];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on[key]}
              aria-label={labels[key]}
              title={labels[key]}
              data-layer-toggle={key}
              onClick={() => setOn((current) => ({ ...current, [key]: !current[key] }))}
              className={`flex h-6 w-6 items-center justify-center rounded-md ${
                on[key] ? 'bg-white text-black' : 'text-white hover:bg-white/20'
              }`}
            >
              <Icon width={14} height={14} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
