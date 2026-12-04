import React from 'react';
import { OutputTrace } from '../prompting/dsl/types';
import { IconNetwork, IconCpu, IconCheck, IconLayers } from './Icons';

interface ExplainTracePanelProps {
  trace: OutputTrace | undefined;
  onClose: () => void;
}

export const ExplainTracePanel: React.FC<ExplainTracePanelProps> = ({ trace, onClose }) => {
  if (!trace) return null;

  return (
    <div className="bg-app-surface border border-app-line rounded-xl p-4 mt-4 animate-fade-in shadow-inner overflow-hidden relative">
      <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
        <IconNetwork className="w-24 h-24 text-app-accent" />
      </div>

      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-brand-500 animate-pulse shadow-[0_0_8px_rgba(var(--brand-500),0.8)]"></div>
          <h4 className="text-xs font-black text-app-text uppercase tracking-widest">
            Historial de procesamiento
          </h4>
        </div>
        <span className="text-xs font-mono text-app-muted">
          ID de plantilla: {trace.templateId}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-4">
          <div>
            <label className="text-[8px] font-bold text-app-muted uppercase tracking-tighter block mb-1">
              Pasos ejecutados
            </label>
            <div className="flex flex-wrap gap-1">
              {trace.appliedMethods?.map((m, i) => (
                <span
                  key={i}
                  className="px-1.5 py-0.5 rounded bg-app-surface border border-app-line text-[8px] text-app-muted flex items-center gap-1"
                >
                  <IconCheck className="w-2 h-2 text-app-accent" /> {m.replace(/-/g, ' ')}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <label className="text-[8px] font-bold text-app-accent uppercase tracking-tighter block mb-1">
              Reglas aplicadas
            </label>
            <div className="flex flex-wrap gap-1">
              {(trace as any).locks?.map((lock: string, i: number) => (
                <span
                  key={i}
                  className="px-1.5 py-0.5 rounded bg-brand-900/20 border border-brand-500/30 text-[8px] text-app-accent flex items-center gap-1 uppercase font-black"
                >
                  <IconLayers className="w-2 h-2" /> {lock}
                </span>
              ))}
              {trace.slotsFilled?.map((s, i) => (
                <span
                  key={i}
                  className="px-1.5 py-0.5 rounded bg-app-surface border border-app-line text-[8px] text-app-muted font-mono"
                >
                  ${s.toUpperCase()}
                  <span className="text-[6px] ml-1 text-app-muted">MOD</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-app-line flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <IconCpu className="w-3 h-3 text-app-muted" />
            <span className="text-xs text-app-muted font-mono">
              Tokens procesados: ~{trace.tokenEstimate}
            </span>
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-xs font-bold text-app-muted hover:text-app-text uppercase"
        >
          Cerrar registro
        </button>
      </div>
    </div>
  );
};
