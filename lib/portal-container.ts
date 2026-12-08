import * as React from 'react';

/**
 * The theme scope host for UI SDK popup containers and scene-relative overlays. Without a
 * provider it is `undefined`; `null` means the host is not mounted yet.
 */
export const PortalContainerContext = React.createContext<HTMLElement | null | undefined>(
  undefined,
);

export function usePortalContainer() {
  return React.useContext(PortalContainerContext);
}
