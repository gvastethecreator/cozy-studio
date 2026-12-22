/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CodeExtensionListItem } from '../../packages/shared/src/extensionApi/api';
import {
  disableCodeExtension,
  enableCodeExtension,
  listCodeExtensions,
} from '../../services/studio-api/codeExtensions';
import { CodeExtensionsPanel } from './CodeExtensionsPanel';

vi.mock('../../services/studio-api/codeExtensions', async (original) => ({
  ...(await original<typeof import('../../services/studio-api/codeExtensions')>()),
  listCodeExtensions: vi.fn(),
  enableCodeExtension: vi.fn(),
  disableCodeExtension: vi.fn(),
}));
vi.mock('../../services/studio-api/extensions', async (original) => ({
  ...(await original<typeof import('../../services/studio-api/extensions')>()),
  listAvailableExtensions: vi.fn(async () => ({ tokenConfigured: false, sources: [] })),
}));
vi.mock('../../services/studio-api/providers', async (original) => ({
  ...(await original<typeof import('../../services/studio-api/providers')>()),
  getProviderSecretStatus: vi.fn(async () => ({ secrets: [] })),
}));

afterEach(cleanup);

function extension(over: Partial<CodeExtensionListItem>): CodeExtensionListItem {
  return {
    id: 'example.tool',
    title: 'Example Tool',
    description: null,
    publisher: 'example',
    version: '1.0.0',
    origin: 'installed',
    official: false,
    sourceLabel: 'example',
    state: 'disabled',
    reason: null,
    process: 'none',
    lastError: null,
    permissions: ['storage'],
    newPermissions: [],
    hasServer: false,
    hasRuntime: false,
    comfyLauncher: false,
    ui: null,
    rail: null,
    libraryActions: [],
    imageNames: null,
    tools: [],
    workflows: [],
    dataBytes: 0,
    ...over,
  };
}

it('moves the switch only after the user accepts, and keeps it off when anything goes wrong', async () => {
  const review = (approvalId: string) => ({
    status: 'review' as const,
    approvalId,
    providers: [],
  });
  const tool = extension({});
  const provider = extension({
    id: 'example.provider',
    title: 'Example Provider',
    official: true,
    permissions: ['providers.contribute'],
    providerReview: review('one'),
  });
  const broken = extension({
    id: 'example.broken',
    title: 'Broken Provider',
    permissions: ['providers.contribute'],
    providerReview: { status: 'invalid' },
    state: 'blocked',
  });
  let server = [tool, provider, broken];
  vi.mocked(listCodeExtensions).mockImplementation(async () => ({
    apiVersion: '1.0.0',
    extensions: server,
    keptData: [],
    invalid: [],
  }));
  render(<CodeExtensionsPanel />);
  const toggle = (name: string) => screen.findByRole('switch', { name: `Turn ${name} on or off` });
  const isOn = async (name: string) => (await toggle(name)).getAttribute('aria-checked') === 'true';

  // An invalid provider stays off, disabled, with its reason in the row.
  const row = (await toggle('Broken Provider')).closest('article')!;
  expect(await isOn('Broken Provider')).toBe(false);
  expect((await toggle('Broken Provider')).matches(':disabled,[aria-disabled="true"]')).toBe(true);
  expect(within(row).getByText(/provider description is missing or invalid/)).toBeTruthy();

  // Cancel.
  fireEvent.click(await toggle('Example Tool'));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(enableCodeExtension).not.toHaveBeenCalled();
  expect(await isOn('Example Tool')).toBe(false);

  // A failed enable keeps the reason in the dialog.
  vi.mocked(enableCodeExtension).mockRejectedValueOnce(new Error('It changed. Review it again.'));
  fireEvent.click(await toggle('Example Tool'));
  let dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on' }));
  expect(await within(dialog).findByText('It changed. Review it again.')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await isOn('Example Tool')).toBe(false);

  // An outdated provider review closes and asks again.
  vi.mocked(enableCodeExtension).mockImplementationOnce(async () => {
    server = [tool, { ...provider, providerReview: review('two') }, broken];
    throw new Error('stale');
  });
  fireEvent.click(await toggle('Example Provider'));
  dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on' }));
  expect(await screen.findByText(/Approval unconfirmed/)).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await isOn('Example Provider')).toBe(false);

  // Accept: only then the switch moves.
  vi.mocked(enableCodeExtension).mockImplementationOnce(async () => {
    server = [{ ...tool, state: 'enabled' }, provider, broken];
    return server[0]!;
  });
  fireEvent.click(await toggle('Example Tool'));
  dialog = await screen.findByRole('dialog');
  expect(await isOn('Example Tool')).toBe(false);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on' }));
  await waitFor(async () => expect(await isOn('Example Tool')).toBe(true));
  expect(disableCodeExtension).not.toHaveBeenCalled();
});
