import { useT } from "../../../../../lib/i18n";
import type { MeasuredImage } from "../../../types";
import { MeasuredBadge } from "./MeasuredBadge";

const VIEW_W = 256;
const VIEW_H = 56;

/** Shadows, midtones and highlights over the 32 measured luma bins. */
export function LightHistogram({ histogram }: { histogram: MeasuredImage["histogram"] }) {
  const { t, formatNumber } = useT();
  if (!histogram?.length) return null;
  const peak = Math.max(...histogram, 1e-6);
  const third = histogram.length / 3;
  const sums = [0, 0, 0];
  histogram.forEach((value, index) => {
    sums[Math.min(2, Math.floor(index / third))] += value;
  });
  const total = sums.reduce((a, b) => a + b, 0) || 1;
  const names = [
    t("promptWizard.sheet.light.shadows"),
    t("promptWizard.sheet.light.midtones"),
    t("promptWizard.sheet.light.highlights"),
  ];
  const barW = VIEW_W / histogram.length;

  return (
    <div data-testid="light-histogram">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold text-app-muted">
          {t("promptWizard.sheet.light.histogram")}
        </span>
        <MeasuredBadge kind="measured" />
      </div>
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className="w-full rounded-md border border-app-line bg-app-inset"
        role="img"
        aria-label={t("promptWizard.sheet.light.histogram")}
        preserveAspectRatio="none"
        height={VIEW_H}
      >
        {histogram.map((value, index) => {
          const h = (value / peak) * (VIEW_H - 4);
          return (
            <rect
              key={index}
              x={index * barW + 0.5}
              y={VIEW_H - h}
              width={barW - 1}
              height={h}
              className="fill-app-accent"
              opacity={0.45 + 0.2 * Math.min(2, Math.floor(index / third))}
            />
          );
        })}
        {[1, 2].map((i) => (
          <line
            key={i}
            x1={i * (VIEW_W / 3)}
            x2={i * (VIEW_W / 3)}
            y1="0"
            y2={VIEW_H}
            className="stroke-app-line"
            strokeDasharray="2 3"
          />
        ))}
      </svg>
      <div className="mt-1 grid grid-cols-3 text-[10px] text-app-muted">
        {names.map((name, index) => (
          <span
            key={name}
            className={index === 1 ? "text-center" : index === 2 ? "text-right" : ""}
          >
            {name}{" "}
            <span className="font-mono text-app-text">
              {formatNumber(sums[index] / total, { style: "percent", maximumFractionDigits: 0 })}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
