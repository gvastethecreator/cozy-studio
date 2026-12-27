import React, { useState } from 'react';

// React delays revealing a suspended panel even when its chunk is already here.
// Choose once per mount so an import completing cannot remount an open form.
function lazyPanel<Props extends object>(load: () => Promise<React.ComponentType<Props>>) {
  let loaded: React.ComponentType<Props> | null = null;
  const resolve = async () => (loaded ??= await load());
  const Lazy = React.lazy(async () => ({ default: await resolve() }));
  function Panel(props: Props) {
    const [Ready] = useState(() => loaded);
    return Ready ? <Ready {...props} /> : <Lazy {...props} />;
  }
  Panel.preload = () => void resolve().catch(() => undefined);
  return Panel;
}

export const AppOverlays = lazyPanel(() => import('../AppOverlays').then((m) => m.AppOverlays));
export const QueuePanel = lazyPanel(() => import('../QueuePanel').then((m) => m.QueuePanel));
export const StudioSettingsModal = lazyPanel(() =>
  import('../StudioSettingsModal').then((m) => m.StudioSettingsModal),
);
