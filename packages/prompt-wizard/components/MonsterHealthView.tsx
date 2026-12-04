import { logger } from '../lib/logger';

import React, { useState, useEffect, useCallback } from 'react';
import * as monster from '../lib/monster/client';
import { getCachedProjectInfo } from '../lib/monster/bootstrap';
import { monsterObservability } from '../lib/monster/observability';
import {
  IconCheck,
  IconAlert,
  IconLoader,
  IconHistory,
  IconNetwork,
  IconShield,
  IconSearch,
  IconZap,
  IconInfo,
  IconX,
} from './Icons';

export const MonsterHealthView: React.FC = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [health, setHealth] = useState<any>(null);
  const [errors, setErrors] = useState<any[]>([]);
  const [latency, setLatency] = useState(0);
  const [networkDiagnostic, setNetworkDiagnostic] = useState<
    'blocked' | 'unreachable' | 'ok' | null
  >(null);

  const refresh = useCallback(async (force = false) => {
    setIsLoading(true);
    const start = performance.now();
    try {
      await getCachedProjectInfo(force);

      const [hRes, eRes] = await Promise.all([
        monster.healthGet({ checks: 'firestore,storage,write', verbose: false }),
        monster.eventsList({ type: 'error', limit: 20 }),
      ]);

      setHealth(hRes.data);
      setErrors(Array.isArray(eRes.data) ? eRes.data : []);
      setLatency(performance.now() - start);

      if (hRes.status === 0) setNetworkDiagnostic('blocked');
      else setNetworkDiagnostic('ok');
    } catch (err) {
      logger.warn('Health diagnostics failed', err);
      setNetworkDiagnostic('unreachable');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const unsub = monsterObservability.subscribeToLatency(setLatency);
    return unsub;
  }, [refresh]);

  const handleManualSync = async () => {
    setIsSyncing(true);
    window.dispatchEvent(
      new CustomEvent('vpa-toast', {
        detail: { message: 'Sincronizando con la nube...', type: 'info' },
      }),
    );
    await new Promise((r) => setTimeout(r, 1500));
    setIsSyncing(false);
    void refresh(true);
  };

  const renderStatusBadge = (check: any, label: string) => {
    const isOk = check?.status === 'ok';
    return (
      <div
        className={`flex items-center gap-3 p-4 rounded-md border transition-all ${isOk ? 'bg-app-success/5 border-app-success/10' : 'bg-app-danger/5 border-app-danger/10'}`}
      >
        <div
          className={`w-8 h-8 rounded-md flex items-center justify-center ${isOk ? 'bg-app-success/10 text-app-success' : 'bg-app-danger/10 text-app-danger'}`}
        >
          {isOk ? <IconCheck className="w-5 h-5" /> : <IconAlert className="w-5 h-5" />}
        </div>
        <div className="flex-1 min-w-0">
          <span className="text-xs font-bold uppercase tracking-widest text-app-muted block mb-0.5">
            {label}
          </span>
          <span className={`text-xs font-bold ${isOk ? 'text-app-text' : 'text-app-danger'}`}>
            {isOk ? 'ACTIVO' : 'ERROR'}
          </span>
        </div>
        {check?.latencyMs && (
          <span className="text-xs font-mono text-app-muted">{check.latencyMs}ms</span>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-8 animate-fade-in pb-12">
      {networkDiagnostic && networkDiagnostic !== 'ok' && (
        <div
          className={`p-5 rounded-md border flex gap-4 items-start shadow-lg animate-scale-in ${networkDiagnostic === 'blocked' ? 'bg-app-warning/10 border-app-warning/20' : 'bg-app-danger/10 border-app-danger/20'}`}
        >
          <IconAlert
            className={`w-6 h-6 shrink-0 mt-1 ${networkDiagnostic === 'blocked' ? 'text-app-warning' : 'text-app-danger'}`}
          />
          <div className="flex-1">
            <h4
              className={`text-xs font-bold uppercase tracking-widest mb-1 ${networkDiagnostic === 'blocked' ? 'text-app-warning' : 'text-app-danger'}`}
            >
              {networkDiagnostic === 'blocked' ? 'Bloqueo Detectado' : 'Sin Conexión'}
            </h4>
            <p
              className={`text-xs leading-relaxed font-mono ${networkDiagnostic === 'blocked' ? 'text-app-warning/80' : 'text-app-danger/80'}`}
            >
              {networkDiagnostic === 'blocked'
                ? 'Una extensión del navegador está impidiendo la conexión con el servidor. Revisa tus bloqueadores de publicidad.'
                : 'No se puede contactar con el servidor. Verifica tu conexión a internet.'}
            </p>
          </div>
          <button
            onClick={() => setNetworkDiagnostic(null)}
            className="text-app-muted hover:text-app-text transition-colors"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 bg-app-surface p-6 rounded-md border border-app-line shadow-sm">
        <div className="flex items-center gap-5">
          <div className="relative">
            <div
              className={`w-12 h-12 rounded-md flex items-center justify-center border ${navigator.onLine ? 'bg-app-success/10 border-app-success/10 text-app-success' : 'bg-app-danger/10 border-app-danger/10 text-app-danger'}`}
            >
              <IconNetwork className="w-6 h-6" />
            </div>
            <div
              className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 border-[#0f0f11] ${navigator.onLine ? 'bg-emerald-500' : 'bg-red-500'}`}
            ></div>
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h3 className="text-lg font-black text-app-text uppercase tracking-tighter">
                Estado del Sistema
              </h3>
              <span className="px-2 py-0.5 rounded bg-app-surface text-xs font-bold text-app-muted uppercase">
                v1.1
              </span>
            </div>
            <p className="text-xs text-app-muted font-mono mt-1 uppercase tracking-widest">
              Respuesta: <span className="text-app-text font-bold">{latency.toFixed(0)}ms</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <button
            onClick={() => void refresh(true)}
            disabled={isLoading}
            className="flex items-center gap-2 px-6 py-3 bg-app-surface hover:bg-app-surface disabled:opacity-50 disabled:cursor-wait text-app-text text-xs font-bold uppercase tracking-widest rounded-md transition-all"
          >
            {isLoading ? (
              <IconLoader className="w-4 h-4 animate-spin" />
            ) : (
              <IconSearch className="w-4 h-4" />
            )}{' '}
            Diagnóstico
          </button>
          <button
            onClick={handleManualSync}
            disabled={isSyncing}
            className="p-3 bg-[var(--wb-accent-fill)] hover:bg-[var(--wb-accent-fill)] text-[var(--wb-on-fill)] rounded-md shadow-lg transition-all active:scale-95"
          >
            {isSyncing ? (
              <IconLoader className="w-5 h-5 animate-spin" />
            ) : (
              <IconZap className="w-5 h-5" />
            )}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {renderStatusBadge(health?.checks?.firestore, 'Base de Datos')}
        {renderStatusBadge(health?.checks?.storage, 'Almacenamiento')}
        {renderStatusBadge(health?.checks?.write, 'Escritura')}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 space-y-8">
          <section className="bg-app-surface rounded-md p-6 shadow-sm">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <IconHistory className="w-5 h-5 text-app-muted" />
                <h4 className="text-xs font-black text-app-text uppercase tracking-widest">
                  Registro de Errores
                </h4>
              </div>
              <span className="text-xs font-mono text-app-muted uppercase">Recientes</span>
            </div>
            <div className="space-y-3">
              {errors.length === 0 ? (
                <div className="py-12 text-center opacity-40">
                  <IconShield className="w-12 h-12 mx-auto mb-3 text-app-muted" />
                  <p className="text-xs font-black uppercase tracking-[0.2em] text-app-muted">
                    Sin incidentes
                  </p>
                </div>
              ) : (
                errors.map((err, i) => (
                  <div
                    key={i}
                    className="flex gap-4 p-4 bg-app-danger/5 border border-app-danger/10 rounded-md"
                  >
                    <div className="text-xs font-mono text-app-danger/50 shrink-0 font-bold">
                      {new Date(err.timestamp).toLocaleTimeString()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-black text-app-danger uppercase mb-1 truncate">
                        {err.data?.message || err.type}
                      </div>
                      <p className="text-xs text-app-danger/60 font-mono truncate">
                        {err.url || 'Sistema Interno'}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        <div className="lg:col-span-4 space-y-6">
          <section className="bg-app-surface rounded-md p-8 relative overflow-hidden group">
            <IconInfo className="absolute -top-6 -right-6 w-32 h-32 text-app-muted rotate-12" />
            <h4 className="text-xs font-black text-app-muted uppercase tracking-[0.2em] mb-6 flex items-center gap-2">
              <IconInfo className="w-4 h-4" /> Información
            </h4>
            <div className="space-y-6 relative z-10">
              <div className="space-y-1.5">
                <span className="text-xs font-black text-app-text uppercase flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-brand-500"></div> Seguridad
                </span>
                <p className="text-xs text-app-muted leading-relaxed font-medium">
                  Usamos encriptación estándar. Si falla la conexión, verifica que no estés detrás
                  de un firewall corporativo estricto.
                </p>
              </div>
              <div className="space-y-1.5">
                <span className="text-xs font-black text-app-text uppercase flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-brand-500"></div> Privacidad
                </span>
                <p className="text-xs text-app-muted leading-relaxed font-medium">
                  Las peticiones son anónimas en cuanto al origen para proteger la privacidad del
                  entorno de trabajo.
                </p>
              </div>
              <div className="space-y-1.5">
                <span className="text-xs font-black text-app-text uppercase flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-brand-500"></div> Modo Offline
                </span>
                <p className="text-xs text-app-muted leading-relaxed font-medium">
                  Si pierdes la conexión, tus datos se guardan localmente y se subirán cuando
                  recuperes el acceso.
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
