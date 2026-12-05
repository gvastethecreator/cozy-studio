import { runtimeLogger } from '../../../utils/runtimeLogger';
import { redactForTelemetry } from './security/redaction';

export type LogLevel = 'info' | 'warn' | 'error';

class Logger {
  private emit(level: LogLevel, message: string, data?: unknown) {
    runtimeLogger[level](String(redactForTelemetry(message)), redactForTelemetry(data));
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
}

export const logger = new Logger();
