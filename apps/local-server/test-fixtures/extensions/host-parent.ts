// A stand-in Studio for the extension host test: it enables the fixture extension from a dev
// source, starts its helper and prints the process ids. The test then kills this process hard and
// checks that the child and the helper exit too (the watchdog layer).
import path from 'node:path';
import { createExtensionStore } from '../../src/extensionStore';
import { createExtensionHost } from '../../src/extensions/host/extensionHost';
import { createExtensionTrustStore } from '../../src/extensions/host/trustStore';
import type { ExtensionCatalogBackend } from '../../src/extensions/host/catalogBackend';

const [root] = process.argv.slice(2);
const devDir = path.join(root, 'dev');
const host = createExtensionHost({
  store: createExtensionStore([path.join(root, 'installed'), devDir]),
  installDir: path.join(root, 'installed'),
  dataDir: path.join(root, 'data'),
  settingsDir: path.join(root, 'settings'),
  trust: createExtensionTrustStore(path.join(root, 'trust-parent.json')),
  official: { sources: [], publisher: 'example' },
  catalog: {} as ExtensionCatalogBackend,
  studioVersion: '0.3.0',
  publishEvent: () => undefined,
  subscribeEvents: () => () => undefined,
  log: () => undefined,
});
await host.enable('example.fixture-ext', {
  version: '1.0.0',
  permissions: ['storage', 'catalog.read'],
});
const response = await host.proxy(
  'example.fixture-ext',
  new Request('http://studio.local/api/ext/example.fixture-ext/helper'),
  'helper',
);
const { pid, childPid } = (await response.json()) as { pid: number; childPid: number };
process.stdout.write(`${JSON.stringify({ helperPid: pid, childPid })}\n`);
setInterval(() => {}, 60_000);
