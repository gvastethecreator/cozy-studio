import type * as React from 'react';

/**
 * Puts a per-instance `motionStyle` under the caller's `style`, which can be an object or a primitive
 * state function. Returns `style` untouched when the instance inherits the theme.
 */
export function withMotionStyle<Style>(
  motionStyle: React.CSSProperties | undefined,
  style: Style,
): Style {
  if (!motionStyle) return style;
  if (typeof style === 'function') {
    return ((state: unknown) => ({ ...motionStyle, ...style(state) })) as Style;
  }
  return { ...motionStyle, ...(style as React.CSSProperties | undefined) } as Style;
}
