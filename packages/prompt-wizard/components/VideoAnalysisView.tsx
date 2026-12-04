import React from 'react';
import { VisualAnalysis } from '../types';
import {
  IconFilm,
  IconList,
  IconGrid,
  IconActivity,
  IconCode,
  IconLayers,
  IconUser,
} from './Icons';
import { PromptArchiveCard } from './PromptArchiveCard';
import { ViewHeader } from './ViewHeader';
import { useAppStore } from '../contexts/AppContext';

interface VideoAnalysisViewProps {
  resultsLayout: 'grid' | 'list';
  setResultsLayout: (layout: 'grid' | 'list') => void;
}

export const VideoAnalysisView: React.FC<VideoAnalysisViewProps> = ({
  resultsLayout,
  setResultsLayout,
}) => {
  const { currentSession } = useAppStore();

  if (!currentSession) return null;

  const results = currentSession.results;
  const uploadedMedia = currentSession.media || null;
  const videoSource = uploadedMedia?.data
    ? `data:${uploadedMedia.mimeType};base64,${uploadedMedia.data}`
    : uploadedMedia?.storageUrl || uploadedMedia?.previewUrl;
  const analysis = currentSession.visualAnalysis as VisualAnalysis;

  if (!uploadedMedia) {
    return (
      <div className="flex h-full flex-1 items-center justify-center bg-app-surface p-8">
        <div className="max-w-lg space-y-3 text-center">
          <IconFilm className="mx-auto h-6 w-6 text-indigo-300" />
          <h2 className="text-xl font-semibold text-app-text">Archivo de video</h2>
          <p className="text-sm leading-relaxed text-app-muted">
            Esta versión no analiza ni genera video. Las sesiones que ya tienen un clip siguen en el
            proyecto.
          </p>
        </div>
      </div>
    );
  }

  if (!currentSession.isAnalyzed) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-6 bg-app-inset p-8">
        <video src={videoSource} controls className="max-h-[60vh] max-w-full rounded-2xl" />
        <p className="max-w-lg text-center text-sm leading-relaxed text-app-muted">
          El clip sigue guardado. El análisis y la generación de video no están disponibles en esta
          versión.
        </p>
      </div>
    );
  }

  const segments = analysis?.temporal?.segments || [];
  const temporal = analysis?.temporal;

  return (
    <div className="flex-1 flex flex-col animate-fade-in pb-40 w-full">
      <ViewHeader
        icon={<IconFilm />}
        title={currentSession.name}
        subtitle={
          <>
            {' '}
            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse shadow-[0_0_8px_#6366f1]"></span>{' '}
            Director de Escena{' '}
          </>
        }
        colorClass="indigo"
        actions={
          <>
            <button
              onClick={() => setResultsLayout(resultsLayout === 'grid' ? 'list' : 'grid')}
              className="p-3 rounded-xl bg-app-surface border border-app-line text-app-muted hover:text-app-text transition-all shadow-md"
            >
              {resultsLayout === 'grid' ? (
                <IconList className="w-5 h-5" />
              ) : (
                <IconGrid className="w-5 h-5" />
              )}
            </button>
          </>
        }
      />

      <div className="px-4 md:px-8 w-full h-full space-y-12">
        {/* VIDEO PLAYER & METRICS */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 xl:col-span-8 bg-app-surface rounded-[2rem] border border-app-line overflow-hidden shadow-2xl h-[500px]">
            <video src={videoSource} controls className="w-full h-full object-contain" />
          </div>
          <div className="lg:col-span-4 xl:col-span-4 bg-app-surface rounded-[2rem] border border-app-line p-8 flex flex-col shadow-2xl relative overflow-hidden group">
            <IconFilm className="absolute -bottom-10 -right-10 w-48 h-48 opacity-[0.03] text-indigo-400 rotate-12" />
            <div className="relative z-10 space-y-8">
              <div>
                <h3 className="text-sm font-black text-app-text uppercase tracking-widest mb-1 flex items-center gap-2">
                  {' '}
                  <IconActivity className="w-4 h-4 text-indigo-400" /> Métricas Escena{' '}
                </h3>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 bg-app-inset rounded-2xl border border-app-line">
                  <span className="text-[8px] font-black text-app-muted uppercase block mb-1">
                    Cámara
                  </span>
                  <span className="text-xs font-bold text-indigo-300 block truncate">
                    {temporal?.camera_movement || 'Estático'}
                  </span>
                </div>
                <div className="p-4 bg-app-inset rounded-2xl border border-app-line">
                  <span className="text-[8px] font-black text-app-muted uppercase block mb-1">
                    Ritmo
                  </span>
                  <span className="text-xs font-bold text-indigo-300 block truncate">
                    {temporal?.pacing || 'Normal'}
                  </span>
                </div>
                <div className="p-4 bg-app-inset rounded-2xl border border-app-line col-span-2">
                  <span className="text-[8px] font-black text-app-muted uppercase block mb-1">
                    Intensidad de Movimiento
                  </span>
                  <span className="text-xs font-bold text-app-text block truncate">
                    {temporal?.motion_intensity || 'Moderada'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* CASCADE 1: ESTILO Y ATMÓSFERA */}
        {analysis?.extractedStyle && (
          <div className="space-y-8 animate-fade-in">
            <div className="flex items-center gap-3 pb-4 border-b border-app-line">
              <div className="p-2 bg-purple-500/10 rounded-lg text-purple-400 border border-purple-500/20">
                <IconCode className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-app-text uppercase italic tracking-tight">
                  Director's Signature
                </h3>
                <p className="text-xs text-app-muted font-mono uppercase tracking-widest">
                  ADN Visual y Cinematográfico
                </p>
              </div>
            </div>
            <div
              className={`grid gap-6 ${resultsLayout === 'grid' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}
            >
              <PromptArchiveCard
                title="Firma Estilística (Look & Feel)"
                content={`[VIDEO_STYLE_TRANSFER] ${analysis.extractedStyle.magic_prompt_suffix}`}
                badge="CORE STYLE"
              />
            </div>
          </div>
        )}

        {/* CASCADE 2: LÍNEA DE TIEMPO (SEGMENTOS) */}
        <div className="space-y-8 animate-fade-in">
          <div className="flex items-center gap-3 pb-4 border-b border-app-line">
            <div className="p-2 bg-indigo-500/10 rounded-lg text-indigo-400 border border-indigo-500/20">
              <IconLayers className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-black text-app-text uppercase italic tracking-tight">
                Línea de Tiempo
              </h3>
              <p className="text-xs text-app-muted font-mono uppercase tracking-widest">
                Segmentación de Planos y Acción
              </p>
            </div>
          </div>
          <div
            className={`grid gap-6 ${resultsLayout === 'grid' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}
          >
            {segments.map((seg, i) => (
              <PromptArchiveCard
                key={`seg-${i}`}
                badge={`SHOT ${i + 1}`}
                title={`${seg.timestamp_range}: ${seg.action}`}
                content={seg.recreation_prompt || seg.technical_note}
              />
            ))}
          </div>
        </div>

        {/* CASCADE 3: PERSONAJES Y OBJETOS (CAST & PROPS) */}
        {analysis?.extractedCharacters && analysis.extractedCharacters.length > 0 && (
          <div className="space-y-8 animate-fade-in">
            <div className="flex items-center gap-3 pb-4 border-b border-app-line">
              <div className="p-2 bg-app-success/10 rounded-lg text-app-success border border-app-success/20">
                <IconUser className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-app-text uppercase italic tracking-tight">
                  Cast & Props
                </h3>
                <p className="text-xs text-app-muted font-mono uppercase tracking-widest">
                  Elementos en movimiento
                </p>
              </div>
            </div>
            <div
              className={`grid gap-6 ${resultsLayout === 'grid' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}
            >
              {analysis.extractedCharacters.map((char, i) => (
                <PromptArchiveCard
                  key={`char-${i}`}
                  badge="CAST"
                  title={char.name_label}
                  content={char.recreation_prompt}
                />
              ))}
            </div>
          </div>
        )}

        {/* STANDARD GENERATED RESULTS */}
        {results.length > 0 && (
          <div className="space-y-8 animate-fade-in border-t border-app-line pt-8">
            <h3 className="text-sm font-black text-app-text uppercase tracking-widest">
              Resultados Generados
            </h3>
            <div
              className={`grid gap-8 ${resultsLayout === 'grid' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}
            >
              {results.map((p) => (
                <PromptArchiveCard
                  key={p.id}
                  title={p.title}
                  content={p.content}
                  generatedVideo={p.generatedVideo}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
