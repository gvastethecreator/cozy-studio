export interface AnalysisLogEntry {
  id: string;
  timestamp: number;
  subsystem: 'ARCHIVO' | 'ANÁLISIS' | 'GENERACIÓN' | 'SISTEMA';
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface AnalysisMetrics {
  elapsedTime: number;
  status: string;
  currentStep: string;
}

export type SyncStatus = 'idle' | 'syncing' | 'success' | 'error' | 'offline';

export interface SyncLog {
  id: string;
  timestamp: number;
  type: 'push' | 'pull' | 'error' | 'info' | 'warn';
  message: string;
  details?: any;
}
