/**
 * The surface of modal panels (dialog, alert dialog, sheet). Floating opacity sets how see-through
 * it is, as on popups (Glass multiplies in); Backdrop blur frosts what shows through, turning the
 * panel up to a fifth more see-through so the frost shows (`--backdrop-frost`), and with Glass it
 * adds to the glass blur. Overlay blur blurs the page behind the scrim, so the two do not overlap.
 */
export const modalSurfaceClass =
  'bg-modal bg-(image:--surface-card-gradient) text-popover-foreground backdrop-blur-(--backdrop-blur) in-data-[theme-material=glass]:backdrop-blur-[calc(var(--surface-blur)+var(--backdrop-blur))]';

/**
 * The surface of every anchored popup. Floating opacity sets how see-through it is on top of the
 * material (Glass multiplies in), and the backdrop blur keeps text behind it from competing: Glass
 * uses its own blur, every other material uses Floating blur.
 */
export const floatingSurfaceClass =
  'bg-floating bg-(image:--surface-card-gradient) text-popover-foreground backdrop-blur-(--floating-blur) in-data-[theme-material=glass]:backdrop-blur-(--surface-blur)';

/**
 * Shared Instrument material and motion for anchored popups (popover, menu, select). The panel is
 * the overlay surface; the entry travels `--motion-enter-distance` from the anchor and scales from
 * `--motion-enter-scale` on the shared spring. Popups that run their entry through an engine set
 * `data-entry="engine"` (see `usePopupEntry`), which turns the CSS entry off; every popup exits
 * through the same short fade.
 */
export const floatingPanelClass = `min-w-40 overflow-hidden rounded-xl p-1 ${floatingSurfaceClass} shadow-(--shadow-overlay) outline-hidden`;

// Use before the surface classes on native popovers that have no component reset.
export const nativePopoverResetClass =
  'm-0 border-0 p-0 bg-transparent text-inherit overflow-visible';

export const floatingViewportClass = `overflow-hidden rounded-xl ${floatingSurfaceClass} shadow-(--shadow-overlay)`;

/**
 * A popup's exit settle: two thirds of the preset's entry scale away from 1 (0.98 at Instrument's
 * 0.97), so Still, whose entry scale is 1, exits with no travel. Append it after a class
 * list that sets `data-ending-style:scale-*`; the later class wins.
 */
export const popupExitScaleClass =
  'data-ending-style:scale-[calc(1-(1-var(--motion-enter-scale))*2/3)]';

export const floatingAnimatedPanelClass = [
  'origin-(--transform-origin)',
  // CSS entry on the shared spring.
  'not-data-[entry=engine]:transition-[opacity,translate,scale] not-data-[entry=engine]:not-data-ending-style:duration-(--motion-spring-duration) not-data-[entry=engine]:not-data-ending-style:ease-(--motion-spring)',
  'not-data-[entry=engine]:data-starting-style:scale-(--motion-enter-scale) not-data-[entry=engine]:data-starting-style:opacity-0',
  'not-data-[entry=engine]:data-[side=bottom]:data-starting-style:-translate-y-(--motion-enter-distance) not-data-[entry=engine]:data-[side=top]:data-starting-style:translate-y-(--motion-enter-distance) not-data-[entry=engine]:data-[side=left]:data-starting-style:translate-x-(--motion-enter-distance) not-data-[entry=engine]:data-[side=right]:data-starting-style:-translate-x-(--motion-enter-distance)',
  // Exit, the same for every engine.
  'data-ending-style:scale-[calc(1-(1-var(--motion-enter-scale))*2/3)] data-ending-style:opacity-0 data-ending-style:transition-[opacity,translate,scale] data-ending-style:duration-(--motion-duration-fast) data-ending-style:ease-(--motion-ease-out)',
  // SDK samples exit animations in the close task, before a MutationObserver can release a tween.
  'data-[entry=engine]:data-ending-style:transition-[opacity,translate,scale]! data-[entry=engine]:data-ending-style:opacity-0! data-[entry=engine]:data-ending-style:scale-[calc(1-(1-var(--motion-enter-scale))*2/3)]!',
  // Reduced motion and `motion={false}` show the final state on the first frame.
  'data-[entry=instant]:transition-none data-[entry=instant]:data-starting-style:translate-none data-[entry=instant]:data-starting-style:scale-100 data-[entry=instant]:data-starting-style:opacity-100',
  'motion-reduce:transition-none motion-reduce:data-starting-style:translate-none motion-reduce:data-starting-style:scale-100 motion-reduce:data-starting-style:opacity-100',
].join(' ');

export const floatingInstantPanelClass =
  'origin-(--transform-origin) transition-none data-starting-style:opacity-100 data-ending-style:opacity-100';

const itemBase =
  "relative flex min-h-8 cursor-default items-center gap-2 rounded-md text-sm outline-hidden select-none transition-[background-color,color] duration-(--motion-duration-fast) ease-(--motion-ease-out) data-highlighted:bg-foreground/8 data-highlighted:text-foreground active:bg-foreground/12 data-disabled:pointer-events-none data-disabled:opacity-(--disabled-opacity) [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

export const floatingMenuItemClass = `${itemBase} px-2 py-1 data-inset:pl-8 [&_svg:not([class*='text-'])]:text-muted-foreground`;

export const floatingDestructiveItemClass =
  'data-[variant=destructive]:text-destructive-text data-[variant=destructive]:data-highlighted:bg-destructive/12 data-[variant=destructive]:data-highlighted:text-destructive-text data-[variant=destructive]:*:[svg]:text-destructive-text!';

export const floatingSelectableItemClass = `${itemBase} py-1 pr-2 pl-8`;

export const floatingSubTriggerClass = `${itemBase} px-2 py-1 data-inset:pl-8 data-open:bg-foreground/8 [&_svg:not([class*='text-'])]:text-muted-foreground`;

/** A group head: a sentence-case caption, like CommandGroup's, not a mono readout label. */
export const floatingLabelClass =
  'px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground data-inset:pl-8';

export const floatingSeparatorClass = '-mx-1 my-1 h-(--border-size) bg-border/50';

export const floatingShortcutClass =
  'ml-auto pl-4 font-mono text-2xs text-muted-foreground tabular-nums';
