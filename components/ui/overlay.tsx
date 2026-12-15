import * as React from 'react';
import * as DialogPrimitive from '@ui-sdk/react/dialog';
import * as AlertPrimitive from '@ui-sdk/react/alert-dialog';

import { AppIcon } from '@/components/theme/icon-library';
import { usePortalContainer } from '@/lib/portal-container';
import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { modalSurfaceClass } from '@/components/ui/floating-styles';
import type { AnimationEngine } from '@/lib/animation';
import { useMergedRef, usePopupEntry } from '@/lib/animation/popup-entry';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';

export interface OverlayContentProps extends React.ComponentProps<
  typeof DialogPrimitive.DialogContent
> {
  /** Shows the corner close button. Default: true for a dialog, false for an alert dialog. */
  showCloseButton?: boolean;
  /** Keeps the content mounted while closed. */
  keepMounted?: boolean;
  /** Use container placement for an inline dialog in a positioned scene. */
  placement?: 'viewport' | 'container';
  /** Runs the dialog entry through this engine. Uses the active global engine when omitted. */
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
}

const DIALOG_ENTRY_FROM = { opacity: 0, y: 10, scale: 0.97 } as const;
const dialogEntryFrom = () => DIALOG_ENTRY_FROM;

export type OverlayRole = 'dialog' | 'alertdialog';

type DialogSDKController = NonNullable<
  React.ComponentProps<typeof DialogPrimitive.Dialog>['controller']
>;
type AlertSDKController = NonNullable<
  React.ComponentProps<typeof AlertPrimitive.AlertDialog>['controller']
>;
type DialogController = DialogSDKController | AlertSDKController;
type OverlayProps = Omit<React.ComponentProps<typeof DialogPrimitive.Dialog>, 'controller'> & {
  controller?: DialogController;
  /** Whether a nonmodal dialog closes when focus leaves it. Defaults to closeOnOutsidePress. */
  closeOnFocusOut?: boolean;
  /**
   * `alertdialog` asks for an explicit choice: outside presses do not close it and the corner
   * close button is hidden by default. Escape still closes it. With `modal={false}` it keeps the
   * alert role and the outside-press rule, and leaves the rest of the page reachable: use it for
   * a dialog shown in place on a page that keeps its own tools.
   */
  role?: OverlayRole;
};

const OverlayRoleContext = React.createContext<OverlayRole>('dialog');
const OverlayNativeAlertContext = React.createContext(false);
const OverlayInteractionContext = React.createContext<{
  modal: NonNullable<OverlayProps['modal']>;
  focusDismiss: DialogSDKController | null;
}>({ modal: true, focusDismiss: null });

const OverlayStaticContext = React.createContext(false);

/**
 * The inert first frame of a dialog shown open on load, for the pre-rendered page: a
 * portal renders nothing on the server, so the open dialog painted only after hydration, and its
 * text was not the page's first contentful paint. Wrap the same `OverlayContent` subtree the live
 * dialog renders and place it where the live portal goes (the last child of its container); render
 * the live dialog with `motion={false}` when it replaces this frame, so nothing moves at the swap.
 */
function OverlayStaticFrame({
  role = 'dialog',
  children,
}: {
  /** The live root's `role` (it decides the corner close button). */
  role?: OverlayRole;
  children: React.ReactNode;
}) {
  return (
    <OverlayRoleContext.Provider value={role}>
      <OverlayStaticContext.Provider value={true}>
        <div data-slot="overlay-static" inert aria-hidden="true">
          {children}
        </div>
      </OverlayStaticContext.Provider>
    </OverlayRoleContext.Provider>
  );
}

function Overlay({
  role = 'dialog',
  modal = true,
  container,
  closeOnOutsidePress = true,
  closeOnFocusOut = closeOnOutsidePress,
  controller,
  ...props
}: OverlayProps) {
  const scoped = usePortalContainer();
  const nativeAlert = role === 'alertdialog' && modal === true;
  const [ownController] = React.useState(() => DialogPrimitive.createDialogController());
  const dialogController = (controller as DialogSDKController | undefined) ?? ownController;
  const focusDismiss =
    role === 'dialog' && modal === false && closeOnFocusOut && props.dismissible !== false
      ? dialogController
      : null;
  const interaction = React.useMemo(() => ({ modal, focusDismiss }), [modal, focusDismiss]);
  return (
    <OverlayRoleContext.Provider value={role}>
      <OverlayNativeAlertContext.Provider value={nativeAlert}>
        <OverlayInteractionContext.Provider value={interaction}>
          {nativeAlert ? (
            <AlertPrimitive.AlertDialog
              {...props}
              controller={controller as AlertSDKController | undefined}
              container={container ?? scoped}
            />
          ) : (
            <DialogPrimitive.Dialog
              {...props}
              modal={modal}
              controller={
                (controller as DialogSDKController | undefined) ?? focusDismiss ?? undefined
              }
              container={container ?? scoped}
              closeOnOutsidePress={role === 'alertdialog' ? false : closeOnOutsidePress}
            />
          )}
        </OverlayInteractionContext.Provider>
      </OverlayNativeAlertContext.Provider>
    </OverlayRoleContext.Provider>
  );
}

