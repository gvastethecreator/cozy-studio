export interface MonsterConfig {
  baseUrl: string;
  apiKey: string;
  projectId?: string;
  workspaceId?: string;
  timeout?: number;
  retries?: number;
  retryDelay?: number;
  debug?: boolean;
  caller?: {
    id: string;
    name: string;
    version: string;
  };
}

export interface MonsterResponse<T = any> {
  ok: boolean;
  status: number;
  data?: T;
  error?: MonsterError;
  requestId: string;
}

export interface MonsterError {
  message: string;
  code?: string;
  endpoint: string;
  details?: any;
  status?: number;
}

export type MonsterFetchOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  body?: any;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  context?: string;
};

export interface MonsterLogEntry {
  id: string;
  timestamp: number;
  method: string;
  url: string;
  endpoint: string;
  status: number;
  statusText?: string;
  duration: number;
  requestPayload?: any;
  responsePayload?: any;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  queryParams?: Record<string, string>;
  context?: string;
  error?: string;
  ok: boolean;
}
