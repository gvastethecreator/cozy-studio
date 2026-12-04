import React, { useState } from 'react';
import { MarkdownRenderer } from './MarkdownRenderer';
import {
  IconPalette,
  IconCamera,
  IconActivity,
  IconSun,
  IconTarget,
  IconCopy,
  IconNetwork,
  IconBox,
  IconCode,
  IconCheck,
  IconFileCode,
  IconBrain,
  IconChevronDown,
} from './Icons';
import { VisualAnalysis, SceneComposition } from '../types';
import { SmartImage } from './ui/SmartImage';
import { useAppStore } from '../contexts/AppContext';

const SectionHeader: React.FC<{ title: string; icon: React.ReactNode; color?: string }> = ({
  title,
  icon,
  color = 'text-app-muted',
}) => (
  <div className="flex items-center gap-3 mb-5 pt-8 border-t border-app-line first:border-0 first:pt-0">
    <div className={`${color} opacity-70`}>{icon}</div>
    <h4 className="text-xs font-black text-app-muted uppercase tracking-[0.2em]">{title}</h4>
  </div>
);

const DataEntry: React.FC<{
  label: string;
  value: string | number | null | undefined;
  sub?: string;
}> = ({ label, value, sub }) => (
  <div className="flex justify-between items-baseline py-1">
    <span className="text-xs font-bold text-app-muted uppercase tracking-wider">{label}</span>
    <div className="text-right min-w-0">
      <span className="text-xs font-medium text-app-text truncate block">{value || '---'}</span>
      {sub && <span className="text-[7px] text-app-muted block uppercase">{sub}</span>}
    </div>
  </div>
);