type OverlayTriggerProps = Omit<
  React.ComponentProps<typeof DialogPrimitive.DialogTrigger>,
  'controller'
> & { controller?: DialogController; dialogRole?: OverlayRole };
function OverlayTrigger({ controller, dialogRole, ...props }: OverlayTriggerProps) {
  const nativeRole = React.useContext(OverlayNativeAlertContext);
  const nativeAlert = dialogRole ? dialogRole === 'alertdialog' : nativeRole;
  return nativeAlert ? (
    <AlertPrimitive.AlertDialogTrigger
      data-name="overlay-trigger"
      controller={controller as AlertSDKController | undefined}
      {...props}
    />
  ) : (
    <DialogPrimitive.DialogTrigger
      data-name="overlay-trigger"
      controller={controller as DialogSDKController | undefined}
      {...props}
    />
  );
}

function OverlayClose({
  render,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogClose>) {
  const isStatic = React.useContext(OverlayStaticContext);
  const Part = React.useContext(OverlayNativeAlertContext)
    ? AlertPrimitive.AlertDialogClose
    : DialogPrimitive.DialogClose;
  if (isStatic) {
    // The key the live close renders, without dialog behaviour: the frame is inert.
    if (React.isValidElement<{ children?: React.ReactNode }>(render)) {
      return children === undefined
        ? render
        : React.cloneElement(render, {
            children: typeof children === 'function' ? undefined : children,
          });
    }
    return (
      <button type="button" data-slot="overlay-close" className={props.className as string}>
        {typeof children === 'function' ? undefined : children}
      </button>
    );
  }
  return (
    <Part data-name="overlay-close" render={render} {...props}>
      {children}
    </Part>
  );
}

const BACKDROP_CLASS =
  'absolute inset-0 bg-(--overlay-color) backdrop-blur-(--overlay-blur) transition-opacity duration-(--theme-transition-duration) ease-(--theme-transition-easing) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none';
/** An entry with no motion shows the backdrop at once too (a static first frame stays still). */
const BACKDROP_INSTANT_CLASS =
  'data-[entry=instant]:transition-none data-[entry=instant]:data-starting-style:opacity-100';

// A viewport modal stack paints the full scrim colour once. A covered backdrop keeps
// its blur and takes the lighter nested tint, so a nested modal blurs and slightly
// darkens the modal under it without stacking to black. Keep every native backdrop
// mounted (outside-press and top-layer ownership stay with UI SDK).
const modalScrims = new WeakMap<Document, Set<HTMLElement>>();
function trackModalScrim(node: HTMLElement) {
  const doc = node.ownerDocument;
  let stack = modalScrims.get(doc);
  if (!stack) modalScrims.set(doc, (stack = new Set()));
  const entries = stack;
  const sync = () => {
    let painted = false;
    for (const scrim of entries) {
      const active =
        !scrim.hidden &&
        (scrim.hasAttribute('data-open') || scrim.hasAttribute('data-ending-style'));
      scrim.toggleAttribute('data-scrim-covered', active && painted);
      if (active) painted = true;
    }
  };
  const update = () => {
    if (node.hasAttribute('data-open')) {
      if (!entries.has(node)) entries.add(node);
    } else if (node.hidden || !node.hasAttribute('data-ending-style')) {
      entries.delete(node);
      node.removeAttribute('data-scrim-covered');
    }
    sync();
  };
  const observer = new MutationObserver(update);
  observer.observe(node, {
    attributes: true,
    attributeFilter: ['data-open', 'data-ending-style', 'hidden'],
  });
  update();
  return () => {
    observer.disconnect();
    entries.delete(node);
    node.removeAttribute('data-scrim-covered');
    sync();
  };
}

function OverlayBackdrop({
  className,
  ref,
  viewport = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogBackdrop> & { viewport?: boolean }) {
  const { modal } = React.useContext(OverlayInteractionContext);
  const base = cn(
    BACKDROP_CLASS,
    modal !== true && 'pointer-events-none',
    'data-scrim-covered:bg-(--overlay-nested-color)!',
  );
  const track = React.useCallback(
    (node: HTMLElement | null) => {
      if (node && modal === true && viewport) return trackModalScrim(node);
    },
    [modal, viewport],
  );
  const setRef = useMergedRef(track, ref);
  const Part = React.useContext(OverlayNativeAlertContext)
    ? AlertPrimitive.AlertDialogBackdrop
    : DialogPrimitive.DialogBackdrop;
  return (
    <Part
      data-name="overlay-backdrop"
      ref={setRef}
      className={
        typeof className === 'function'
          ? (state) => cn(base, className(state))
          : cn(base, className)
      }
      {...props}
    />
  );
}

const viewportClass = (placement: 'viewport' | 'container') =>
  cn(
    'inset-0 z-(--layer-overlay) flex items-center justify-center p-4',
    placement === 'container' ? 'absolute' : 'fixed',
  );

const popupClass = (className: OverlayContentProps['className']) =>
  cn(
    modalSurfaceClass,
    'flex w-full max-w-[calc(100%-2rem)] flex-col gap-4 rounded-xl p-(--surface-space) shadow-(--shadow-overlay) outline-hidden sm:max-w-lg',
    // Exit, the same for every engine: a short fade and settle.
    'data-ending-style:scale-[0.98]! data-ending-style:opacity-0! data-ending-style:transition-[opacity,translate,scale]! data-ending-style:duration-(--motion-duration-fast) data-ending-style:ease-(--motion-ease-out)',
    // CSS engine entry on the shared spring.
    'data-[entry=css]:transition-[opacity,translate,scale] data-[entry=css]:not-data-ending-style:duration-(--motion-spring-duration) data-[entry=css]:not-data-ending-style:ease-(--motion-spring) data-[entry=css]:data-starting-style:translate-y-2.5 data-[entry=css]:data-starting-style:scale-[0.97] data-[entry=css]:data-starting-style:opacity-0',
    'data-[entry=instant]:transition-none! motion-reduce:transition-none!',
    typeof className === 'string' ? className : undefined,
  );

const CORNER_CLOSE_CLASS =
  "absolute top-3 right-3 flex size-8 items-center justify-center rounded-md text-muted-foreground outline-hidden transition-[color,background-color] duration-(--motion-duration-fast) ease-(--motion-ease-out) hover:bg-foreground/8 hover:text-foreground focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring focus-visible:outline-solid active:bg-foreground/12 disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

function OverlayContent(props: OverlayContentProps) {
  const isStatic = React.useContext(OverlayStaticContext);
  return isStatic ? <OverlayStaticContent {...props} /> : <OverlayLiveContent {...props} />;
}

/** `OverlayContent`'s open markup, in place and inert (see `OverlayStaticFrame`). */
function OverlayStaticContent({
  className,
  children,
  showCloseButton,
  placement = 'viewport',
  'data-name': name,
  'data-appearance': appearance,
}: OverlayContentProps & { 'data-name'?: string; 'data-appearance'?: string }) {
  const role = React.useContext(OverlayRoleContext);
  return (
    <>
      <div data-slot="overlay-backdrop" data-open="" className={BACKDROP_CLASS} />
      <div data-placement={placement} data-open="" className={viewportClass(placement)}>
        <div
          data-slot={role === 'alertdialog' ? 'alert-dialog-content' : 'dialog-content'}
          data-name={name ?? 'overlay-content'}
          data-appearance={appearance}
          data-role={role}
          data-entry="instant"
          data-open=""
          className={popupClass(className)}
        >
          {typeof children === 'function' ? undefined : children}
          {(showCloseButton ?? role === 'dialog') && (
            <button type="button" data-slot="overlay-close" className={CORNER_CLOSE_CLASS}>
              <AppIcon name="x" />
              <span className="sr-only">{t('settings.chrome.close')}</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}

function OverlayLiveContent({
  className,
  children,
  showCloseButton,
  keepMounted = false,
  placement = 'viewport',
  animationEngine,
  motion,
  ref,
  ...props
}: OverlayContentProps) {
  const role = React.useContext(OverlayRoleContext);
  const nativeAlert = React.useContext(OverlayNativeAlertContext);
  const { focusDismiss } = React.useContext(OverlayInteractionContext);
  const Part = nativeAlert ? AlertPrimitive.AlertDialogContent : DialogPrimitive.DialogContent;
  const render = props.render;
  const entry = usePopupEntry({ from: dialogEntryFrom, animationEngine, motion });
  const setRef = useMergedRef(entry.ref, ref);
  const inline = placement === 'container';
  // Inline placement stays in its scene; its panel paints above the local backdrop.
  const panel = cn(
    popupClass(undefined),
    inline
      ? 'absolute inset-0 z-(--layer-raised) m-auto h-fit'
      : 'fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)]',
  );
  return (
    <>
      <OverlayBackdrop
        data-entry={entry.mode}
        viewport={!inline}
        className={cn(BACKDROP_INSTANT_CLASS, inline ? 'pointer-events-none absolute' : 'fixed')}
      />
      <Part
        data-name="overlay-content"
        {...props}
        ref={setRef}
        inline={inline}
        keepMounted={keepMounted}
        onBlur={(event) => {
          props.onBlur?.(event);
          const panel = event.currentTarget;
          const next = event.relatedTarget;
          if (
            !focusDismiss ||
            event.defaultPrevented ||
            !next ||
            panel.contains(next) ||
            panel.hasAttribute('data-nested-open')
          )
            return;
          // Let the focus event finish before requesting a close, without disturbing outside focus.
          queueMicrotask(() => {
            if (focusDismiss.isOpen() && !panel.contains(panel.ownerDocument.activeElement)) {
              focusDismiss.close();
            }
          });
        }}
        data-role={role}
        render={
          role === 'alertdialog' && !nativeAlert
            ? typeof render === 'function'
              ? (attrs, state) => render({ ...attrs, role: 'alertdialog' }, state)
              : React.isValidElement<{ role?: string }>(render)
                ? React.cloneElement(render, { role: 'alertdialog' })
                : (attrs) => React.createElement('div', { ...attrs, role: 'alertdialog' })
            : render
        }
        data-animation-engine={entry.engine}
        data-entry={entry.mode}
        className={
          typeof className === 'function'
            ? (state) => cn(panel, className(state))
            : cn(panel, className)
        }
        style={withMotionStyle(entry.motionStyle, props.style)}
      >
        {(state) => (
          <>
            {typeof children === 'function' ? children(state) : children}
            {(showCloseButton ?? role === 'dialog') && (
              <OverlayClose className={CORNER_CLOSE_CLASS}>
                <AppIcon name="x" />
                <span className="sr-only">{t('settings.chrome.close')}</span>
              </OverlayClose>
            )}
          </>
        )}
      </Part>
    </>
  );
}

function OverlayHeader({ className, children, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="overlay-header"
      className={cn('flex flex-col gap-2 text-center sm:text-left', className)}
      {...props}
    >
      {children}
    </div>
  );
}

function OverlayFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="overlay-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    >
      {children}
      {showCloseButton && (
        <OverlayClose render={<Button variant="outline" />}>
          {t('settings.chrome.close')}
        </OverlayClose>
      )}
    </div>
  );
}

const TITLE_CLASS =
  'text-lg leading-(--title-leading) font-semibold tracking-(--title-tracking) text-balance';
const DESCRIPTION_CLASS = 'text-sm text-pretty text-muted-foreground';

function OverlayTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogTitle>) {
  const isStatic = React.useContext(OverlayStaticContext);
  const Part = React.useContext(OverlayNativeAlertContext)
    ? AlertPrimitive.AlertDialogTitle
    : DialogPrimitive.DialogTitle;
  if (isStatic) {
    return (
      <h2
        data-slot="dialog-title"
        data-name={(props as { 'data-name'?: string })['data-name'] ?? 'overlay-title'}
        className={cn(TITLE_CLASS, typeof className === 'string' ? className : undefined)}
      >
        {props.children as React.ReactNode}
      </h2>
    );
  }
  return <Part data-name="overlay-title" className={cn(TITLE_CLASS, className)} {...props} />;
}

function OverlayDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogDescription>) {
  const isStatic = React.useContext(OverlayStaticContext);
  const Part = React.useContext(OverlayNativeAlertContext)
    ? AlertPrimitive.AlertDialogDescription
    : DialogPrimitive.DialogDescription;
  if (isStatic) {
    return (
      <p
        data-slot="dialog-description"
        data-name={(props as { 'data-name'?: string })['data-name'] ?? 'overlay-description'}
        className={cn(DESCRIPTION_CLASS, typeof className === 'string' ? className : undefined)}
      >
        {props.children as React.ReactNode}
      </p>
    );
  }
  return (
    <Part data-name="overlay-description" className={cn(DESCRIPTION_CLASS, className)} {...props} />
  );
}

export {
  Overlay,
  OverlayTrigger,
  OverlayClose,
  OverlayBackdrop,
  OverlayContent,
  OverlayHeader,
  OverlayFooter,
  OverlayTitle,
  OverlayDescription,
  OverlayStaticFrame,
  type OverlayProps,
};
