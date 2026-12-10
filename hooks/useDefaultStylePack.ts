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
    const poll = () =>
      getDefaultStylePackState()
        .then((next) => {
          if (cancelled) return;
          setState(next);
          if (next.state === 'installing' || next.state === 'idle') timer = setTimeout(poll, 2000);
        })
        .catch(() => undefined);
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, attempt]);
  return state;
}