export const AnalysisReport: React.FC<{
  content: string;
  visualAnalysis?: VisualAnalysis;
  mediaPreview?: string;
  sceneComposition?: SceneComposition;
}> = ({ content, visualAnalysis, mediaPreview, sceneComposition }) => {
  const { currentSession } = useAppStore();
  const [copySuccess, setCopySuccess] = useState(false);
  const [showThinking, setShowThinking] = useState(false);
  const {
    palette,
    extendedPalette,
    lighting,
    camera,
    surfaces,
    extractedStyle,
    sceneGraph,
    antiSlop,
  } = visualAnalysis || {};

  const handleCopyJSON = () => {
    if (!visualAnalysis) return;

    // Generamos el payload técnico EXCLUYENDO campos narrativos grandes si los hubiera dentro del objeto
    const techPayload = {
      ...visualAnalysis,
      sceneComposition: sceneComposition || undefined,
    };

    const jsonString = JSON.stringify(techPayload, null, 2);
    void navigator.clipboard.writeText(jsonString);
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  return (
    <div className="w-full space-y-2">
      {/* --- IMAGEN DE REFERENCIA --- */}
      {mediaPreview && (
        <div className="w-full mb-8">
          <div className="relative aspect-video rounded-2xl overflow-hidden bg-app-inset shadow-2xl border border-app-line">
            <SmartImage
              src={mediaPreview}
              className="w-full h-full object-cover opacity-80"
              alt="Referencia"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <div className="absolute bottom-3 left-4 flex items-center gap-2">
              <IconTarget className="w-3.5 h-3.5 text-app-accent shadow-sm" />
              <span className="text-xs font-black text-app-text uppercase tracking-widest">
                Referencia Activa
              </span>
            </div>
          </div>
        </div>
      )}

      {/* --- TRAZA COGNITIVA (THINKING PROCESS) --- */}
      {currentSession?.thinkingProcess && (
        <div className="mb-8">
          <SectionHeader
            title="Traza Cognitiva"
            icon={<IconBrain className="w-4 h-4" />}
            color="text-indigo-400"
          />
          <div className="pl-7">
            <div
              className={`rounded-xl border border-app-line bg-app-surface overflow-hidden transition-all duration-300 ${showThinking ? 'max-h-[800px]' : 'max-h-[120px]'}`}
            >
              <div
                className="p-3 text-xs font-mono text-indigo-200/70 leading-relaxed whitespace-pre-wrap select-text opacity-90 custom-scrollbar overflow-y-auto max-h-full"
                style={{ fontFamily: '"JetBrains Mono", monospace' }}
              >
                {currentSession.thinkingProcess}
              </div>
              {!showThinking && (
                <div className="absolute bottom-0 inset-x-0 h-12 bg-gradient-to-t from-app-surface to-transparent pointer-events-none" />
              )}
            </div>
            <button
              onClick={() => setShowThinking(!showThinking)}
              className="w-full mt-2 py-1.5 flex items-center justify-center gap-2 text-[8px] font-black uppercase tracking-widest text-app-muted hover:text-app-muted bg-app-surface hover:bg-app-surface rounded-lg transition-all"
            >
              {showThinking ? 'Contraer Razonamiento' : 'Ver Razonamiento Completo'}{' '}
              <IconChevronDown
                className={`w-3 h-3 transition-transform ${showThinking ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>
      )}

      {/* --- CALIDAD Y SLOP --- */}
      {antiSlop && (
        <details className="mb-6 rounded-xl border border-app-line p-3 text-xs text-app-muted">
          <summary className="cursor-pointer text-app-text">
            Revisión del lenguaje · {antiSlop.score}/100
          </summary>
          <p className="my-3">
            Valoración del agente sobre el lenguaje del prompt; no mide la exactitud visual del
            informe.
          </p>
          {antiSlop.flags && antiSlop.flags.length > 0 && (
            <div className="space-y-2">
              {antiSlop.flags.map((flag, i) => (
                <div key={i} className="text-xs font-medium leading-relaxed">
                  <span className="text-app-warning font-black uppercase mr-2">
                    [!] {flag.issue}:
                  </span>
                  <span className="text-app-muted italic">Antídoto: {flag.antidote}</span>
                </div>
              ))}
            </div>
          )}
        </details>
      )}

      {/* --- RESUMEN DE ESTILO --- */}
      <div className="mb-8">
        <SectionHeader
          title="Descripción Técnica"
          icon={<IconActivity className="w-4 h-4" />}
          color="text-app-accent"
        />
        <div className="pl-7">
          <MarkdownRenderer content={content} className="text-sm text-app-text leading-relaxed" />
        </div>
      </div>

      {/* --- CÁMARA --- */}
      <div className="mb-8">
        <SectionHeader
          title="Óptica y Sensor"
          icon={<IconCamera className="w-4 h-4" />}
          color="text-indigo-400"
        />
        <div className="pl-7 space-y-1">
          <DataEntry label="Lente" value={camera?.lens_mm} sub="Distancia Focal" />
          <DataEntry label="Apertura" value={camera?.aperture_f} sub="Diafragma" />
          <DataEntry label="Prof. Campo" value={camera?.depth_of_field} />
          <DataEntry label="Enfoque" value={camera?.focus_type} />
          <DataEntry label="Sensor" value={camera?.sensor_format} />
          <DataEntry label="Soporte" value={camera?.film_stock} sub="Emulación Química/Digital" />
          <DataEntry label="Velocidad" value={camera?.shutter_speed} sub="Obturador" />
          <DataEntry label="ISO" value={camera?.iso} sub="Sensibilidad" />
        </div>
      </div>

      {/* --- LUZ --- */}
      <div className="mb-8">
        <SectionHeader
          title="Fotometría"
          icon={<IconSun className="w-4 h-4" />}
          color="text-app-warning"
        />
        <div className="pl-7">
          <div className="flex items-end justify-between mb-4">
            <div>
              <span className="text-2xl font-black text-app-warning">
                {lighting && lighting.temperature_k > 0
                  ? `${lighting.temperature_k}K`
                  : 'No verificable'}
              </span>
              <span className="text-[8px] font-mono text-app-muted block uppercase mt-0.5">
                Temperatura de Color
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs font-bold text-app-muted uppercase">
                {lighting?.source_type || 'Ambiente'}
              </span>
              <span className="text-[8px] font-mono text-app-muted block uppercase mt-0.5">
                Fuente
              </span>
            </div>
          </div>
          <DataEntry label="Contraste" value={lighting?.contrast} />
          <DataEntry label="Ilum. Global" value={lighting?.global_illumination} />
          <DataEntry label="Caída (Falloff)" value={lighting?.falloff} />
        </div>
      </div>

      {/* --- OBJETOS Y GRAFO --- */}
      {sceneGraph && (
        <div className="mb-8">
          <SectionHeader
            title="Grafo de Escena"
            icon={<IconNetwork className="w-4 h-4" />}
            color="text-app-accent"
          />
          <div className="pl-7 space-y-4">
            <p className="text-xs text-app-muted leading-relaxed italic">"{sceneGraph.summary}"</p>
            <div className="flex flex-wrap gap-1.5">
              {sceneGraph.nodes.slice(0, 12).map((node, i) => (
                <div key={i} className="group relative">
                  <span className="px-2 py-1 bg-app-text/5 text-xs font-bold text-app-muted uppercase rounded-md border border-app-line cursor-help hover:border-brand-500/30 transition-all">
                    {node.label}
                  </span>
                  <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-48 p-2 bg-app-inset border border-app-line rounded-lg text-[8px] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 shadow-2xl">
                    <span className="text-app-accent font-black uppercase block mb-1">
                      {node.role}
                    </span>
                    {node.description}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* --- TEXTURAS --- */}
      {surfaces && surfaces.length > 0 && (
        <div className="mb-8">
          <SectionHeader
            title="Materiales PBR"
            icon={<IconBox className="w-4 h-4" />}
            color="text-purple-400"
          />
          <div className="pl-7 grid grid-cols-2 gap-4">
            {surfaces.slice(0, 4).map((surf, i) => (
              <div key={i} className="space-y-2 p-2 bg-app-text/5 rounded-lg">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-black text-app-text uppercase">
                    {surf.material}
                  </span>
                  <span className="text-[8px] text-app-muted italic">{surf.finish}</span>
                </div>
                <div className="space-y-1">
                  <div className="h-0.5 w-full bg-app-surface rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-50"
                      style={{ width: `${(surf.roughness || 0.5) * 100}%` }}
                    ></div>
                  </div>
                  <div className="flex justify-between text-[6px] font-black text-app-muted uppercase">
                    <span>Rugosidad</span>
                    <span>{(surf.roughness || 0.5).toFixed(2)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* --- COLORES EXTENDIDOS --- */}
      <div className="mb-8">
        <SectionHeader
          title="Espectro Cromático"
          icon={<IconPalette className="w-4 h-4" />}
          color="text-pink-400"
        />
        <div className="pl-7 space-y-4">
          <div className="flex h-4 w-full rounded-full overflow-hidden shadow-inner">
            {(extendedPalette || palette)?.map((col, i) => (
              <div
                key={i}
                style={{
                  width: `${'weight' in col ? col.weight : col.coverage}%`,
                  backgroundColor: col.hex,
                }}
                className="h-full"
              />
            ))}
          </div>
          <div className="grid grid-cols-8 gap-1">
            {(extendedPalette || []).slice(0, 16).map((col, i) => (
              <div
                key={i}
                className="aspect-square rounded-sm cursor-pointer hover:scale-110 transition-transform shadow-md border border-app-line"
                style={{ backgroundColor: col.hex }}
                title={`${col.name} (${col.role})`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* --- ADN --- */}
      {extractedStyle && (
        <div className="mb-12">
          <SectionHeader
            title="ADN Visual Estructural"
            icon={<IconCode className="w-4 h-4" />}
            color="text-purple-300"
          />
          <div className="pl-7 space-y-4">
            <div className="bg-app-inset rounded-xl p-4 border border-app-line shadow-inner">
              <pre className="text-xs text-app-success/80 font-mono overflow-x-auto leading-relaxed">
                {JSON.stringify(extractedStyle.visual_dna, null, 2)}
              </pre>
            </div>
            <div className="p-4 bg-brand-500/5 rounded-xl border border-brand-500/10 flex flex-col gap-3">
              <div>
                <span className="text-[8px] font-black text-app-accent uppercase tracking-widest block mb-1">
                  Descriptor de Estilo (Sin fugas de modelo)
                </span>
                <p className="text-xs text-app-text italic leading-relaxed">
                  "{extractedStyle.magic_prompt_suffix}"
                </p>
              </div>
              <button
                onClick={() => {
                  void navigator.clipboard.writeText(extractedStyle.magic_prompt_suffix);
                }}
                className="self-end p-2 bg-brand-600/20 hover:bg-[var(--wb-accent-fill)] text-app-accent hover:text-[var(--wb-on-fill)] rounded-lg transition-all flex items-center gap-2 text-[8px] font-black uppercase tracking-widest"
              >
                <IconCopy className="w-3 h-3" /> Copiar ADN
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- EXPORTACIÓN JSON TÉCNICA (NUEVO) --- */}
      {visualAnalysis && (
        <div className="mb-12 pt-8 border-t border-app-line">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <IconFileCode className="w-4 h-4 text-app-muted" />
              <h4 className="text-xs font-black text-app-muted uppercase tracking-[0.2em]">
                Technical Object Map
              </h4>
            </div>
            <button
              onClick={handleCopyJSON}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${copySuccess ? 'bg-emerald-500 text-black' : 'bg-app-surface text-app-muted hover:text-app-text border border-app-line'}`}
            >
              {copySuccess ? (
                <>
                  <IconCheck className="w-3 h-3" /> Copiado
                </>
              ) : (
                <>
                  <IconCopy className="w-3 h-3" /> Copiar JSON
                </>
              )}
            </button>
          </div>
          <div className="pl-7">
            <div className="relative group">
              <div className="bg-app-surface rounded-xl p-4 border border-app-line shadow-inner max-h-48 overflow-y-auto custom-scrollbar">
                <pre className="text-xs text-app-muted font-mono leading-tight whitespace-pre-wrap opacity-60 group-hover:opacity-100 transition-opacity">
                  {JSON.stringify({ ...visualAnalysis, sceneComposition }, null, 2)}
                </pre>
              </div>
              <div className="absolute inset-0 bg-gradient-to-t from-app-surface via-transparent to-transparent pointer-events-none"></div>
            </div>
            <p className="text-[8px] text-app-muted font-mono mt-3 uppercase tracking-tighter italic">
              * Payload técnico para integración con motores de renderizado y orquestadores
              externos.
            </p>
          </div>
        </div>
      )}

      <div className="h-20" />
    </div>
  );
};
