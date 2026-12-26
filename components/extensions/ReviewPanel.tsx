import React, { createContext, useContext, useRef } from 'react';
import { DialogContent } from '@/components/ui/dialog';

const ReviewTarget = createContext<(() => HTMLElement | null) | undefined>(undefined);
const controls = 'button, input:not([type="hidden"]), textarea, select, a[href], [tabindex="0"]';

function available(control: HTMLElement) {
  return (
    control.isConnected &&
    !control.matches(':disabled, [aria-disabled="true"]') &&
    !control.closest('[hidden], [inert]') &&
    control.checkVisibility?.() !== false
  );
}

function nearest(row: HTMLElement, trigger: HTMLElement): HTMLElement | undefined {
  const items = Array.from(row.querySelectorAll<HTMLElement>(controls));
  const index = items.indexOf(trigger);
  if (index < 0) return items.find(available);
  for (let distance = 1; distance < items.length; distance++) {
    const next = items[index + distance];
    const previous = items[index - distance];
    if (next && available(next)) return next;
    if (previous && available(previous)) return previous;
  }
}

// Reviews open after an async request. The initiating action may already be disabled by then.
// React capture also sees workflow actions portalled into the Create tools panel.
export function ReviewPanel(props: React.ComponentProps<'div'>) {
  const origin = useRef<(() => HTMLElement | null) | undefined>(undefined);
  function remember(event: React.MouseEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('[data-extension-review]')) return;
    const trigger = target.closest<HTMLElement>(controls);
    if (!trigger) return;
    const panel =
      trigger.closest<HTMLElement>(
        'aside, [role="region"], [data-extension-view], [data-extension-workflow]',
      ) ?? event.currentTarget;
    const parent = trigger.parentElement;
    origin.current = () => {
      if (available(trigger)) return trigger;
      // The action may stay disabled until the extension handles the review promise.
      // Keep focus in the panel meanwhile, without overriding a later user action.
      let neighbor: HTMLElement | undefined;
      let row = parent && panel.contains(parent) ? parent : panel;
      while (!neighbor) {
        neighbor = nearest(row, trigger);
        if (row === panel || !row.parentElement) break;
        row = row.parentElement;
      }
      if (!neighbor && panel.isConnected) {
        if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
        neighbor = panel;
      }
      if (neighbor && trigger.isConnected && trigger.matches(':disabled, [aria-disabled="true"]')) {
        const observer = new MutationObserver(() => {
          if (!available(trigger)) return;
          observer.disconnect();
          if (document.activeElement === neighbor) trigger.focus();
        });
        observer.observe(trigger, {
          attributes: true,
          attributeFilter: ['disabled', 'aria-disabled'],
        });
        neighbor.addEventListener('blur', () => observer.disconnect(), { once: true });
      }
      return neighbor ?? null;
    };
  }
  return (
    <ReviewTarget.Provider value={() => origin.current?.() ?? null}>
      <div {...props} onClickCapture={remember} />
    </ReviewTarget.Provider>
  );
}

export function ReviewDialogContent(props: React.ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent {...props} data-extension-review="" finalFocus={useContext(ReviewTarget)} />
  );
}
