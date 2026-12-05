import { useT } from "../../../../../lib/i18n";
import type { VisualAnalysis } from "../../../types";
import { MeasuredBadge } from "./MeasuredBadge";

/** Four boxes: lens, aperture, angle, framing. Always estimated, with the agent's confidence. */
export function CameraCard({ camera }: { camera: VisualAnalysis["camera"] }) {
  const { t } = useT();
  const none = t("promptWizard.sheet.camera.unknown");
  const cells = [
    {
      key: "lens",
      label: t("promptWizard.sheet.camera.lens"),
      value:
        typeof camera.lens_mm_eq === "number"
          ? t("promptWizard.sheet.camera.lensValue", { mm: Math.round(camera.lens_mm_eq) })
          : none,
    },
    {
      key: "aperture",
      label: t("promptWizard.sheet.camera.aperture"),
      value:
        typeof camera.aperture_num === "number"
          ? t("promptWizard.sheet.camera.apertureValue", { number: camera.aperture_num })
          : none,
    },
    {
      key: "angle",
      label: t("promptWizard.sheet.camera.angle"),
      value: camera.angle ? t(`promptWizard.sheet.angle.${camera.angle}`) : none,
    },
    {
      key: "framing",
      label: t("promptWizard.sheet.camera.framing"),
      value: camera.framing ? t(`promptWizard.sheet.framing.${camera.framing}`) : none,
    },
  ];
  return (
    <section data-testid="camera-card">
      <header className="mb-2 flex items-center justify-between gap-2">
        <h5 className="text-xs font-bold text-app-text">{t("promptWizard.sheet.camera")}</h5>
        <MeasuredBadge kind="estimated" confidence={camera.confidence} />
      </header>
      <dl className="grid grid-cols-2 gap-1.5">
        {cells.map((cell) => (
          <div
            key={cell.key}
            className="rounded-md border border-dashed border-app-line bg-app-inset px-2 py-1.5"
          >
            <dt className="text-[10px] text-app-muted">{cell.label}</dt>
            <dd
              className={`text-sm font-semibold ${cell.value === none ? "text-app-muted" : "text-app-text"}`}
            >
              {cell.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
