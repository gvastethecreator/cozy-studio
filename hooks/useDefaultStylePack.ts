import { useEffect, useState } from 'react';
import { getDefaultStylePackState } from '../services/studio-api/extensions';
import type { DefaultStylePackState } from '../packages/shared/src/extensions';

/**
 * Follows the background install of the default style pack (Essentials) while Studio has no
 * style pack. Polls until the install finishes; a new `attempt` starts watching again after a retry.
 */
export function useDefaultStylePack(enabled: boolean, attempt = 0) {
  const [state, setState] = useState<DefaultStylePackState | null>(null);
  // The returned cleanup cancels pending polls and clears their timeout; disabled installs none.
  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const poll = () =>
      getDefaultStylePackState().then(
        (next) => {
          if (cancelled) return;
          failures = 0;
          setState(next);
          if (next.state === 'installing' || next.state === 'idle') timer = setTimeout(poll, 2000);
        },
        // A dropped poll is a network moment, not the end of the install: keep watching, slower.
        () => {
          if (cancelled) return;
          failures += 1;
          timer = setTimeout(poll, Math.min(2000 * 2 ** failures, 15_000));
        },
      );
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, attempt]);
  return state;
}
