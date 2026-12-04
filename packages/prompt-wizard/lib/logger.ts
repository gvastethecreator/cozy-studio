import { runtimeLogger } from '../../../utils/runtimeLogger';
import { monsterObservability } from './monster/observability';
import { redactForTelemetry } from './security/redaction';

export type LogLevel = 'info' | 'warn' | 'error' | 'network';

class Logger {
  private emit(level: LogLevel, message: string, data?: unknown) {
    runtimeLogger[level === 'network' ? 'debug' : level](
      String(redactForTelemetry(message)),
      redactForTelemetry(data),
    );
  }

  info(message: string, data?: any) {
    this.emit('info', message, data);
  }
  warn(message: string, data?: any) {
    this.emit('warn', message, data);
  }
  error(message: string, error?: any) {
    this.emit('error', message, error);
  }

  network(method: string, url: string, status: number, duration: number, details?: any) {
    const ok = status >= 200 && status < 300;

    // Fix: Completed the log object and updated property names (response -> responsePayload) to match MonsterLogEntry
    monsterObservability.addLog({
      id: Math.random().toString(36).substr(2, 9),
      timestamp: Date.now(),
      method,
      url,
      endpoint: url.split('?')[0].replace('https://monster-cloud-web.vercel.app', ''),
      status,
      statusText: details?.statusText,
      duration,
      ok,
      requestPayload: redactForTelemetry(details?.req),
      responsePayload: redactForTelemetry(details?.res),
      requestHeaders: redactForTelemetry(details?.reqHeaders) as Record<string, string> | undefined,
      responseHeaders: redactForTelemetry(details?.resHeaders) as
        | Record<string, string>
        | undefined,
      queryParams: redactForTelemetry(details?.queryParams) as Record<string, string> | undefined,
      context: details?.context,
      error: details?.error,
    });
  }
}

// Fix: Exporting the instance as 'logger' to satisfy imports in apiClient, syncEngine, and monster modules
export const logger = new Logger();
