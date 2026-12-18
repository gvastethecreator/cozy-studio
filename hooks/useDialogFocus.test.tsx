/** @vitest-environment jsdom */
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import React, { useState } from 'react';
import { useDialogFocus, useDialogPortalHost } from './useDialogFocus';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function installFrames() {
  let next = 1;
  const pending = new Map<number, FrameRequestCallback>();
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((callback: FrameRequestCallback) => {
      const id = next++;
      pending.set(id, callback);
      return id;
    }),
  );
  vi.stubGlobal(
    'cancelAnimationFrame',
    vi.fn((id: number) => {
      pending.delete(id);
    }),
  );
  return {
    flush() {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(16);
    },
  };
}

function ProbeDialog({
  label,
  onClose,
  returnFocus,
  initialFocus,
  children,
}: {
  label: string;
  onClose: () => void;
  returnFocus?: string;
  initialFocus?: string;
  children?: React.ReactNode;
}) {
  const ref = useDialogFocus<HTMLDialogElement>(true, onClose, returnFocus, initialFocus);
  return (
    <dialog ref={ref} data-probe={label} aria-modal="true">
      <button type="button">inside-{label}</button>
      {children}
    </dialog>
  );
}

function Host() {
  const host = useDialogPortalHost();
  return <output data-testid="host">{host?.getAttribute('data-probe') ?? 'none'}</output>;
}

it('keeps the nested dialog on top when the parent re-renders with new selectors', () => {
  function Tree() {
    const [selector, setSelector] = useState('button');
    const [childOpen, setChildOpen] = useState(false);
    (window as unknown as { probe: object }).probe = { setSelector, setChildOpen };
    return (
      <>
        <Host />
        <ProbeDialog label="parent" onClose={() => {}} initialFocus={selector}>
          {childOpen ? <ProbeDialog label="child" onClose={() => setChildOpen(false)} /> : null}
        </ProbeDialog>
      </>
    );
  }
  const { getByTestId, getByText } = render(<Tree />);
  const { setChildOpen, setSelector } = (window as unknown as { probe: never }).probe as {
    setChildOpen: (next: boolean) => void;
    setSelector: (next: string) => void;
  };
  act(() => setChildOpen(true));
  expect(getByTestId('host').textContent).toBe('child');
  // A newer selector prop must not close the parent or move it above its own child.
  const parent = getByText('inside-parent').closest('dialog')!;
  act(() => setSelector('input'));
  expect(getByTestId('host').textContent).toBe('child');
  expect(parent.open).toBe(true);
  act(() => setChildOpen(false));
  expect(getByTestId('host').textContent).toBe('parent');
});

it('registers and unregisters nested dialogs in order', () => {
  function Tree() {
    const [a, setA] = useState(false);
    const [b, setB] = useState(false);
    (window as unknown as { probe2: object }).probe2 = { setA, setB };
    return (
      <>
        <Host />
        {a ? <ProbeDialog label="A" onClose={() => setA(false)} /> : null}
        {b ? <ProbeDialog label="B" onClose={() => setB(false)} /> : null}
      </>
    );
  }
  const { getByTestId } = render(<Tree />);
  const { setA, setB } = (window as unknown as { probe2: never }).probe2 as {
    setA: (next: boolean) => void;
    setB: (next: boolean) => void;
  };
  act(() => setA(true));
  expect(getByTestId('host').textContent).toBe('A');
  act(() => setB(true));
  expect(getByTestId('host').textContent).toBe('B');
  act(() => setB(false));
  expect(getByTestId('host').textContent).toBe('A');
  act(() => setA(false));
  expect(getByTestId('host').textContent).toBe('none');
  expect(document.body.style.overflow).toBe('');
});

it('restores focus to a connected opener when the dialog unmounts', () => {
  const frames = installFrames();
  function Tree() {
    const [mounted, setMounted] = useState(false);
    (window as unknown as { probe3: object }).probe3 = { setMounted };
    return (
      <>
        <button type="button">opener</button>
        {mounted ? <ProbeDialog label="leaving" onClose={() => {}} initialFocus="button" /> : null}
      </>
    );
  }
  const { getByText } = render(<Tree />);
  const opener = getByText('opener');
  opener.focus();
  const { setMounted } = (window as unknown as { probe3: never }).probe3 as {
    setMounted: (next: boolean) => void;
  };
  act(() => setMounted(true));
  getByText('inside-leaving').focus();
  expect(document.activeElement?.textContent).toBe('inside-leaving');
  act(() => setMounted(false));
  frames.flush();
  expect(document.activeElement).toBe(opener);
});

it('does not use a stale restore target after the opener and dialog unmount', () => {
  const frames = installFrames();
  function Tree() {
    const [phase, setPhase] = useState<'closed' | 'open' | 'replacement'>('closed');
    (window as unknown as { probe4: object }).probe4 = { setPhase };
    return (
      <>
        {phase === 'replacement' ? (
          <button key="replacement" type="button" className="restore-target">
            replacement
          </button>
        ) : (
          <button key="opener" type="button" className="restore-target">
            opener
          </button>
        )}
        {phase === 'open' ? (
          <ProbeDialog
            label="leaving"
            onClose={() => {}}
            returnFocus=".restore-target"
            initialFocus="button"
          />
        ) : null}
      </>
    );
  }
  const { getByText } = render(<Tree />);
  getByText('opener').focus();
  const { setPhase } = (window as unknown as { probe4: never }).probe4 as {
    setPhase: (next: 'closed' | 'open' | 'replacement') => void;
  };
  act(() => setPhase('open'));
  getByText('inside-leaving').focus();
  act(() => setPhase('replacement'));
  frames.flush();
  expect(document.activeElement).toBe(document.body);
});

it('returns focus to the control that opened a nested dialog', () => {
  const frames = installFrames();
  function Tree() {
    const [childOpen, setChildOpen] = useState(false);
    (window as unknown as { probe5: object }).probe5 = { setChildOpen };
    return (
      <ProbeDialog label="parent" onClose={() => {}} initialFocus="button">
        <button type="button">open-child</button>
        {childOpen ? (
          <ProbeDialog label="child" onClose={() => setChildOpen(false)} initialFocus="button" />
        ) : null}
      </ProbeDialog>
    );
  }
  const { getByText } = render(<Tree />);
  const opener = getByText('open-child');
  opener.focus();
  const { setChildOpen } = (window as unknown as { probe5: never }).probe5 as {
    setChildOpen: (next: boolean) => void;
  };
  act(() => setChildOpen(true));
  getByText('inside-child').focus();
  expect(document.activeElement?.textContent).toBe('inside-child');
  act(() => setChildOpen(false));
  frames.flush();
  expect(document.activeElement).toBe(opener);
});

it('contains Escape in the modal but lets a nested dialog layer own it', () => {
  const seen: string[] = [];
  const listener = () => seen.push('document');
  document.addEventListener('keydown', listener);
  try {
    const { getByText, getByTestId } = render(
      <ProbeDialog label="parent" onClose={() => {}}>
        <div data-testid="nested-layer" aria-modal="true" data-open>
          <button type="button">inside-nested-layer</button>
        </div>
      </ProbeDialog>,
    );
    getByText('inside-parent').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(seen).toEqual([]);
    getByText('inside-nested-layer').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(seen).toEqual(['document']);
    expect(getByTestId('nested-layer')).toBeTruthy();
  } finally {
    document.removeEventListener('keydown', listener);
  }
});
