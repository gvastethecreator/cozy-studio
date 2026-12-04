import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../services/apiClient';
import {
  IconAlert,
  IconCheck,
  IconLoader,
  IconDownload,
  IconTrash,
  IconDatabase,
  IconHistory,
  IconTerminal,
  IconShield,
  IconEye,
  IconX,
  IconActivity,
} from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';
import { motion, AnimatePresence } from 'motion/react';

export const MonsterMaintenancePanel: React.FC = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Export State (Sample Verification)
  const [exportCol, setExportCol] = useState('workspaces');
  const [exportLimit, setExportLimit] = useState(10);
  const [exportResult, setExportResult] = useState<any>(null);

  // Cleanup State (Simulator)
  const [isDryRun, setIsDryRun] = useState(true);
  const [cleanupResult, setCleanupResult] = useState<any>(null);
  const [safetyLocked, setSafetyLocked] = useState(true);

  // Audit State
  const [recentEvents, setRecentEvents] = useState<any[]>([]);

  // Stats State
  const [stats, setStats] = useState<any>(null);

  const clearStatus = () => {
    setError(null);
    setSuccess(null);
  };

  const fetchMaintenanceData = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await apiClient.getStats();
      setStats(data?.stats || data);

      // Cargar últimos eventos de auditoría (Step 9)
      const eventsRes = await apiClient.getData({
        collection: 'events',
        limit: 10,
        orderBy: 'timestamp',
        orderDir: 'desc',
      });
      setRecentEvents(Array.isArray(eventsRes.data) ? eventsRes.data : []);
    } catch {
      setError('Servicio de telemetría no disponible actualmente.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchMaintenanceData();
  }, [fetchMaintenanceData]);

  const executeExport = async () => {
    setIsLoading(true);
    clearStatus();
    setExportResult(null);
    try {
      const safeLimit = Math.min(exportLimit, 50);
      const res = await apiClient.exportCollection(exportCol, safeLimit);

      if (res.ok) {
        setExportResult(res.data);
        const count = res.data?.count ?? (Array.isArray(res.data?.data) ? res.data.data.length : 0);
        setSuccess(`Muestreo completado: ${count} registros recuperados.`);
      } else {
        throw new Error(res.error?.message || 'Error en exportación');
      }
    } catch (err: any) {
      setError(err.message || 'Fallo en la exportación de seguridad');
    } finally {
      setIsLoading(false);
    }
  };

  const executeCleanup = async () => {
    if (!isDryRun && safetyLocked) return;

    setIsLoading(true);
    clearStatus();
    setCleanupResult(null);
    try {
      const res = await apiClient.runCleanup(isDryRun);
      if (res.ok) {
        setCleanupResult(res.data);
        if (isDryRun) {
          const reclaimed = res.data?.potentialReclaimedBytes || 0;
          setSuccess(
            `Simulación finalizada. Espacio reclamable estimado: ${(reclaimed / 1024).toFixed(2)} KB.`,
          );
        } else {
          setSuccess('Purga permanente completada. Referencias huérfanas eliminadas.');
          void fetchMaintenanceData();
          setSafetyLocked(true);
          setIsDryRun(true);
        }
      } else {
        throw new Error(res.error?.message || 'Error en limpieza');
      }
    } catch (err: any) {
      setError(err.message || 'Error en la rutina de mantenimiento');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full animate-fade-in space-y-10 pb-20">
      {/* Cloud Footprint Summary */}
      <div className="bg-app-surface border border-app-line rounded-[2.5rem] p-10 flex flex-col lg:flex-row justify-between items-start lg:items-center relative overflow-hidden group shadow-2xl">
        <IconDatabase className="absolute -bottom-10 -right-10 w-64 h-64 opacity-[0.03] text-app-accent group-hover:scale-110 transition-transform duration-1000" />
        <div className="relative z-10 space-y-4">
          <h2 className="text-3xl font-black text-app-text uppercase italic tracking-tighter leading-none mb-2">
            Huella de Infraestructura
          </h2>
          <div className="flex gap-4 items-center">
            <div className="flex items-center gap-2 px-3 py-1 bg-brand-500/10 rounded-lg border border-brand-500/20 text-xs font-black text-app-accent uppercase tracking-widest">
              <IconShield className="w-3 h-3" /> Audit Link Active
            </div>
            <span className="text-xs text-app-muted font-mono uppercase tracking-[0.2em]">
              Step 9: Verificación & Mantenimiento
            </span>
          </div>
        </div>
        {stats && (
          <div className="flex gap-16 mt-8 lg:mt-0 relative z-10 border-t lg:border-t-0 lg:border-l border-app-line pt-8 lg:pt-0 lg:pl-16">
            <div className="text-left lg:text-right">
              <span className="text-xs font-black text-app-muted uppercase tracking-[0.3em] block mb-1">
                Documentos Totales
              </span>
              <span className="text-3xl font-black text-app-text font-mono">
                {stats.collections || 0}
              </span>
            </div>
            <div className="text-left lg:text-right">
              <span className="text-xs font-black text-app-muted uppercase tracking-[0.3em] block mb-1">
                Activos en Bóveda
              </span>
              <span className="text-3xl font-black text-app-text font-mono">
                {stats.storage?.totalFiles || 0}
              </span>
            </div>
          </div>
        )}
      </div>

      <AnimatePresence>
        {(error || success) && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, y: -20 }}
            className={`p-5 rounded-2xl border-2 flex items-center gap-4 shadow-2xl ${error ? 'bg-app-danger/10 border-app-danger/20 text-app-danger' : 'bg-app-success/10 border-app-success/20 text-app-success'}`}
          >
            {error ? <IconAlert className="w-6 h-6" /> : <IconCheck className="w-6 h-6" />}
            <div className="flex flex-col flex-1">
              <span className="text-xs font-black uppercase tracking-widest block">
                {error ? 'Diagnóstico Fallido' : 'Protocolo Finalizado'}
              </span>
              <p className="text-xs font-medium opacity-80">{error || success}</p>
            </div>
            <button
              onClick={clearStatus}
              className="p-2 hover:bg-app-text/5 rounded-full transition-colors"
            >
              <IconX className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Panel de Auditoría y Verificación */}
        <div className="lg:col-span-7 space-y-8">
          <section className="bg-app-surface p-8 rounded-[2rem] border border-app-line space-y-8 shadow-inner flex flex-col">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="p-3 bg-brand-500/10 rounded-2xl text-app-accent border border-brand-500/20">
                  <IconEye className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-black text-app-text uppercase tracking-widest italic">
                  Verificación Pre-Purga
                </h3>
              </div>
              <span className="text-xs font-mono text-app-muted uppercase tracking-tighter">
                API Endpoint: /api/proto/export
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-app-inset p-6 rounded-2xl border border-app-line">
              <div className="space-y-2">
                <label className="text-xs font-black text-app-muted uppercase tracking-widest ml-1">
                  Origen de Datos
                </label>
                <input
                  value={exportCol}
                  onChange={(e) => setExportCol(e.target.value)}
                  className="w-full bg-app-inset border border-app-line rounded-xl px-4 py-3 text-xs text-app-accent outline-none focus:border-brand-500 inset-panel font-mono"
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs font-black text-app-muted uppercase tracking-widest ml-1">
                  Límite de Muestra (Máx 50)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={exportLimit}
                  onChange={(e) => setExportLimit(Number(e.target.value))}
                  className="w-full bg-app-inset border border-app-line rounded-xl px-4 py-3 text-xs text-app-text outline-none focus:border-brand-500 inset-panel font-mono"
                />
              </div>
            </div>

            <button
              onClick={executeExport}
              disabled={isLoading}
              className="w-full py-4 bg-app-surface hover:bg-app-surface text-app-text text-xs font-black uppercase tracking-[0.2em] rounded-2xl transition-all shadow-xl flex items-center justify-center gap-3 border border-app-line active:scale-95"
            >
              {isLoading ? (
                <IconLoader className="w-4 h-4 animate-spin" />
              ) : (
                <IconDownload className="w-4 h-4" />
              )}{' '}
              Descargar Muestra Forense
            </button>

            {exportResult && (
              <div className="bg-app-inset border border-app-line rounded-2xl overflow-hidden animate-fade-in shadow-inner max-h-[300px] flex flex-col">
                <div className="px-6 py-3 border-b border-app-line bg-app-surface flex justify-between items-center sticky top-0 z-10">
                  <span className="text-xs font-black text-app-muted uppercase tracking-widest">
                    Resultado JSON del Servidor
                  </span>
                  <button
                    onClick={() => setExportResult(null)}
                    className="text-app-muted hover:text-app-text transition-colors"
                  >
                    <IconX className="w-3 h-3" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                  <MarkdownRenderer
                    content={`\`\`\`json\n${JSON.stringify(exportResult?.data || exportResult, null, 2)}\n\`\`\``}
                  />
                </div>
              </div>
            )}
          </section>

          <section className="bg-app-surface p-8 rounded-[2rem] border border-app-line space-y-6 shadow-inner">
            <div className="flex items-center gap-4 mb-4">
              <div className="p-3 bg-purple-500/10 rounded-2xl text-purple-400 border border-purple-500/20">
                <IconHistory className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-black text-app-text uppercase tracking-widest italic">
                Historial de Auditoría (Proto)
              </h3>
            </div>
            <div className="space-y-3 max-h-[300px] overflow-y-auto custom-scrollbar pr-2">
              {recentEvents.length === 0 ? (
                <div className="py-12 text-center opacity-10 uppercase font-black text-xs tracking-widest border-2 border-dashed border-app-line rounded-2xl">
                  Esperando telemetría de eventos...
                </div>
              ) : (
                recentEvents.map((ev, i) => (
                  <div
                    key={i}
                    className="bg-app-inset p-4 rounded-xl border border-app-line flex gap-4 items-start group hover:bg-app-inset transition-all"
                  >
                    <div
                      className={`w-2 h-2 rounded-full mt-2 shrink-0 ${ev.type === 'deletion_audit' ? 'bg-red-500' : 'bg-brand-500'} shadow-[0_0_10px_currentColor]`}
                    ></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-xs font-black text-app-text uppercase tracking-widest truncate">
                          {ev.type}
                        </span>
                        <span className="text-xs font-mono text-app-muted uppercase">
                          {new Date(ev.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-xs text-app-muted font-mono line-clamp-1 leading-relaxed">
                        {ev.data?.action || 'System Trigger'} • {ev.data?.docId || 'Global'}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* Panel de Limpieza y Purga */}
        <div className="lg:col-span-5 space-y-8">
          <section className="bg-app-surface p-8 rounded-[2rem] border border-app-line space-y-8 shadow-2xl relative overflow-hidden">
            {!isDryRun && (
              <div className="absolute inset-x-0 top-0 h-1.5 bg-red-600 shadow-[0_0_20px_#dc2626] animate-pulse z-20"></div>
            )}

            <div className="flex items-center gap-4 relative z-10">
              <div className="p-3 bg-app-danger/10 rounded-2xl text-app-danger border border-app-danger/20">
                <IconTrash className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-black text-app-text uppercase tracking-widest italic">
                Gestión de Residuos Cloud
              </h3>
            </div>

            <div className="space-y-6 relative z-10">
              <div className="bg-app-inset p-5 rounded-[1.5rem] border border-app-line space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-black text-app-text uppercase tracking-widest mb-0.5">
                      Modo de Ejecución
                    </h4>
                    <p className="text-xs text-app-muted uppercase font-mono">
                      {isDryRun ? 'Simulación (Seguro)' : 'Purga Inmediata (Alto Riesgo)'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isDryRun}
                    aria-label="Cambiar modo de ejecución"
                    onClick={() => {
                      setIsDryRun(!isDryRun);
                      if (isDryRun) setSafetyLocked(true);
                    }}
                    className={`w-14 h-7 rounded-full p-1 cursor-pointer transition-all duration-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${isDryRun ? 'bg-emerald-600 shadow-[0_0_15px_#10b981]' : 'bg-red-600 shadow-[0_0_15px_#ef4444]'}`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow-xl transition-transform duration-500 ${isDryRun ? 'translate-x-0' : 'translate-x-7'}`}
                    ></div>
                  </button>
                </div>

                {!isDryRun && (
                  <button
                    type="button"
                    aria-pressed={!safetyLocked}
                    className="w-full text-left p-4 bg-app-danger/10 border-2 border-app-danger/20 rounded-xl animate-fade-in flex items-center gap-4 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                    onClick={() => setSafetyLocked(!safetyLocked)}
                  >
                    <div
                      className={`w-6 h-6 rounded border-2 flex items-center justify-center transition-all ${!safetyLocked ? 'bg-red-500 border-red-400 text-app-text' : 'bg-app-surface border-app-danger/50 text-transparent'}`}
                    >
                      <IconCheck className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="text-xs font-black text-app-danger uppercase tracking-widest block">
                        Desbloquear Gatillo
                      </span>
                      <p className="text-xs text-app-danger/70 font-medium leading-tight">
                        Entiendo que esta acción es IRREVERSIBLE y afectará a la base de datos de
                        producción.
                      </p>
                    </div>
                  </button>
                )}
              </div>

              <div className="p-5 bg-app-inset rounded-2xl border border-app-line flex gap-4 items-start">
                <IconShield
                  className={`w-5 h-5 shrink-0 mt-0.5 ${isDryRun ? 'text-app-success' : 'text-app-danger'}`}
                />
                <div className="space-y-1.5">
                  <span
                    className={`text-xs font-black uppercase tracking-widest ${isDryRun ? 'text-app-success' : 'text-app-danger'}`}
                  >
                    {isDryRun ? 'Protección de Integridad' : 'Gatillo Destructivo Activo'}
                  </span>
                  <p className="text-xs text-app-muted leading-relaxed italic">
                    Busca y elimina objetos binarios en la nube que ya no tienen una referencia
                    activa en los documentos de Firestore.
                  </p>
                </div>
              </div>

              <button
                onClick={executeCleanup}
                disabled={isLoading || (!isDryRun && safetyLocked)}
                className={`w-full py-5 text-app-text text-xs font-black uppercase tracking-[0.3em] rounded-2xl transition-all shadow-2xl active:scale-95 flex items-center justify-center gap-3 ${isDryRun ? 'bg-app-surface hover:bg-app-surface border border-app-line' : safetyLocked ? 'bg-app-surface opacity-40 cursor-not-allowed' : 'bg-red-600 hover:bg-red-500 shadow-red-900/40'}`}
              >
                {isLoading ? (
                  <IconLoader className="w-5 h-5 animate-spin" />
                ) : (
                  <IconTrash className="w-5 h-5" />
                )}
                {isDryRun
                  ? 'Ejecutar Dry-Run'
                  : safetyLocked
                    ? 'Purga Bloqueada'
                    : 'Confirmar Purga Permanentemente'}
              </button>
            </div>
          </section>

          {cleanupResult && (
            <div className="bg-app-surface p-8 rounded-[2rem] border border-app-line space-y-6 animate-scale-in shadow-2xl relative overflow-hidden">
              <div className="absolute top-0 right-0 p-6 opacity-5 pointer-events-none rotate-[-15deg]">
                <IconActivity className="w-32 h-32 text-app-accent" />
              </div>
              <h4 className="text-xs font-black text-app-text uppercase tracking-[0.2em] flex items-center gap-3 mb-2">
                <IconTerminal className="w-4 h-4 text-app-accent" /> Informe de Mantenimiento
              </h4>
              <div className="grid grid-cols-2 gap-4 relative z-10">
                <div className="bg-app-inset rounded-2xl p-5 border border-app-line flex flex-col shadow-inner">
                  <span className="text-xs font-black text-app-muted uppercase tracking-widest block mb-2">
                    Items Huérfanos
                  </span>
                  <span className="text-2xl font-black text-app-text font-mono">
                    {cleanupResult.orphanCount || 0}
                  </span>
                </div>
                <div className="bg-app-inset rounded-2xl p-5 border border-app-line flex flex-col shadow-inner">
                  <span className="text-xs font-black text-app-muted uppercase tracking-widest block mb-2">
                    Espacio Recuperable
                  </span>
                  <span
                    className={`text-2xl font-black font-mono ${cleanupResult.potentialReclaimedBytes > 0 ? 'text-app-success' : 'text-app-muted'}`}
                  >
                    {((cleanupResult.potentialReclaimedBytes || 0) / 1024).toFixed(1)} KB
                  </span>
                </div>
              </div>
              <p className="text-xs text-app-muted leading-relaxed font-mono uppercase tracking-tight pl-1 opacity-70">
                Scan Protocol {cleanupResult.scanId || 'internal'} finished in{' '}
                {cleanupResult.durationMs || 0}ms.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
