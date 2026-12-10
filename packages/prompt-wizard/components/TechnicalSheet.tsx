import { memo } from 'react';
import { useT } from '../../../lib/i18n';
import type { Session } from '../types';
import { CameraCard } from './report/charts/CameraCard';
import { LightDiagram } from './report/charts/LightDiagram';
import { LightHistogram } from './report/charts/LightHistogram';
import { MeasuredBadge } from './report/charts/MeasuredBadge';
import { PaletteChart } from './report/charts/PaletteChart';
import { SaveAsStyleButton } from './SaveAsStyleButton';

export interface TechnicalSheetProps {
  session: Session;
}

const hasCameraNumbers = (camera: NonNullable<Session['visualAnalysis']>['camera']) =>
  camera.lens_mm_eq !== undefined ||
  camera.aperture_num !== undefined ||
  Boolean(camera.angle) ||
  Boolean(camera.framing);

/** A save hands over a new session object; the sheet repaints only when what it draws changed. */
const sameSheet = (previous: TechnicalSheetProps, next: TechnicalSheetProps) =>
  previous.session === next.session ||
  (previous.session.id === next.session.id &&
    previous.session.name === next.session.name &&
    previous.session.media === next.session.media &&
    previous.session.measured === next.session.measured &&
    previous.session.visualAnalysis === next.session.visualAnalysis &&
    previous.session.detectedTags === next.session.detectedTags);

/**
 * Palette, light, camera, technique and materials. What `session.measured` holds is
 * "medido"; everything from `visualAnalysis` is "estimado" with the agent's confidence. Every
 * agent field is optional: a block without its numbers falls back to the text the agent wrote.
 */
export const TechnicalSheet = memo(function TechnicalSheet({ session }: TechnicalSheetProps) {
  const { t } = useT();
  const { measured, visualAnalysis: va } = session;
  if (!measured && !va) return null;

  const lighting = va?.lighting;
  const camera = va?.camera;
  const composition = va?.composition;
  const hasLightAngles =
    lighting?.direction_deg !== undefined || lighting?.elevation_deg !== undefined;
  const surfaces = va?.surfaces ?? [];

  return (
    <section
      className="mb-6 space-y-5 rounded-xl border border-app-line bg-app-surface p-4"
      data-testid="technical-sheet"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h4 className="text-xs font-black uppercase tracking-[0.15em] text-app-muted">
          {t('promptWizard.sheet.title')}
        </h4>
        {/* One step from the analysis to a Cozy style. */}
        <SaveAsStyleButton session={session} />
      </header>

      <PaletteChart measured={measured} agentPalette={va?.palette} confidence={undefined} />

      {(measured?.histogram?.length || lighting) && (
        <section className="space-y-3" data-testid="light-block">
          <header className="flex items-center justify-between gap-2">
            <h5 className="text-xs font-bold text-app-text">{t('promptWizard.sheet.light')}</h5>
          </header>
          {measured?.histogram?.length ? <LightHistogram histogram={measured.histogram} /> : null}
          {lighting && hasLightAngles ? (
            <LightDiagram
              directionDeg={lighting.direction_deg}
              elevationDeg={lighting.elevation_deg}
              temperatureK={lighting.temperature_k}
              confidence={lighting.confidence}
            />
          ) : lighting ? (
            <div className="space-y-1" data-testid="light-text">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] text-app-muted">
                  {t('promptWizard.sheet.light.textFallback')}
                </p>
                <MeasuredBadge kind="estimated" confidence={lighting.confidence} />
              </div>
              <p className="text-xs text-app-text">
                {[lighting.direction, lighting.source_type, lighting.contrast]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          ) : null}
        </section>
      )}

      {camera && (
        <>
          {hasCameraNumbers(camera) ? (
            <CameraCard camera={camera} />
          ) : (
            <section className="space-y-1" data-testid="camera-text">
              <header className="flex items-center justify-between gap-2">
                <h5 className="text-xs font-bold text-app-text">
                  {t('promptWizard.sheet.camera')}
                </h5>
                <MeasuredBadge kind="estimated" confidence={camera.confidence} />
              </header>
              <p className="text-xs text-app-text">
                {[camera.lens_mm, camera.aperture_f, camera.depth_of_field]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </section>
          )}
        </>
      )}

      {composition?.rule && (
        <p className="flex items-center justify-between gap-2 text-xs text-app-text">
          <span>
            <span className="text-app-muted">{t('promptWizard.sheet.composition')}: </span>
            {t(`promptWizard.sheet.rule.${composition.rule}`)}
          </span>
          <MeasuredBadge kind="estimated" confidence={composition.confidence} />
        </p>
      )}

      {va && (va.aesthetic?.primary_style || va.aesthetic?.fusion_technique || surfaces.length) && (
        <section className="space-y-2" data-testid="technique-block">
          <header className="flex items-center justify-between gap-2">
            <h5 className="text-xs font-bold text-app-text">{t('promptWizard.sheet.technique')}</h5>
            <MeasuredBadge kind="estimated" />
          </header>
          {va.aesthetic?.primary_style && (
            <p className="text-xs text-app-text">
              <span className="text-app-muted">{t('promptWizard.sheet.technique.style')}: </span>
              {va.aesthetic.primary_style}
            </p>
          )}
          {va.aesthetic?.fusion_technique && (
            <p className="text-xs text-app-text">
              <span className="text-app-muted">{t('promptWizard.sheet.technique.method')}: </span>
              {va.aesthetic.fusion_technique}
            </p>
          )}
          {surfaces.length > 0 && (
            <ul className="space-y-1">
              {surfaces.map((surface) => (
                <li
                  key={`${surface.material}:${surface.finish}:${surface.roughness}:${surface.metalness}`}
                  className="rounded-md border border-dashed border-app-line bg-app-inset px-2 py-1 text-xs text-app-text"
                >
                  {t('promptWizard.sheet.technique.surface', {
                    material: surface.material,
                    finish: surface.finish,
                  })}
                  <span className="block text-[10px] text-app-muted">
                    {t('promptWizard.sheet.technique.roughness', {
                      value: surface.roughness.toFixed(2),
                    })}
                    {' · '}
                    {t('promptWizard.sheet.technique.metalness', {
                      value: surface.metalness.toFixed(2),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  );
}, sameSheet);
