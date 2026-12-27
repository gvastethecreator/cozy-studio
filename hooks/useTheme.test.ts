/** @vitest-environment jsdom */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Logo from '../components/Logo';

import {
  ACCENT_PALETTES,
  ThemeProvider,
  accentOnColor,
  applyAccentPaletteToDocument,
  rgbTripletToHex,
} from './useTheme';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-appearance');
  document.documentElement.style.colorScheme = '';
});

describe('accent palettes', () => {
  it('starts with violet and maps 500 onto customUI semantic accent tokens', () => {
    expect(ACCENT_PALETTES[0].name).toBe('Violet');
    expect(ACCENT_PALETTES[0].colors[500]).toBe('139 108 255');
    applyAccentPaletteToDocument(ACCENT_PALETTES[0]);
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#8b6cff');
    expect(document.documentElement.style.getPropertyValue('--brand')).toBe('#8b6cff');
    expect(document.documentElement.style.getPropertyValue('--ring')).toBe('#8b6cff');
    expect(document.documentElement.style.getPropertyValue('--signal')).toBe('#8b6cff');
    expect(document.documentElement.style.getPropertyValue('--accent-500')).toBe('139 108 255');
    expect(document.documentElement.style.getPropertyValue('--primary-foreground')).toBe(
      accentOnColor('139 108 255'),
    );
  });

  it('cycles every accent from the logo, wraps, and restores the selected color', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const app = () => React.createElement(ThemeProvider, null, React.createElement(Logo));
    const view = render(app());
    const logo = screen.getByRole('button', { name: /Cozy Studio.*Violet/ });
    expect(ACCENT_PALETTES.map(({ name }) => name)).toEqual([
      'Violet',
      'Apricot',
      'Stone',
      'Rose',
      'Orange',
      'Amber',
      'Green',
      'Cyan',
      'Blue',
    ]);
    for (const palette of [...ACCENT_PALETTES.slice(1), ACCENT_PALETTES[0]]) {
      fireEvent.click(logo);
      expect(logo.getAttribute('aria-label')).toContain(`current: ${palette.name}`);
      expect(document.documentElement.style.getPropertyValue('--primary')).toBe(
        rgbTripletToHex(palette.colors[500]),
      );
      expect(document.documentElement.style.getPropertyValue('--brand')).toBe(
        rgbTripletToHex(palette.colors[500]),
      );
      for (const [shade, rgb] of Object.entries(palette.colors)) {
        expect(document.documentElement.style.getPropertyValue(`--accent-${shade}`)).toBe(rgb);
      }
    }
    fireEvent.click(logo);
    view.unmount();
    render(app());
    expect(screen.getByRole('button', { name: /Cozy Studio.*Apricot/ })).toBeTruthy();
  });

  it('opens a fresh Studio in Warm Paper at 18 px and moves only the old 16 px default', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    window.localStorage.setItem('cozy-studio-font-size', '16');
    const app = () => React.createElement(ThemeProvider, null, React.createElement(Logo));
    const view = render(app());
    const root = document.documentElement;
    expect(root.dataset.surfaceTheme).toBe('warm-paper');
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.getPropertyValue('--surface-page')).toMatch(/ 85\.0\)$/);
    expect(root.style.getPropertyValue('--app-font-size')).toBe('18px');
    expect(
      JSON.parse(window.localStorage.getItem('cozy-studio-theme-boot-3') ?? '{}'),
    ).toMatchObject({ appearance: 'light', theme: 'warm-paper' });
    const key = 'cozy-studio-appearance';
    window.localStorage.setItem(key, '"dark"');
    fireEvent(window, new StorageEvent('storage', { key, storageArea: window.localStorage }));
    expect(root.classList.contains('dark')).toBe(true);
    view.unmount();
    // A size the person chose stays, and the migration runs once.
    window.localStorage.setItem('cozy-studio-font-size', '16');
    render(app());
    expect(root.style.getPropertyValue('--app-font-size')).toBe('16px');
  });
});
