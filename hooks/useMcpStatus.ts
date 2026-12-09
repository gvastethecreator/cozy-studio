import { useEffect, useState } from 'react';
import type { StudioMcpHealthStatus } from '../packages/shared/src/studioMcp';
import { request } from '../services/studio-api/http';
import { createStudioEventStream } from '../services/studioEventSource';

export function useMcpStatus(enabled = true) {
  const [status, setStatus] = useState<StudioMcpHealthStatus | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const load = async () => {
      try {
        const next = await request<StudioMcpHealthStatus>('/api/mcp/status');
        if (!disposed) setStatus(next);
      } catch {
        /* Keep previous snapshot when Studio is restarting or offline. */
      }
    };
    void load();
    const stream = createStudioEventStream();
    const unsubscribe =
      stream.onEvent?.((event) => {
        if (event.type === 'mcp.activity' && event.payload && typeof event.payload === 'object') {
          if (!disposed) setStatus(event.payload as StudioMcpHealthStatus);
        } else if (event.type === 'settings.updated') {
          void load();
        }
      }) ?? (() => {});
    return () => {
      disposed = true;
      unsubscribe();
      stream.close();
    };
  }, [enabled]);

  return status;
}
