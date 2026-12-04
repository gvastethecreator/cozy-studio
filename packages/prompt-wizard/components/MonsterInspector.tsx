import React, { useState, useEffect } from 'react';
import { monsterObservability } from '../lib/monster/observability';
import { MonsterLogEntry } from '../lib/monster/types';
import {
  IconTerminal,
  IconX,
  IconAlert,
  IconCopy,
  IconTrash,
  IconNetwork,
  IconLayers,
  IconActivity,
  IconDatabase,
} from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';
import { useDialogFocus } from '../../../hooks/useDialogFocus';

export const MonsterInspector: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [logs, setLogs] = useState<MonsterLogEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const dialogRef = useDialogFocus(true, onClose, undefined, '[data-autofocus]');
  const [activeTab, setActiveTab] = useState<'request' | 'response' | 'headers'>('request');

  useEffect(() => {
    return monsterObservability.subscribe(setLogs);
  }, []);

  const selectedLog = logs.find((l) => l.id === selectedId);

  const getStatusColor = (status: number) => {
    if (status >= 200 && status < 300)
      return 'text-app-success bg-app-success/10 border-app-success/20';
    if (status >= 400 && status < 500)
      return 'text-app-warning bg-app-warning/10 border-app-warning/20';
    if (status >= 500) return 'text-app-danger bg-app-danger/10 border-app-danger/20';
    return 'text-app-muted bg-app-surface border-app-line';
  };

  // FIX: Explicitly typed HeaderRow as React.FC to allow 'key' prop in JSX mapping and resolve TS error
  const HeaderRow: React.FC<{ k: string; v: any; color?: string }> = ({
    k,
    v,
    color = 'text-app-muted',
  }) => (
    <div className="flex gap-4 mb-2 pb-2 border-b border-app-line last:border-0 last:mb-0 group/row">
      <span className="text-app-muted w-32 shrink-0 truncate font-mono text-xs uppercase tracking-tighter">
        {k}
      </span>
      <span className={`break-all font-mono select-all ${color}`}>{String(v)}</span>
    </div>
  );

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby="wizard-monitor-title"
      className="studio-modal flex flex-col"
    >
      <header className="studio-dialog-header bg-app-surface">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-brand-500/10 flex items-center justify-center border border-brand-500/20">
            <IconNetwork className="w-6 h-6 text-app-accent" />
          </div>
          <div>
            <h2 id="wizard-monitor-title" className="studio-dialog-title">
              Monitor de nube
            </h2>
            <p className="text-xs text-app-muted">Actividad de red</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => monsterObservability.clear()}
            className="px-4 py-2 text-app-muted hover:text-app-danger hover:bg-app-danger/10 rounded-lg transition-all flex items-center gap-2 border border-transparent hover:border-app-danger/20"
          >
            <IconTrash className="w-4 h-4" />{' '}
            <span className="text-xs font-black uppercase">Limpiar</span>
          </button>
          <div className="w-px h-6 bg-app-line mx-2"></div>
          <button
            type="button"
            data-autofocus
            onClick={onClose}
            aria-label="Cerrar monitor de nube"
            className="studio-ghost-control"
          >
            <IconX className="w-6 h-6" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-app-base md:flex-row">
        {/* Lista de Logs */}
        <div className="flex max-h-[35dvh] min-h-0 shrink-0 flex-col border-b border-app-line bg-app-inset md:max-h-none md:w-80 md:border-r">
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            {logs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center opacity-20 py-20 text-center">
                <IconTerminal className="w-12 h-12 mb-4" />
                <p className="text-xs font-black uppercase tracking-widest">Sin actividad</p>
              </div>
            ) : (
              logs.map((log) => (
                <button
                  key={log.id}
                  onClick={() => setSelectedId(log.id)}
                  className={`w-full text-left p-4 border-b border-app-line transition-all flex items-start gap-4 relative group ${selectedId === log.id ? 'bg-app-surface shadow-inner' : 'hover:bg-app-surface/40'}`}
                >
                  {selectedId === log.id && (
                    <div className="absolute left-0 top-0 bottom-0 w-1 bg-brand-500 shadow-[0_0_10px_#14b8a6]"></div>
                  )}
                  <div
                    className={`w-12 h-6 rounded flex items-center justify-center text-xs font-black shrink-0 border ${getStatusColor(log.status)}`}
                  >
                    {log.status || 'ERR'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-xs font-black text-app-text tracking-tighter uppercase">
                        {log.method}
                      </span>
                      <span className="text-[8px] font-mono text-app-muted">{log.duration}ms</span>
                    </div>
                    <p className="text-xs font-mono text-app-muted truncate mb-1">{log.endpoint}</p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Detalle del Log */}
        <div className="flex-1 flex flex-col bg-app-base relative">
          {selectedLog ? (
            <div className="flex-1 flex flex-col h-full animate-fade-in">
              <div className="p-6 bg-app-surface border-b border-app-line">
                <div className="flex justify-between items-start mb-6">
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex items-center gap-3">
                      <span className="px-2 py-0.5 rounded bg-app-surface text-xs font-black text-app-muted uppercase border border-app-line">
                        {selectedLog.method}
                      </span>
                      <div
                        className={`px-2 py-0.5 rounded text-xs font-black uppercase border font-mono ${getStatusColor(selectedLog.status)}`}
                      >
                        {selectedLog.status}
                      </div>
                    </div>
                    <h3 className="text-sm font-black text-app-text font-mono tracking-tight select-all truncate bg-app-inset p-2 rounded border border-app-line">
                      {selectedLog.url}
                    </h3>
                  </div>
                  <div className="flex gap-2 ml-6">
                    <button
                      onClick={() => {
                        const curl = monsterObservability.generateCurl(selectedLog);
                        void navigator.clipboard.writeText(curl);
                        window.dispatchEvent(
                          new CustomEvent('vpa-toast', {
                            detail: {
                              message: 'cURL copiado (API Key redactada)',
                              type: 'success',
                            },
                          }),
                        );
                      }}
                      className="flex items-center gap-2 px-4 py-2 bg-app-inset border border-app-line rounded-xl text-xs font-black uppercase text-app-muted hover:text-app-accent hover:border-brand-500/30 transition-all shadow-md"
                    >
                      <IconCopy className="w-3.5 h-3.5" /> Copiar cURL
                    </button>
                  </div>
                </div>
                <div className="flex gap-8 text-xs font-mono">
                  <div className="flex flex-col">
                    <span className="text-app-muted uppercase font-black text-[8px] mb-0.5">
                      RequestId
                    </span>
                    <span className="text-app-muted">{selectedLog.id}</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-app-muted uppercase font-black text-[8px] mb-0.5">
                      Duración
                    </span>
                    <span className="text-app-accent font-bold">{selectedLog.duration}ms</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-app-muted uppercase font-black text-[8px] mb-0.5">
                      Origen
                    </span>
                    <span className="text-app-muted">{selectedLog.context || 'Interno'}</span>
                  </div>
                </div>
              </div>

              <div className="flex border-b border-app-line bg-app-surface">
                <button
                  onClick={() => setActiveTab('request')}
                  className={`flex-1 py-4 text-xs font-black uppercase tracking-[0.2em] transition-all relative ${activeTab === 'request' ? 'text-app-text bg-app-text/5' : 'text-app-muted hover:text-app-text'}`}
                >
                  Solicitud{' '}
                  {activeTab === 'request' && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-brand-500"></div>
                  )}
                </button>
                <button
                  onClick={() => setActiveTab('response')}
                  className={`flex-1 py-4 text-xs font-black uppercase tracking-[0.2em] transition-all relative ${activeTab === 'response' ? 'text-app-text bg-app-text/5' : 'text-app-muted hover:text-app-text'}`}
                >
                  Respuesta{' '}
                  {activeTab === 'response' && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-500"></div>
                  )}
                </button>
                <button
                  onClick={() => setActiveTab('headers')}
                  className={`flex-1 py-4 text-xs font-black uppercase tracking-[0.2em] transition-all relative ${activeTab === 'headers' ? 'text-app-text bg-app-text/5' : 'text-app-muted hover:text-app-text'}`}
                >
                  Headers{' '}
                  {activeTab === 'headers' && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-purple-500"></div>
                  )}
                </button>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar p-8 space-y-8 bg-app-inset">
                {activeTab === 'request' && (
                  <div className="space-y-8 animate-fade-in">
                    <section>
                      <h4 className="text-xs font-black text-app-muted uppercase tracking-widest mb-4 flex items-center gap-2">
                        <IconActivity className="w-3.5 h-3.5" /> Payload Enviado
                      </h4>
                      <div className="bg-app-inset rounded-2xl border border-app-line overflow-hidden shadow-inner relative">
                        <MarkdownRenderer
                          content={
                            selectedLog.requestPayload
                              ? `\`\`\`json\n${JSON.stringify(selectedLog.requestPayload, null, 2)}\n\`\`\``
                              : '> Sin cuerpo de datos.'
                          }
                        />
                      </div>
                    </section>
                  </div>
                )}

                {activeTab === 'response' && (
                  <div className="space-y-8 animate-fade-in">
                    {selectedLog.error && (
                      <div className="p-5 bg-app-danger/10 border-2 border-app-danger/20 rounded-2xl flex gap-4 items-start shadow-xl">
                        <IconAlert className="w-6 h-6 text-app-danger shrink-0" />
                        <div>
                          <h4 className="text-xs font-black text-app-danger uppercase tracking-widest mb-1">
                            Error de Servidor
                          </h4>
                          <p className="text-xs font-mono text-app-danger/80 leading-relaxed">
                            {selectedLog.error}
                          </p>
                        </div>
                      </div>
                    )}
                    <section>
                      <h4 className="text-xs font-black text-app-muted uppercase tracking-widest mb-4 flex items-center gap-2">
                        <IconLayers className="w-3.5 h-3.5" /> Cuerpo de Respuesta
                      </h4>
                      <div className="bg-app-inset rounded-2xl border border-app-line overflow-hidden shadow-inner">
                        <MarkdownRenderer
                          content={
                            selectedLog.responsePayload
                              ? `\`\`\`json\n${JSON.stringify(selectedLog.responsePayload, null, 2)}\n\`\`\``
                              : '> Respuesta vacía.'
                          }
                        />
                      </div>
                    </section>
                  </div>
                )}

                {activeTab === 'headers' && (
                  <div className="grid grid-cols-1 gap-8 animate-fade-in">
                    <section>
                      <h4 className="text-xs font-black text-app-muted uppercase tracking-widest mb-4">
                        Request Headers (Redacted)
                      </h4>
                      <div className="bg-app-inset rounded-2xl border border-app-line p-5 text-xs font-mono shadow-inner">
                        {selectedLog.requestHeaders ? (
                          Object.entries(selectedLog.requestHeaders).map(([k, v]) => (
                            <HeaderRow key={k} k={k} v={v} />
                          ))
                        ) : (
                          <p className="text-app-muted">No registrados.</p>
                        )}
                      </div>
                    </section>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center opacity-20 text-center p-20">
              <IconDatabase className="w-24 h-24 mb-6 text-app-muted" />
              <h3 className="text-lg font-black uppercase tracking-[0.4em] text-app-muted">
                Seleccione un Evento
              </h3>
              <p className="text-xs font-mono text-app-muted mt-2">Seguimiento de red habilitado</p>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
};
