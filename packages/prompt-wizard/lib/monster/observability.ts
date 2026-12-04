import { MonsterLogEntry } from './types';

/**
 * MonsterObservability: Gestor de telemetría local (Step 3/10).
 * Mantiene un historial de las últimas 100 peticiones en memoria.
 */
class MonsterObservability {
  private logs: MonsterLogEntry[] = [];
  private lastLatency: number = 0;
  private readonly MAX_LOGS = 100;
  private listeners: Set<(logs: MonsterLogEntry[]) => void> = new Set();
  private latencyListeners: Set<(latency: number) => void> = new Set();

  /** Registra una nueva entrada de log redactando datos sensibles. */
  addLog(entry: MonsterLogEntry) {
    this.logs = [entry, ...this.logs].slice(0, this.MAX_LOGS);

    if (entry.ok) {
      this.lastLatency = entry.duration;
      this.latencyListeners.forEach((fn) => fn(this.lastLatency));
    } else {
      // Disparar evento global para errores críticos (para Toasts)
      // Ignoramos 404 (Not Found) ya que suele ser lógico, no error de sistema
      if (entry.status !== 404) {
        window.dispatchEvent(
          new CustomEvent('monster-error-toast', {
            detail: {
              message: entry.error || `Error HTTP ${entry.status}`,
              endpoint: entry.endpoint,
            },
          }),
        );
      }
    }

    this.notify();
  }

  getLogs() {
    return this.logs;
  }

  clear() {
    this.logs = [];
    this.notify();
  }

  subscribe(fn: (logs: MonsterLogEntry[]) => void) {
    this.listeners.add(fn);
    fn([...this.logs]);
    return () => {
      this.listeners.delete(fn);
    };
  }

  subscribeToLatency(fn: (latency: number) => void) {
    this.latencyListeners.add(fn);
    fn(this.lastLatency);
    return () => {
      this.latencyListeners.delete(fn);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => fn([...this.logs]));
    window.dispatchEvent(new CustomEvent('monster-telemetry-update', { detail: this.logs }));
  }

  generateCurl(log: MonsterLogEntry): string {
    let curl = `curl -X ${log.method} "${log.url}" \\\n`;
    curl += `  -H "Authorization: Bearer [REDACTED]" \\\n`;
    curl += `  -H "Content-Type: application/json"`;

    if (log.requestPayload && ['POST', 'PUT', 'PATCH'].includes(log.method)) {
      const jsonBody = JSON.stringify(log.requestPayload).replace(/'/g, "'\\''");
      curl += ` \\\n  -d '${jsonBody}'`;
    }
    return curl;
  }
}

export const monsterObservability = new MonsterObservability();
