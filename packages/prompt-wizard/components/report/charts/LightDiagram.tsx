import { useT } from "../../../../../lib/i18n";
import { MeasuredBadge } from "./MeasuredBadge";

export interface LightDiagramProps {
  /**
   * 0–360, the agent's `lighting.direction_deg` (see `services/ai/analysisRequest.ts`): 0 = from the
   * camera, 90 = from frame right, 180 = from behind the subject, 270 = from frame left. Drawn from
   * above with the camera at the bottom, so 90 lands on the right.
   */
  directionDeg?: number;
  /** 0–90 above the horizon. */
  elevationDeg?: number;
  temperatureK?: number;
  confidence?: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Top-down view of the main light, plus a side arc for its height. Always an estimate. */
export function LightDiagram({
  directionDeg,
  elevationDeg,
  temperatureK,
  confidence,
}: LightDiagramProps) {
  const { t } = useT();
  const hasDirection = typeof directionDeg === "number" && Number.isFinite(directionDeg);
  const hasElevation = typeof elevationDeg === "number" && Number.isFinite(elevationDeg);
  if (!hasDirection && !hasElevation) return null;

  const az = (((directionDeg ?? 0) % 360) + 360) % 360;
  const rad = (az * Math.PI) / 180;
  const R = 40;
  const lx = 50 + R * Math.sin(rad);
  const ly = 50 + R * Math.cos(rad);
  const el = clamp(elevationDeg ?? 0, 0, 90);
  const elRad = (el * Math.PI) / 180;
  const sx = 12 + 40 * Math.cos(elRad);
  const sy = 56 - 40 * Math.sin(elRad);

  return (
    <div data-testid="light-diagram">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold text-app-muted">
          {t("promptWizard.sheet.light.diagram")}
        </span>
        <MeasuredBadge kind="estimated" confidence={confidence} />
      </div>
      <div className="flex flex-wrap gap-2">
        {hasDirection && (
          <svg
            viewBox="0 0 100 100"
            className="h-[7.5rem] w-[7.5rem] shrink-0 rounded-md border border-app-line bg-app-inset"
            role="img"
            aria-label={t("promptWizard.sheet.light.direction", { degrees: Math.round(az) })}
          >
            <circle
              cx="50"
              cy="50"
              r={R}
              className="fill-none stroke-app-line"
              strokeDasharray="2 3"
            />
            <line
              x1="50"
              y1="50"
              x2={lx}
              y2={ly}
              className="stroke-app-warning"
              strokeWidth="1.5"
            />
            <circle cx={lx} cy={ly} r="6" className="fill-app-warning" />
            <circle cx="50" cy="50" r="7" className="fill-app-muted" />
            <rect x="43" y="90" width="14" height="7" rx="1.5" className="fill-app-text" />
            <text x="50" y="86" textAnchor="middle" className="fill-app-muted" fontSize="6">
              {t("promptWizard.sheet.light.camera")}
            </text>
            <text x="50" y="42" textAnchor="middle" className="fill-app-muted" fontSize="6">
              {t("promptWizard.sheet.light.subject")}
            </text>
          </svg>
        )}
        {hasElevation && (
          <svg
            viewBox="0 0 64 64"
            className="h-[7.5rem] w-[7.5rem] shrink-0 rounded-md border border-app-line bg-app-inset"
            role="img"
            aria-label={t("promptWizard.sheet.light.elevation", { degrees: Math.round(el) })}
          >
            <line x1="8" y1="56" x2="60" y2="56" className="stroke-app-line" />
            <path
              d={`M 52 56 A 40 40 0 0 0 ${sx} ${sy}`}
              className="fill-none stroke-app-line"
              strokeDasharray="2 3"
              transform="translate(0 0)"
            />
            <line
              x1="12"
              y1="56"
              x2={sx}
              y2={sy}
              className="stroke-app-warning"
              strokeWidth="1.5"
            />
            <circle cx={sx} cy={sy} r="4" className="fill-app-warning" />
            <circle cx="12" cy="56" r="3" className="fill-app-muted" />
            <text x="32" y="10" textAnchor="middle" className="fill-app-muted" fontSize="5">
              {t("promptWizard.sheet.light.side")}
            </text>
          </svg>
        )}
        <div className="flex w-full flex-wrap gap-x-3 text-[10px] text-app-muted">
          {hasDirection && (
            <p className="font-mono text-app-text">
              {t("promptWizard.sheet.light.direction", { degrees: Math.round(az) })}
            </p>
          )}
          {hasElevation && (
            <p className="font-mono text-app-text">
              {t("promptWizard.sheet.light.elevation", { degrees: Math.round(el) })}
            </p>
          )}
          {typeof temperatureK === "number" && temperatureK > 0 && (
            <p className="font-mono text-app-text">
              {t("promptWizard.sheet.light.temperature", { kelvin: Math.round(temperatureK) })}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
