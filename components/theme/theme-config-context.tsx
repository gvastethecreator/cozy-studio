import * as React from 'react';

import type { ThemeConfig } from './use-theme';

const ThemeConfigContext = React.createContext<ThemeConfig | null>(null);

/**
 * Shares the live Theme Customizer state with catalog components.
 *
 * Library consumers can omit this provider. Components then keep their token
 * defaults, while the showcase receives immediate contextual updates.
 */
export function ThemeConfigProvider({
  theme,
  children,
}: React.PropsWithChildren<{ theme: ThemeConfig }>) {
  return <ThemeConfigContext.Provider value={theme}>{children}</ThemeConfigContext.Provider>;
}

/** Returns the live customizer configuration when a host provides it. */
export function useOptionalThemeConfig() {
  return React.useContext(ThemeConfigContext);
}
