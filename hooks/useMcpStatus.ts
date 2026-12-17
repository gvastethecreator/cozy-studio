import { useEffect, useState } from 'react';
import type { StudioMcpHealthStatus } from '../packages/shared/src/studioMcp';
import { getBootstrapMcpStatus, setBootstrapMcpStatus } from '../lib/startupBootstrapCache';
import { request } from '../services/studio-api/http';
import { createStudioEventStream } from '../services/studioEventSource';

export function preloadMcpStatus(signal?: AbortSignal) {
  return request<StudioMcpHealthStatus>('/api/mcp/status', { signal })
    .then((next) => {
      setBootstrapMcpStatus(next);
      return next;
    })
    .catch(() => null);
}

export function useMcpStatus(enabled = true) {
  const [status, setStatus] = useState<StudioMcpHealthStatus | null>(getBootstrapMcpStatus);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let revision = 0;
    const load = async () => {
      const requestRevision = ++revision;
      try {
        const next = await request<StudioMcpHealthStatus>('/api/mcp/status');
        if (!disposed && requestRevision === revision) setStatus(next);
      } catch {
        /* Keep previous snapshot when Studio is restarting or offline. */
      }
    };
    void load();
    const stream = createStudioEventStream();
    const unsubscribeGap = stream.onRevisionGap?.(load);
    const unsubscribe =
      stream.onEvent?.((event) => {
        if (event.type === 'mcp.activity' && event.payload && typeof event.payload === 'object') {
          revision++;
          if (!disposed) setStatus(event.payload as StudioMcpHealthStatus);
        } else if (event.type === 'settings.updated') {
          void load();
        }
      }) ?? (() => {});
    return () => {
      disposed = true;
      unsubscribeGap?.();
      unsubscribe();
      stream.close();
    };
  }, [enabled]);

  return status;
}
