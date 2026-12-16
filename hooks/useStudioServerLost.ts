import { useEffect, useState } from 'react';
import { createStudioEventStream } from '../services/studioEventSource';

/** True while the live connection to the local server is down; it returns by itself. */
export function useStudioServerLost() {
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const stream = createStudioEventStream();
    const off = stream.onConnectionChange?.((connected) => setLost(!connected));
    return () => {
      off?.();
      stream.close();
    };
  }, []);
  return lost;
}
