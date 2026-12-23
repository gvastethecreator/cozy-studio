/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CommandCenterProviderProjection } from '../../lib/commandCenterProjection';
// Load the real lazy chunk outside the interaction clock.
import './ProviderQuickSwitchMenu';
import { ProviderQuickSwitch } from './ProviderQuickSwitch';
import { takeRequestedStudioSettingsDomain } from '../../lib/studioSettingsDomains';

afterEach(cleanup);

const CODEX: CommandCenterProviderProjection = {
  id: 'codex',
  label: 'Codex app-server',
  shortLabel: 'Codex',
  toolbarLabel: 'Codex',
  status: 'active',
  tone: 'success',
  tooltip: 'Ready',
  canExecute: true,
  statusDetail: 'Ready',
};

const GROK: CommandCenterProviderProjection = {
  id: 'grok',
  label: 'Grok Imagine',
  shortLabel: 'Grok',
  toolbarLabel: 'Grok',
  status: 'active',
  tone: 'success',
  tooltip: 'Ready',
  canExecute: true,
  statusDetail: 'Ready',
};

const GOOGLE: CommandCenterProviderProjection = {
  ...GROK,
  id: 'google',
  label: 'Google Gemini',
  shortLabel: 'Google',
  toolbarLabel: 'Google',
  status: 'not_configured',
  canExecute: false,
  statusDetail: 'Not set up',
};

describe('ProviderQuickSwitch', () => {
  it('selects another provider from the menu', async () => {
    const onSelectProvider = vi.fn();
    const onOpenSettings = vi.fn();
    render(
      <ProviderQuickSwitch
        provider={CODEX}
        providerOptions={[GOOGLE, CODEX, GROK]}
        isProviderSaving={false}
        onSelectProvider={onSelectProvider}
        onOpenSettings={onOpenSettings}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /change provider/i }));
    fireEvent.click(await screen.findByRole('button', { name: /grok imagine/i }));
    expect(onSelectProvider).toHaveBeenCalledWith('grok');
    fireEvent.click(screen.getByRole('button', { name: /change provider/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Change default in Settings' }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
    expect(takeRequestedStudioSettingsDomain()).toMatchObject({
      section: 'providers',
      row: 'defaultProvider',
    });
    // A provider that cannot run yet comes last and leads to its setup instead of being chosen.
    fireEvent.click(screen.getByRole('button', { name: /change provider/i }));
    fireEvent.click(screen.getByRole('button', { name: /^connect google/i }));
    expect(onSelectProvider).toHaveBeenCalledOnce();
    expect(takeRequestedStudioSettingsDomain()).toMatchObject({ row: 'accounts' });
  });
});
