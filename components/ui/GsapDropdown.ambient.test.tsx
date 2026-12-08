/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { GsapDropdown } from './GsapDropdown';
import { AnimationProvider } from '../../lib/animation';

afterEach(cleanup);
afterAll(() => vi.unstubAllGlobals());

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
});

describe('GsapDropdown Workbench Ambient', () => {
  it('anchors a context menu before reveal, retargets, and keeps its closing position', async () => {
    const trigger = document.createElement('button');
    const nextTrigger = document.createElement('button');
    document.body.append(trigger, nextTrigger);
    const width = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        // A body portal in normal flow measures at page width until it is taken out of flow.
        return this.hasAttribute('data-gsap-dropdown') && this.style.position !== 'fixed'
          ? window.innerWidth
          : 200;
      });
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(120);
    const onOpenChange = vi.fn();
    const focus = vi.spyOn(nextTrigger, 'focus');
    try {
      const { rerender } = render(
        <GsapDropdown open portal triggerRef={{ current: trigger }} anchorPoint={{ x: 30, y: 40 }}>
          <button role="menuitem">Action</button>
        </GsapDropdown>,
      );
      expect(screen.getByRole('menu').style.left).toBe('30px');
      expect(screen.getByRole('menu').style.top).toBe('40px');
      rerender(
        <GsapDropdown
          open
          portal
          triggerRef={{ current: trigger }}
          anchorPoint={{ x: window.innerWidth - 10, y: window.innerHeight - 10 }}
        >
          <button role="menuitem">Action</button>
        </GsapDropdown>,
      );
      await waitFor(() =>
        expect(screen.getByRole('menu').style.left).toBe(`${window.innerWidth - 210}px`),
      );
      expect(screen.getByRole('menu').style.top).toBe(`${window.innerHeight - 130}px`);
      const menu = screen.getByRole('menu');
      rerender(
        <GsapDropdown
          open
          portal
          onOpenChange={onOpenChange}
          triggerRef={{ current: nextTrigger }}
          anchorPoint={{ x: 160, y: 90 }}
        >
          <button role="menuitem">Action</button>
        </GsapDropdown>,
      );
      expect(screen.getByRole('menu')).toBe(menu);
      expect(menu.style.left).toBe('160px');
      expect(menu.style.top).toBe('90px');
      fireEvent.keyDown(menu, { key: 'Escape' });
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      rerender(
        <GsapDropdown open={false} portal triggerRef={{ current: trigger }} anchorPoint={null}>
          <button role="menuitem">Action</button>
        </GsapDropdown>,
      );
      expect(menu.style.left).toBe('160px');
      expect(menu.style.top).toBe('90px');
      expect(menu.getAttribute('data-state')).toBe('closed');
    } finally {
      width.mockRestore();
      height.mockRestore();
      focus.mockRestore();
      trigger.remove();
      nextTrigger.remove();
    }
  });

  it('portals out of non-modal dialogs and keeps the parent open while a nested menu is used', () => {
    function NestedMenus() {
      const parentTrigger = useRef<HTMLButtonElement>(null);
      const childTrigger = useRef<HTMLButtonElement>(null);
      const [parentOpen, setParentOpen] = useState(true);
      const [childOpen, setChildOpen] = useState(false);
      return (
        <dialog open>
          <button ref={parentTrigger}>Workspaces</button>
          <GsapDropdown
            id="parent-menu"
            open={parentOpen}
            onOpenChange={setParentOpen}
            triggerRef={parentTrigger}
            aria-label="Parent"
          >
            <button ref={childTrigger} onClick={() => setChildOpen(true)}>
              More
            </button>
            <GsapDropdown
              open={childOpen}
              onOpenChange={setChildOpen}
              triggerRef={childTrigger}
              portal
              aria-label="Child"
            >
              <button role="menuitem">Delete</button>
            </GsapDropdown>
          </GsapDropdown>
        </dialog>
      );
    }
    render(<NestedMenus />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menu', { name: 'Child' }).parentElement).toBe(document.body);
    fireEvent.pointerDown(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(screen.getByRole('menu', { name: 'Parent' }).dataset.state).toBe('open');
    expect(screen.getByRole('menu', { name: 'Child' }).dataset.state).toBe('open');
    fireEvent.pointerDown(document.body);
    expect(document.getElementById('parent-menu')?.dataset.state).toBe('closed');
  });

  it('focuses a dialog field after opening and restores the trigger on Escape', async () => {
    function DisplayOptions() {
      const triggerRef = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(false);
      return (
        <>
          <button ref={triggerRef} onClick={() => setOpen(true)}>
            Display options
          </button>
          <GsapDropdown
            open={open}
            onOpenChange={setOpen}
            triggerRef={triggerRef}
            role="dialog"
            portal
          >
            <select aria-label="Sort">
              <option>Source</option>
            </select>
          </GsapDropdown>
        </>
      );
    }
    render(<DisplayOptions />);
    const trigger = screen.getByRole('button', { name: 'Display options' });
    fireEvent.click(trigger);
    const field = screen.getByRole('combobox', { name: 'Sort' });
    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps Carbon scope and makes a closing menu inert until it reopens', async () => {
    const { container, rerender } = render(
      <GsapDropdown open onOpenChange={() => undefined}>
        Item
      </GsapDropdown>,
    );
    const menu = container.querySelector('[data-gsap-dropdown]');
    expect(menu?.className).toContain('wb-ambient');
    expect(menu?.className).toContain('wbp-system');
    expect(menu?.className).toContain('studio-popover');
    expect(menu?.getAttribute('data-theme')).toBe('carbon');
    expect(menu?.getAttribute('data-density')).toBe('comfortable');
    expect(menu?.getAttribute('data-wbp-density')).toBe('comfortable');
    rerender(<GsapDropdown open={false}>Item</GsapDropdown>);
    expect(menu?.hasAttribute('inert')).toBe(true);
    expect(menu?.getAttribute('aria-hidden')).toBe('true');
    rerender(<GsapDropdown open>Item</GsapDropdown>);
    expect(menu?.getAttribute('data-state')).toBe('open');
    expect(menu?.getAttribute('data-animation-engine')).toBe('css');
    expect(menu?.hasAttribute('inert')).toBe(false);
    expect(container.querySelector('[data-gsap-dropdown]')).toBe(menu);

    document.documentElement.dataset.motion = 'reduced';
    try {
      // Reduced motion keeps a short fade with no travel or scale, then unmounts.
      rerender(<GsapDropdown open={false}>Item</GsapDropdown>);
      await waitFor(() => expect(container.querySelector('[data-gsap-dropdown]')).toBeNull());
      rerender(
        <AnimationProvider motion="still">
          <GsapDropdown open>Item</GsapDropdown>
        </AnimationProvider>,
      );
      const reopened = container.querySelector('[data-gsap-dropdown]') as HTMLElement;
      expect(reopened.style.transform).not.toMatch(/scale\(0\.|translate\(0px, -?[1-9]/);
      expect(reopened.getAttribute('data-reduced-motion')).toBe('true');
      expect(reopened.getAttribute('data-state')).toBe('open');
    } finally {
      delete document.documentElement.dataset.motion;
    }
  });

  it('keeps keyboard focus in the options, then returns it when the menu closes', async () => {
    function Menu() {
      const triggerRef = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(false);
      return (
        <div style={{ clipPath: 'inset(0)' }}>
          <button ref={triggerRef} aria-expanded={open} onClick={() => setOpen(!open)}>
            Choose format
          </button>
          <GsapDropdown
            open={open}
            onOpenChange={setOpen}
            triggerRef={triggerRef}
            role="listbox"
            portal
          >
            <button role="option" aria-selected={false}>
              Square
            </button>
            <button role="option" aria-selected={true}>
              Portrait
            </button>
            <button role="option" aria-selected={false} onClick={() => setOpen(false)}>
              Landscape
            </button>
          </GsapDropdown>
        </div>
      );
    }
    const { container } = render(<Menu />);
    const trigger = screen.getByRole('button', { name: 'Choose format' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(trigger);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Portrait' })),
    );
    expect(container.contains(screen.getByRole('listbox'))).toBe(false);
    expect(screen.getByRole('listbox').parentElement).toBe(document.body);
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Landscape' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Square' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Portrait' })),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Landscape' }));
    expect(document.activeElement).toBe(trigger);
    fireEvent.pointerDown(trigger);
    fireEvent.click(trigger);
    const lastOption = await screen.findByRole('option', { name: 'Landscape' });
    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(lastOption);
    fireEvent.pointerDown(document.body);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});
