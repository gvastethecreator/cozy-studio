// jsdom has no layout engine or top layer. Keep API shims here; browser checks
// cover real resizing, focus, inertness, and modal stacking.
if (typeof HTMLDialogElement !== 'undefined') {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
}

if (typeof window !== 'undefined' && typeof ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

if (typeof window !== 'undefined') {
  // findBy* waits 1 s by default. Lazy chunks and renders can pass that on a loaded machine;
  // 3 s stays under the 5 s test timeout, so a missing element still fails.
  const { configure } = await import('@testing-library/react');
  configure({ asyncUtilTimeout: 3000 });
}

// UI SDK presence and top-layer primitives require browser APIs that jsdom does not implement.
// Real focus, animation and placement still belong to the browser evidence.
if (typeof document !== 'undefined' && typeof HTMLElement !== 'undefined') {
  HTMLElement.prototype.showPopover = function () {};
  HTMLElement.prototype.hidePopover = function () {};
  Element.prototype.getAnimations = () => [];
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.checkVisibility = () => true;
  document.elementFromPoint = () => null;
  document.elementsFromPoint = () => [];
  document.head.append(
    Object.assign(document.createElement('style'), {
      textContent: '[popover]:not([hidden]) { display: block !important }',
    }),
  );
}
