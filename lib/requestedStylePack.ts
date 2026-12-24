import { useEffect, useRef } from 'react';

const EVENT = 'cozy-studio:show-style-pack';
let requested: string | null = null;

/** Opens the Styles view on one installed pack, from any part of Studio. */
export function showStylePack(packId: string) {
  requested = packId;
  if (window.location.hash === '#styles') window.dispatchEvent(new Event(EVENT));
  else window.location.hash = 'styles';
}

/** The Styles view takes the request, now or when it opens. */
export function useRequestedStylePack(enabled: boolean, open: (packId: string) => void) {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    if (!enabled) return;
    const take = () => {
      if (!requested) return;
      const packId = requested;
      requested = null;
      latest.current(packId);
    };
    take();
    window.addEventListener(EVENT, take);
    return () => window.removeEventListener(EVENT, take);
  }, [enabled]);
}
