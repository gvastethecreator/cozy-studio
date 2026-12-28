// Extension host (ADR 0016) against the synthetic fixture extension: trust gate, proxy (binary,
// streaming, bodies), permission refusal, dev-source reload without re-approval, hash pinning of
// installed files, the restart budget, and process cleanup when the parent Studio dies. Workflow
// extensions (ADR 0019) against the synthetic fixture workflow: listing, buildSpec over IPC, the
// spec checks, reserved ids and one owner per recipe id. API 1.5.0 against the synthetic fixture
// prompts extension: its wildcard lists and helpers in the indexes, read back through ctx. API 1.6.0
// against the synthetic fixture launcher and a fake install folder: what `ctx.comfy` refuses (a path
// outside the install, an argument outside the allowlist, a server it did not start) and the stop
// when the extension is turned off.
import { afterAll, beforeAll, describe, expect, test, setSystemTime } from 'bun:test';
import { Database } from 'bun:sqlite';
import { createAnalysisJobIntake } from '../../analysisJobIntake';
import { executeChatgptAnalysis } from '../../../../../packages/analysis/chatgptVisual';
import { UNKNOWN_CHATGPT_USAGE } from '../../../../../packages/shared/src/chatgptUsage';
import { migrateDatabase } from '../../db/migrations';
import {
  createJob,
  getJob,
  listRunJobs,
  updateJobFinalization,
  updateJobStatus,
} from '../../db/jobs';
import { createJobBatch, findAcceptedJobBatch } from '../../db/jobBatches';
import { registerCatalogImage } from '../../catalog';
import { createMcpRoutes } from '../../mcpRoutes';
import { createDefaultEditableStudioSettings } from '../../../../../packages/shared/src/studioSettings';
import { createWorkflowOutputCapture } from './workflowOutputCapture';
import { createExtensionHostRoutes } from './routes';
import type { RunActionServices } from './workflowActions';
import { createPersistentJobIntake } from '../../persistentJobIntake';
import { createWorkflowRunReconciler } from '../../workflowRunReconciler';
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  applyWorkflowContribution,
  checkWorkflowContribution,
  checkWorkflowParams,
} from '../../../../../packages/shared/src/extensionApi/workflows';
import { buildFixtureCubeGlb } from '../../models/fixtureGlb';
import { createGenerationTaskSpec } from '../../../../../packages/shared/src/generationContracts';
import { createExtensionStore } from '../../extensionStore';
import { createHelperIndex } from '../../helpers/index';
import { createExtensionHelperReader } from '../../helpers/sources';
import { createExtensionWildcardReader } from '../../wildcards/extensionLists';
import { createWildcardIndex } from '../../wildcards/index';
import type { ComfyInstallCandidate } from '../../../../../packages/shared/src/outputSources';
import type { ExtensionCatalogBackend } from './catalogBackend';
import { createComfyLauncher, type ComfyLauncher } from './comfyLauncher';
import {
  createExtensionHost,
  type ExtensionHost,
  type ExtensionHostOptions,
  type ExtensionPromptBackends,
} from './extensionHost';
import { createExtensionPromptBackends } from './promptBackends';
import { createExtensionSupervisor, ExtensionHostError } from './supervisor';
import { createCredentialBroker } from './credentialBroker';
import { createExtensionProviderSecrets } from './providerSecrets';
import { createFileSecretBackend, createProviderSecretStore } from '../../providers/secretStore';
import type { ProviderInvocation } from './providerExecution';
import { authoringSharp } from '../../sharpAuthoringAdapter';
import { createExtensionTrustStore } from './trustStore';
import { checkExtensionWorkflowIntake } from './workflowIntake';

const FIXTURE = path.resolve(
  import.meta.dir,
  '../../../test-fixtures/extensions/example.fixture-ext',
);
const WORKFLOW_FIXTURE = path.resolve(
  import.meta.dir,
  '../../../test-fixtures/extensions/example.fixture-workflow',
);
const PROMPTS_FIXTURE = path.resolve(
  import.meta.dir,
  '../../../test-fixtures/extensions/example.fixture-prompts',
);
const LAUNCHER_FIXTURE = path.resolve(
  import.meta.dir,
  '../../../test-fixtures/extensions/example.fixture-launcher',
);
const ID = 'example.fixture-ext';
const APPROVAL = { version: '1.0.0', permissions: ['storage', 'catalog.read'] };

let catalogReads = 0;
const catalog = {
  source: (id: string) => ({
    catalogImageId: id,
    prompt: 'A lake',
    recipeId: 'example',
    aspectRatio: '1:1',
    styleNames: ['Example'],
  }),
  workspaces: () => {
    catalogReads += 1;
    return [{ id: 'default', name: 'Default' }];
  },
} as unknown as ExtensionCatalogBackend;

/** The HTTP status an ExtensionHostError carries; 0 when the call succeeds. */
async function refusedWith(call: Promise<unknown>) {
  try {
    await call;
    return 0;
  } catch (error) {
    return (error as { status?: number }).status ?? -1;
  }
}

let root: string;
const hosts: ExtensionHost[] = [];

function makeHost(
  name: string,
  maxRestarts = 3,
  readyTimeoutMs?: number,
  prompts?: () => ExtensionPromptBackends,
  db?: Database,
  runActions?: () => RunActionServices,
  runMigration?: ExtensionHostOptions['runMigration'],
  analysis?: ExtensionHostOptions['analysis'],
) {
  const host = createExtensionHost({
    store: createExtensionStore([path.join(root, name, 'installed'), path.join(root, name, 'dev')]),
    ...(prompts && { prompts }),
    installDir: path.join(root, name, 'installed'),
    dataDir: path.join(root, name, 'data'),
    settingsDir: path.join(root, name, 'settings'),
    trust: createExtensionTrustStore(path.join(root, name, 'trust.json')),
    official: { sources: ['example/official'], publisher: 'example' },
    catalog,
    runActions,
    runMigration,
    analysis,
    ...(db && { listRunJobs: (owner, after) => listRunJobs(owner, after, db) }),
    studioVersion: '0.3.0',
    publishEvent: () => undefined,
    subscribeEvents: () => () => undefined,
    log: () => undefined,
    supervisor: {
      restartWindowMs: 60_000,
      maxRestarts,
      ...(readyTimeoutMs ? { readyTimeoutMs } : {}),
    },
  });
  hosts.push(host);
  return host;
}

const call = (host: ExtensionHost, rest: string, init?: RequestInit) =>
  host.proxy(ID, new Request(`http://studio.local/api/ext/${ID}/${rest}`, init), rest);

const errorCode = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error instanceof ExtensionHostError ? error.code : String(error)),
  );

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'cozy-ext-host-'));
  for (const name of ['dev', 'crash', 'parent'])
    cpSync(FIXTURE, path.join(root, name, 'dev', ID), { recursive: true });
  cpSync(FIXTURE, path.join(root, 'installed', 'installed', ID), { recursive: true });
  cpSync(FIXTURE, path.join(root, 'demote', 'installed', ID), { recursive: true });
});

afterAll(async () => {
  await Promise.all(hosts.map((host) => host.shutdown()));
  rmSync(root, { recursive: true, force: true });
});

describe('extension host', () => {
  test('analysis consumes one approved request, gates credits and cancels the running client', async () => {
    const dir = path.join(root, 'analysis', 'dev', ID);
    cpSync(FIXTURE, dir, { recursive: true });
    const file = path.join(dir, 'extension.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    manifest.code.permissions = ['analysis.run'];
    manifest.code.tools[0].access = 'write';
    manifest.code.tools[0].textRequest = true;
    writeFileSync(file, JSON.stringify(manifest));
    writeFileSync(
      path.join(dir, 'server', 'index.js'),
      `
      export default ctx=>({tools:{async fixture_echo(input){
        const first=await ctx.analysis.requestText(input);
        try { await ctx.analysis.requestText(input); return 'replayed'; }
        catch { return first; }
      }},routes:{async fetch(req){
        const {pathname}=new URL(req.url);
        const id=await req.text();
        try{
          if(pathname==='/list')return Response.json(await ctx.analysis.list());
          if(pathname==='/cancel'){await ctx.analysis.cancel(id);return Response.json(true);}
          return Response.json(await ctx.analysis.run(id));
        }catch(error){return Response.json({code:error.code});}
      }}});
    `,
    );
    const calls: string[] = [];
    let reads = 0;
    const started = Promise.withResolvers<void>();
    const intake = createAnalysisJobIntake({
      list: async () => [],
      async execute(request, signal) {
        calls.push(request.providerId);
        if (request.providerId === 'chatgpt')
          return executeChatgptAnalysis(request, {
            signal,
            timeoutMs: 1000,
            access: {
              signedIn: async () => true,
              usage: async () => {
                reads++;
                return { usage: UNKNOWN_CHATGPT_USAGE, policy: 'ask' };
              },
              respond: async (turn) =>
                JSON.stringify({ original: turn.prompt.includes('original') }),
            },
          });
        started.resolve();
        return new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
        );
      },
    });
    const host = makeHost(
      'analysis',
      3,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      intake,
    );
    await host.enable(ID, { ...APPROVAL, permissions: ['analysis.run'] });
    const input = {
      kind: 'chat',
      providerId: 'chatgpt',
      systemInstruction: 'original',
      outputSchema: { type: 'object' },
    };
    const post = async (action: string, id: string) =>
      (await call(host, action, { method: 'POST', body: id })).json();
    expect(await (await call(host, 'list')).json()).toEqual([]);
    for (const extra of [
      { confirmCredits: true },
      { executable: 'other' },
      { kind: 'analysis' },
      { providerId: 'manual' },
      { timeoutMs: 700000 },
    ]) {
      expect(await errorCode(host.authorizeAnalysis(ID, { ...input, ...extra }))).toBe(
        'invalid_arguments',
      );
    }
    const first = await host.authorizeAnalysis(ID, input);
    input.systemInstruction = 'changed';
    expect(await errorCode(intake.run('example.other', first.id, () => {}))).toBe(
      'permission_denied',
    );
    const blocked = (await post('run', first.id)) as { code: string; confirmationId: string };
    expect(blocked.code).toBe('chatgpt_credits_confirmation_required');
    expect(await post('run', first.id)).toEqual({ code: 'permission_denied' });
    expect(await post('run', blocked.confirmationId)).toEqual({ code: 'permission_denied' });
    const confirmed = await host.authorizeAnalysis(ID, { confirmationId: blocked.confirmationId });
    expect(await post('run', confirmed.id)).toEqual({ ok: true, value: { original: true } });
    expect(reads).toBe(2);
    const next = await host.authorizeAnalysis(ID, { ...input, providerId: 'claude-code' });
    const running = post('run', next.id);
    await started.promise;
    expect(await post('cancel', next.id)).toBe(true);
    expect(await running).toEqual({ ok: false, code: 'cancelled' });
    const unused = await host.authorizeAnalysis(ID, input);
    await host.reload(ID);
    expect(await post('run', unused.id)).toEqual({ code: 'permission_denied' });
    expect(calls).toEqual(['chatgpt', 'chatgpt', 'claude-code']);
    const turn = {
      providerId: 'chatgpt',
      systemInstruction: 'original',
      outputSchema: { type: 'object' },
    };
    const grant = {
      extensionId: ID,
      action: 'analysis.requestText' as const,
      canWrite: () => true,
    };
    expect(await errorCode(host.callTool('fixture_echo', turn))).toBe('permission_denied');
    expect(
      await errorCode(host.callTool('fixture_echo', turn, { ...grant, canWrite: () => false })),
    ).toBe('permission_denied');
    expect(await host.callTool('fixture_echo', turn, grant)).toEqual({
      ok: false,
      code: 'chatgpt_credits_confirmation_required',
    });
    expect(reads).toBe(3);
  });

  test('a dev-source extension stays off until enabled, then proxies and refuses ungranted ctx', async () => {
    const host = makeHost('dev', 3, 3_000);
    const listed = (await host.list()).extensions.find((item) => item.id === ID);
    expect(listed).toMatchObject({ state: 'disabled', origin: 'dev', process: 'stopped' });
    expect(await errorCode(call(host, 'hello'))).toBe('extension_disabled');
    expect(await host.listTools()).toEqual([]);

    await host.enable(ID, APPROVAL);
    expect(await errorCode(host.authorizeAnalysis(ID, {}))).toBe('permission_denied');
    const hello = await (await call(host, 'hello')).json();
    expect(hello).toMatchObject({ id: ID, base: `/api/ext/${ID}` });

    const binary = new Uint8Array(await (await call(host, 'binary')).arrayBuffer());
    expect(binary.length).toBe(256);
    expect(binary[255]).toBe(255);
    expect(await (await call(host, 'stream')).text()).toBe('chunk-0\nchunk-1\nchunk-2\n');
    const body = Uint8Array.from([0, 1, 2, 250, 255]);
    const echoed = await call(host, 'echo', {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/octet-stream' },
    });
    expect(new Uint8Array(await echoed.arrayBuffer())).toEqual(body);

    expect(await (await call(host, 'workspaces')).json()).toEqual({
      workspaces: [{ id: 'default', name: 'Default' }],
    });
    expect(await (await call(host, 'organize-denied')).json()).toMatchObject({
      refused: true,
      code: 'permission_denied',
    });
    expect(await host.callTool('fixture_echo', { message: 'hi' })).toEqual({
      echo: { message: 'hi' },
    });
    for (const [message, status] of [
      ['timeout', 408],
      ['too_large', 413],
    ] as const) {
      expect(
        await host.callTool('fixture_echo', { message }).catch((error: unknown) => error),
      ).toMatchObject({
        reason: message,
        status,
        details: { limit: 10 },
      });
    }
    expect((await host.listTools()).map((tool) => tool.name)).toEqual(['fixture_echo']);
    // Without `library.save` the save dialog's routes are refused.
    expect(
      await refusedWith(
        host.reviewLibrarySave(ID, {
          bytes: new Uint8Array([1]),
          workspaceId: 'default',
          sourceImageId: null,
          title: null,
          relation: null,
        }),
      ),
    ).toBe(403);
    // The start timeout applies only until `ready`: a started child keeps running past it.
    await Bun.sleep(3_500);
    expect((await host.list()).extensions[0]?.process).toBe('running');

    // A dev rebuild reloads without disabling or asking again: no file pinning for dev sources.
    appendFileSync(path.join(root, 'dev', 'dev', ID, 'server', 'index.js'), '\n// rebuilt\n');
    await host.reload(ID);
    expect((await host.list()).extensions[0]?.state).toBe('enabled');
    expect((await call(host, 'hello')).status).toBe(200);

    // Storage and catalog access alone do not grant the host's image processor.
    const roundTrip = async () => (await call(host, 'image-round-trip', { method: 'POST' })).json();
    expect(await roundTrip()).toMatchObject({ refused: true, code: 'permission_denied' });
    const file = path.join(root, 'dev', 'dev', ID, 'extension.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    manifest.code.studioApi = '^1.30.0';
    manifest.code.permissions.push('images.process');
    writeFileSync(file, JSON.stringify(manifest));
    await host.reload(ID);
    expect((await host.list()).extensions[0]).toMatchObject({
      state: 'needs_approval',
      newPermissions: ['images.process'],
    });
    await host.enable(ID, { ...APPROVAL, permissions: manifest.code.permissions });
    expect(await roundTrip()).toEqual({
      width: 1,
      height: 1,
      mimeType: 'image/png',
      rgba: [255, 0, 0, 255],
      analysis: 'image/webp',
      source: {
        catalogImageId: 'sample',
        prompt: 'A lake',
        recipeId: 'example',
        aspectRatio: '1:1',
        styleNames: ['Example'],
      },
    });

    // A reload lets `stop()` finish its work; turning the extension off ends its access at once.
    for (const [stop, reads] of [
      [() => host.reload(ID), 5],
      [() => host.disable(ID), 0],
    ] as const) {
      await call(host, 'linger', { method: 'POST' });
      const before = catalogReads;
      await stop();
      expect(catalogReads - before).toBe(reads);
    }
    expect(await errorCode(call(host, 'hello'))).toBe('extension_disabled');
    expect((await host.list()).extensions[0]?.process).toBe('stopped');
  }, 30_000);

  test('an installed extension keeps only a live approval pinned to its source and files', async () => {
    const host = makeHost('installed');
    const sha = 'a'.repeat(64);
    // An approval without an install record cannot prove where the previous files came from.
    await host.enable(ID, APPROVAL);
    await host.repinAfterInstall(ID, { source: 'local', archiveSha256: sha });
    expect((await host.list()).extensions[0]).toMatchObject({ official: false, state: 'disabled' });
    await host.enable(ID, APPROVAL);
    // The exact same bytes from a different source also need approval.
    const official = { source: 'example/official', archiveSha256: sha };
    await host.repinAfterInstall(ID, official);
    expect((await host.list()).extensions[0]).toMatchObject({ official: true, state: 'disabled' });
    await host.enable(ID, APPROVAL);
    const stale = { ...APPROVAL, version: '0.9.0' };
    expect(await errorCode(host.enable(ID, stale))).toBe('invalid_arguments');
    expect((await host.list()).extensions[0]?.state).toBe('enabled');

    // A second dialog with an outdated version must not undo a disable while the first checks.
    const checking = errorCode(host.enable(ID, APPROVAL));
    const disabling = host.disable(ID);
    const rejected = errorCode(host.enable(ID, stale));
    await disabling;
    expect(await rejected).toBe('invalid_arguments');
    expect(await checking).toBe('extension_disabled');
    expect((await host.list()).extensions[0]?.state).toBe('disabled');
    await host.enable(ID, APPROVAL);
    const update = host.repinAfterInstall(ID, official);
    await host.disable(ID);
    await update;
    expect((await host.list()).extensions[0]?.state).toBe('disabled');
    await host.enable(ID, APPROVAL);
    const entry = path.join(root, 'installed', 'installed', ID, 'ui', 'index.js');
    appendFileSync(entry, '\n// verified update\n');
    await host.repinAfterInstall(ID, { ...official, archiveSha256: 'b'.repeat(64) });
    expect((await host.list()).extensions[0]).toMatchObject({
      state: 'enabled',
      origin: 'installed',
      official: true,
    });
    // A child that starts again must not run files changed after the approval.
    expect((await call(host, 'hello')).status).toBe(200);
    appendFileSync(path.join(root, 'installed', 'installed', ID, 'server', 'index.js'), '\n//\n');
    await call(host, 'crash', { method: 'POST' });
    await Bun.sleep(300);
    expect(await errorCode(call(host, 'hello'))).toBe('extension_disabled');
    expect((await host.list()).extensions[0]?.state).toBe('needs_approval');
    await host.enable(ID, APPROVAL);
    // If only a dev copy remains, it cannot use the installed copy's approval.
    cpSync(FIXTURE, path.join(root, 'fallback', 'dev', ID), { recursive: true });
    cpSync(path.join(root, 'installed', 'trust.json'), path.join(root, 'fallback', 'trust.json'));
    expect((await makeHost('fallback').list()).extensions[0]).toMatchObject({
      origin: 'dev',
      state: 'needs_approval',
    });
    appendFileSync(entry, '\n// changed\n');
    await host.reload(ID);
    expect((await host.list()).extensions[0]).toMatchObject({
      state: 'needs_approval',
      reason: 'its files changed since you enabled it',
      official: false,
    });
    expect(await errorCode(call(host, 'hello'))).toBe('extension_disabled');

    // A provider can change what it asks for without adding a permission or changing version.
    const folder = path.join(root, 'policy', 'installed', ID);
    const trust = createExtensionTrustStore(path.join(root, 'policy', 'trust.json'));
    cpSync(FIXTURE, folder, { recursive: true });
    mkdirSync(path.join(folder, 'providers'));
    const serverEntry = path.join(folder, 'server', 'index.js');
    cpSync(
      path.resolve(
        import.meta.dir,
        '../../../test-fixtures/extensions/example.fixture-provider/server/index.js',
      ),
      serverEntry,
    );
    const permissions: ('providers.contribute' | 'credentials.broker')[] = [
      'providers.contribute',
      'credentials.broker',
    ];
    const id = ID + '/image';
    const manifest = 'providers/image.json';
    const descriptor = {
      id,
      origin: 'extension',
      label: 'Fixture',
      shortLabel: 'Fixture',
      compactLabel: 'Fx',
      facts: {
        maxInputImages: 1,
        maxOutputCount: 1,
        supportsTransparentBackground: false,
        imageSizes: ['1K'],
        controls: ['ratio', 'size'],
        features: ['model_output'],
      },
    };
    const metadata = JSON.parse(readFileSync(path.join(FIXTURE, 'extension.json'), 'utf8'));
    const policy = (hosts: string[], studioApi = '^1.28.0') =>
      writeFileSync(
        path.join(folder, 'extension.json'),
        JSON.stringify({
          ...metadata,
          code: {
            studioApi,
            server: 'server/index.js',
            permissions,
            contributes: {
              providers: [
                {
                  id,
                  manifest,
                  credentials: [
                    {
                      slot: 'key',
                      labelKey: 'ext.fixture.key',
                      hosts,
                      methods: ['POST'],
                      pathPrefixes: ['/v1/images/'],
                      inject: { header: 'x-api-key', format: '{secret}' },
                    },
                  ],
                },
              ],
            },
          },
        }),
      );
    const domains = ['api.fixture.example', 'images.fixture.example'];
    policy(domains, '^1.17.0');
    writeFileSync(path.join(folder, manifest), JSON.stringify(descriptor));
    const providers = makeHost('policy');
    expect(
      providers.compatibility(
        JSON.parse(readFileSync(path.join(folder, 'extension.json'), 'utf8')),
      ),
    ).toBeNull();
    const listed = async () => (await providers.list()).extensions[0];
    await providers.repinAfterInstall(ID, official);
    expect(await listed()).toMatchObject({
      state: 'blocked',
      reason: 'requires a provider built for API 1.18.0 or newer',
    });
    policy(domains);
    await providers.repinAfterInstall(ID, { source: 'local', archiveSha256: sha });
    expect(await listed()).toMatchObject({
      official: false,
      providerReview: { status: 'unverified' },
    });
    await providers.repinAfterInstall(ID, official);
    expect(await listed()).toMatchObject({
      official: true,
      state: 'disabled',
      process: 'stopped',
      providerReview: {
        status: 'review',
        providers: [{ descriptor, credentials: [{ hosts: domains }] }],
      },
    });
    expect(await errorCode(providers.enable(ID, { version: '1.0.0', permissions }))).toBe(
      'extension_blocked',
    );
    // A legacy approval without a reviewed destination cannot enable a provider.
    const pin = trust.install(ID)!;
    expect(pin.providerPolicySha256).toMatch(/^[0-9a-f]{64}$/);
    trust.set(ID, {
      version: pin.version,
      permissions,
      enabled: true,
      filesHash: pin.filesHash,
      origin: 'installed',
      approvedAt: 'now',
      providerPolicySha256: pin.providerPolicySha256,
    });
    // A review-only approval lacked the explicit destination confirmation.
    await providers.repinAfterInstall(ID, official);
    expect(trust.get(ID)?.enabled).toBe(false);
    expect(await providers.listApprovedProviders()).toEqual([]);
    const review = (await listed()).providerReview;
    if (review?.status !== 'review') throw new Error('Missing verified policy.');
    await providers.enable(ID, {
      version: pin.version,
      permissions,
      providerApprovalId: review.approvalId,
    });
    policy([...domains].reverse());
    await providers.repinAfterInstall(ID, official);
    expect(trust.get(ID)?.enabled).toBe(true);
    expect(await errorCode(call(providers, 'hello'))).toBe('extension_blocked');
    // Review, listing and denied proxy calls all leave the installed process stopped.
    expect(await providers.listApprovedProviders()).toEqual([review]);
    expect(providers.processPid(ID)).toBeNull();
    // Keeping a key across reactivation must never revive jobs prepared for an earlier account.
    const secrets = createExtensionProviderSecrets(
      trust,
      providers,
      createProviderSecretStore({
        os: null,
        file: createFileSecretBackend(path.join(root, 'policy', 'mock-key.json')),
      }),
    );
    const executionId = () => secrets.executionId(id, review.approvalId);
    const keyTag = '"' + review.approvalId + '"';
    expect(await secrets.change(id, 'key', keyTag, 'synthetic-first')).toBe(true);
    const first = executionId();
    expect(first).toBeTruthy();
    expect(await secrets.change(id, 'key', keyTag, 'synthetic-next')).toBe(true);
    const second = executionId();
    expect(second).not.toBe(first);
    await providers.disable(ID);
    expect(executionId()).toBeNull();
    await providers.enable(ID, {
      version: pin.version,
      permissions,
      providerApprovalId: review.approvalId,
    });
    expect(executionId()).not.toBe(second);
    expect(secrets.read(id, 'key', review.approvalId)?.value).toBe('synthetic-next');
    const reviewed = review.providers[0];
    const logs: string[] = [];
    const supervisor = createExtensionSupervisor({
      id: ID,
      version: '1.0.0',
      root: folder,
      serverEntry,
      dataDir: null,
      permissions,
      isEnabled: () => true,
      handleCtx: async () => {
        throw new Error('Unexpected API access.');
      },
      subscribe: () => () => undefined,
      log: (_, message) => logs.push(message),
    });
    const png = await authoringSharp({
      create: { width: 2, height: 2, channels: 4, background: '#eee' },
    })
      .png()
      .toBuffer();
    let respond = async (_signal: AbortSignal) => new Response(new Uint8Array(png));
    const controller = new AbortController();
    const invocation: ProviderInvocation = {
      descriptor: reviewed.descriptor,
      scope: {
        extensionId: ID,
        permissions,
        job: { id: 'synthetic', providerId: id, attempt: 1 },
        isCurrent: () => true,
        signal: controller.signal,
        provider: { id, manifest, credentials: reviewed.credentials },
      },
      input: { task: 'image_generate', prompt: 'Neutral shape', references: [] },
      broker: createCredentialBroker({
        store: { read: () => ({ value: 'fixture-credential-only', source: 'file' }) },
        audit: () => {},
        resolve: async () => ['93.184.216.34'],
        send: async (_, init) => respond(init.signal!),
      }),
    };
    try {
      const run = () => supervisor.executeProvider(invocation);
      const reference = { mimeType: 'image/png' as const, bytes: png };
      const modelInput = { task: 'model_generate' as const, prompt: '', references: [reference] };
      const { facts } = invocation.descriptor;
      expect(
        await errorCode(
          supervisor.executeProvider({
            ...invocation,
            descriptor: { ...invocation.descriptor, facts: { ...facts, features: [] } },
            input: modelInput,
          }),
        ),
      ).toBe('Error: Provider execution refused.');
      const refused = 'Error: Provider execution refused.';
      expect(
        await errorCode(
          supervisor.executeProvider({
            ...invocation,
            input: { ...invocation.input, references: [reference, reference] },
          }),
        ),
      ).toBe(refused);
      expect(supervisor.pid()).toBeNull();
      expect(await run()).toEqual({ image: png });
      const model = () => supervisor.executeProvider({ ...invocation, input: modelInput });
      const cube = new Uint8Array(buildFixtureCubeGlb());
      respond = async () => new Response(cube);
      expect(await model()).toEqual({ image: png, model: cube });
      respond = async () => new Response('invalid GLB');
      expect(await model()).toEqual({ image: png, modelRejection: 'not_glb' });
      expect(logs).toEqual([]);
      respond = async () => new Response('not an image');
      expect(await errorCode(run())).toBe(refused);
      const started = Promise.withResolvers<void>();
      let aborted = false;
      respond = (signal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new Error('Cancelled'));
          });
          started.resolve();
        });
      const pending = run();
      await started.promise;
      controller.abort();
      expect(await errorCode(pending)).toBe(refused);
      expect(aborted).toBe(true);
    } finally {
      await supervisor.stop();
    }
    expect(providers.processPid(ID)).toBeNull();
    const request = {
      approvalId: review.approvalId,
      input: invocation.input,
      broker: invocation.broker,
      signal: new AbortController().signal,
      job: invocation.scope.job,
      isCurrent: () => true,
    };
    respond = async () => new Response(new Uint8Array(png));
    expect(await providers.executeProvider(request)).toEqual({ image: png });
    policy(['changed.fixture.example']);
    await providers.repinAfterInstall(ID, official);
    expect(trust.get(ID)?.enabled).toBe(false);
    expect(await errorCode(providers.executeProvider(request))).toBe('extension_blocked');
    expect(await providers.listApprovedProviders()).toEqual([]);
    expect(trust.install(ID)?.providerPolicySha256).not.toBe(pin.providerPolicySha256);
    appendFileSync(path.join(folder, 'server', 'index.js'), '\n// tampered');
    expect(await listed()).toMatchObject({
      official: false,
      providerReview: { status: 'unverified' },
    });
    writeFileSync(
      path.join(folder, manifest),
      JSON.stringify({ ...descriptor, auth: { apiKey: true } }),
    );
    expect(await listed()).toMatchObject({
      official: false,
      providerReview: { status: 'invalid' },
    });
  }, 30_000);

  test('a crashing extension restarts on the next request until its budget runs out', async () => {
    const host = makeHost('crash', 1);
    await host.enable(ID, APPROVAL);
    await call(host, 'crash', { method: 'POST' });
    await Bun.sleep(300);
    expect((await call(host, 'hello')).status).toBe(200);
    await call(host, 'crash', { method: 'POST' });
    await Bun.sleep(300);
    expect(await errorCode(call(host, 'hello'))).toBe('extension_failed');
    expect((await host.list()).extensions[0]?.process).toBe('failed');
    await host.enable(ID, APPROVAL);
    expect((await call(host, 'hello')).status).toBe(200);
  }, 30_000);

  test('a stop during startup answers the waiting request, and a timeout keeps its own error', async () => {
    const runner = path.join(root, 'silent-runner.ts');
    // A child that never says `ready`, leaves when told to stop, and never outlives the test.
    writeFileSync(
      runner,
      "process.on('message', (m) => m?.type === 'stop' && process.exit(0));\nsetTimeout(() => process.exit(0), 8000);\nsetInterval(() => undefined, 1000);\n",
    );
    const make = (readyTimeoutMs: number) =>
      createExtensionSupervisor({
        id: ID,
        version: '1.0.0',
        root,
        serverEntry: runner,
        runnerPath: runner,
        dataDir: null,
        permissions: [],
        readyTimeoutMs,
        isEnabled: () => true,
        handleCtx: async () => null,
        subscribe: () => () => undefined,
        log: () => undefined,
      });
    const stopped = make(20_000);
    const waiting = errorCode(stopped.ensureReady());
    while (stopped.pid() === null) await Bun.sleep(20);
    await stopped.stop();
    expect(await Promise.race([waiting, Bun.sleep(5_000).then(() => 'hung')])).toBe(
      'extension_unavailable',
    );
    expect(stopped.state()).toBe('stopped');
    const slow = make(400);
    expect(await errorCode(slow.ensureReady())).toBe('extension_unavailable');
    // The kill's exit must not overwrite the timeout reason: wait for it before reading.
    while (slow.pid() !== null) await Bun.sleep(20);
    expect(slow.lastError()).toMatch(/did not start within/);
    await slow.stop();
  }, 30_000);

  test('an extension that loses its approval stops its running process at once', async () => {
    const host = makeHost('demote');
    await host.enable(ID, APPROVAL);
    expect((await call(host, 'hello')).status).toBe(200);
    expect(host.processPid(ID)).not.toBeNull();
    // The files on disk now ask for a permission the approval never covered.
    const manifestPath = path.join(root, 'demote', 'installed', ID, 'extension.json');
    const changed = JSON.parse(readFileSync(manifestPath, 'utf8'));
    changed.code.permissions.push('outputs.capture');
    writeFileSync(manifestPath, JSON.stringify(changed));
    expect((await host.list()).extensions[0]?.state).toBe('needs_approval');
    const deadline = Date.now() + 5_000;
    while (host.processPid(ID) !== null && Date.now() < deadline) await Bun.sleep(50);
    expect(host.processPid(ID)).toBeNull();
  }, 30_000);

  test('the child and its helper exit when the parent Studio is killed', async () => {
    const parent = Bun.spawn(
      [
        process.execPath,
        path.resolve(import.meta.dir, '../../../test-fixtures/extensions/host-parent.ts'),
        path.join(root, 'parent'),
      ],
      { stdout: 'pipe', stderr: 'inherit' },
    );
    const reader = parent.stdout.getReader();
    const { value } = await reader.read();
    const { helperPid, childPid } = JSON.parse(new TextDecoder().decode(value)) as {
      helperPid: number;
      childPid: number;
    };
    expect(alive(helperPid)).toBe(true);
    expect(alive(childPid)).toBe(true);
    // A forced kill of the parent alone, as after a crash: no exit handler runs in it.
    parent.kill('SIGKILL');
    await parent.exited;
    const deadline = Date.now() + 8000;
    while ((alive(helperPid) || alive(childPid)) && Date.now() < deadline) await Bun.sleep(200);
    expect(alive(childPid)).toBe(false);
    expect(alive(helperPid)).toBe(false);
  }, 30_000);
});

describe('workflow extensions', () => {
  const WORKFLOW_ID = 'example.fixture-workflow';
  const POSTER = `${WORKFLOW_ID}/poster`;
  const WORKFLOW_APPROVAL = { version: '1.0.0', permissions: ['workflows.contribute'] };
  const spec = (
    task: 'image_generate' | 'image_edit' | 'sprite_sheet',
    recipeParams: Record<string, unknown>,
  ) =>
    createGenerationTaskSpec({
      id: 'spec-1',
      task,
      prompt: 'A fox',
      recipeId: POSTER,
      recipeParams,
    });

  /** A dev copy of the fixture under another id whose one workflow claims `recipeId`. */
  function devCopy(host: string, id: string, recipeId: string, aliases?: string[]) {
    const target = path.join(root, host, 'dev', id);
    cpSync(WORKFLOW_FIXTURE, target, { recursive: true });
    const manifest = JSON.parse(readFileSync(path.join(target, 'extension.json'), 'utf8'));
    manifest.id = id;
    manifest.code.contributes.workflows = [
      { ...manifest.code.contributes.workflows[0], recipeId, aliases },
    ];
    writeFileSync(path.join(target, 'extension.json'), JSON.stringify(manifest));
  }

  test('lists workflows without a process, builds specs over IPC and checks them before intake', async () => {
    cpSync(WORKFLOW_FIXTURE, path.join(root, 'workflow', 'dev', WORKFLOW_ID), { recursive: true });
    const host = makeHost('workflow');
    expect(
      (await host.listWorkflows()).map(({ workflow, enabled }) => [workflow.recipeId, enabled]),
    ).toEqual([
      [POSTER, false],
      [`${WORKFLOW_ID}/sketch`, false],
      [`${WORKFLOW_ID}/model`, false],
    ]);
    // Create reads each workflow's parameter schema from the extension list.
    expect((await host.list()).extensions[0]?.workflows[0]?.schema).toMatchObject({
      type: 'object',
    });
    expect(await checkExtensionWorkflowIntake(host, spec('image_generate', {}))).toMatchObject({
      issue: { code: 'workflow_unavailable' },
    });
    expect(await errorCode(host.buildWorkflowSpec(POSTER, {}))).toBe('workflow_unavailable');

    await host.enable(WORKFLOW_ID, WORKFLOW_APPROVAL);
    const listing = (await host.findWorkflow(POSTER))!;
    expect(listing.enabled).toBe(true);
    expect(host.processPid(WORKFLOW_ID)).toBeNull();

    const schema = (await host.workflowSchema(listing))!;
    const params = checkWorkflowParams(schema.schema, { mood: 'bold' });
    expect(params).toEqual({
      ok: true,
      value: { mood: 'bold', columns: 1, fixtureAnswer: 'valid' },
    });
    const input = {
      recipeId: POSTER,
      task: null,
      prompt: 'A fox',
      negativePrompt: null,
      params: params.ok ? params.value : {},
      references: [],
    };
    const checked = checkWorkflowContribution(
      listing.workflow,
      input,
      await host.buildWorkflowSpec(POSTER, input),
    );
    expect(checked.ok && checked.value).toMatchObject({
      task: 'image_generate',
      directives: { recipeId: POSTER },
    });
    const recipeId = `${WORKFLOW_ID}/model`;
    const modelWorkflow = (await host.findWorkflow(recipeId))!.workflow;
    const modelInput = {
      ...input,
      recipeId,
      prompt: '',
      params: {},
      references: [{ id: 'picture' }],
    };
    const answer = await host.buildWorkflowSpec(recipeId, modelInput);
    const model = checkWorkflowContribution(modelWorkflow, modelInput, answer);
    if (!model.ok) throw new Error(model.message);
    const source = applyWorkflowContribution(
      createGenerationTaskSpec({
        id: 'model',
        task: 'image_generate',
        providerId: 'dry_run',
        prompt: 'Generate from the provided reference image.',
        assets: [{ role: 'reference', name: 'picture', catalogId: 'picture' }],
      }),
      modelWorkflow,
      {},
      model.value,
    );
    expect(source).toMatchObject({
      task: 'model_generate',
      prompt: '',
      output: { model: { format: 'glb' } },
    });
    expect(await checkExtensionWorkflowIntake(host, source)).toEqual({ issue: null });
    expect(
      await checkExtensionWorkflowIntake(host, { ...source, providerId: 'chatgpt' }),
    ).toMatchObject({ issue: { code: 'workflow_spec_invalid' } });
    expect(
      checkWorkflowContribution(modelWorkflow, { ...modelInput, references: [] }, answer).ok,
    ).toBe(false);
    // A provider field is refused, not dropped; a thrown error stays a tool failure.
    const overreach = { ...input, params: { ...input.params, fixtureAnswer: 'overreach' } };
    expect(
      checkWorkflowContribution(
        listing.workflow,
        overreach,
        await host.buildWorkflowSpec(POSTER, overreach),
      ),
    ).toMatchObject({ ok: false });
    expect(
      await errorCode(
        host.buildWorkflowSpec(POSTER, { ...input, params: { fixtureAnswer: 'throw' } }),
      ),
    ).toBe('tool_failed');

    expect(await checkExtensionWorkflowIntake(host, spec('image_generate', {}))).toEqual({
      issue: null,
    });
    for (const refused of [spec('image_generate', { columns: 9 }), spec('sprite_sheet', {})])
      expect(await checkExtensionWorkflowIntake(host, refused)).toMatchObject({
        issue: { code: 'workflow_spec_invalid' },
      });
    const editor = {
      ...listing.workflow,
      sourcePixels: 'input' as const,
      references: { max: 2 },
      reviewedEdit: { guide: true as const, mask: true as const },
    };
    const editInput = { ...input, references: [{ id: 'selected' }, { id: 'guide' }] };
    const edit = {
      ...(checked.ok && checked.value),
      task: 'image_edit',
      references: [
        { role: 'input', instruction: 'Edit this.' },
        { role: 'reference', instruction: 'Match lighting.' },
      ],
    };
    expect(checkWorkflowContribution(editor, editInput, edit).ok).toBe(true);
    expect(
      checkWorkflowContribution(editor, editInput, {
        ...edit,
        references: edit.references.toReversed(),
      }).ok,
    ).toBe(false);
    const editors = {
      findWorkflow: async () => ({ ...listing, workflow: editor }),
      workflowSchema: async () => schema,
    };
    const masked = spec('image_edit', {});
    masked.output.mimeType = 'image/png';
    masked.assets = [
      { role: 'input', name: 'selected' },
      { role: 'mask', name: 'mask' },
    ];
    expect(await checkExtensionWorkflowIntake(editors, masked)).toEqual({ issue: null });
    for (const refused of [
      { ...masked, assets: masked.assets.toReversed() },
      { ...masked, assets: [...masked.assets, { role: 'reference' as const, name: 'extra' }] },
      { ...masked, output: { ...masked.output, mimeType: 'image/jpeg' } },
    ])
      expect(await checkExtensionWorkflowIntake(editors, refused)).toMatchObject({
        issue: { code: 'workflow_spec_invalid' },
      });
    // A caller can submit a spec directly, bypassing both Create and MCP.
    const maps = {
      findWorkflow: async () => ({
        ...listing,
        workflow: {
          ...listing.workflow,
          output: { fidelity: 'registered' as const },
          requires: { features: ['perception_maps'] as const },
        },
      }),
      workflowSchema: async () => schema,
    };
    const map = spec('image_generate', {});
    map.providerId = 'dry_run';
    map.output.fidelity = 'registered';
    expect(await checkExtensionWorkflowIntake(maps, map)).toEqual({ issue: null });
    for (const refused of [
      { ...map, providerId: 'chatgpt' },
      { ...map, output: { ...map.output, mimeType: 'image/jpeg' } },
      { ...map, output: { ...map.output, fidelity: 'standard' as const } },
    ])
      expect(await checkExtensionWorkflowIntake(maps, refused)).toMatchObject({
        issue: { code: 'workflow_spec_invalid' },
      });

    // Turning a display-only workflow into a pixel editor always needs fresh approval.
    const folder = path.join(root, 'workflow', 'dev', WORKFLOW_ID);
    const file = path.join(folder, 'extension.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    manifest.code.studioApi = '^1.35.0';
    manifest.code.permissions.push('workflows.pixels');
    manifest.code.ui = { mode: 'module', entry: 'ui/index.js' };
    mkdirSync(path.join(folder, 'ui'), { recursive: true });
    writeFileSync(path.join(folder, 'ui/index.js'), 'export default () => ({})');
    writeFileSync(path.join(folder, 'ui/worker.js'), 'self.onmessage = () => self.postMessage(1)');
    Object.assign(manifest.code.contributes.workflows[0], {
      sourcePixels: 'input',
      composer: { sourceFirst: true },
      reviewedEdit: { guide: true, mask: true },
      references: { max: 2 },
      output: { backgroundRules: [{ when: { mood: 'calm' }, background: 'opaque' }] },
    });
    writeFileSync(file, JSON.stringify(manifest));
    await host.reload(WORKFLOW_ID);
    expect((await host.list()).extensions[0]).toMatchObject({
      state: 'needs_approval',
      newPermissions: ['workflows.pixels'],
    });
    expect(await errorCode(host.enable(WORKFLOW_ID, WORKFLOW_APPROVAL))).toBe('invalid_arguments');
    await host.enable(WORKFLOW_ID, {
      ...WORKFLOW_APPROVAL,
      permissions: manifest.code.permissions,
    });
    expect((await host.findWorkflow(POSTER))?.workflow.sourcePixels).toBe('input');
    const settings = createDefaultEditableStudioSettings();
    settings.mcpAccess = 'read';
    const mcp = createMcpRoutes({
      extensionHost: host,
      readSettings: () => settings,
      request: async (path, init) => {
        if (path === '/api/workspaces/default')
          return Response.json({ id: 'default', name: 'Default' });
        if (path !== '/api/jobs/batches/plan') return new Response(null, { status: 404 });
        const [job] = JSON.parse(typeof init?.body === 'string' ? init.body : '{}').items;
        return Response.json({
          items: [
            {
              ...job,
              model: 'fixture',
              recipeId: POSTER,
              prompt: job.sourceSpec.output.background,
            },
          ],
        });
      },
    });
    for (const outputBackground of [undefined, 'auto']) {
      const result = await mcp.request('/call', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'studio_plan_generation',
          arguments: {
            prompt: 'A fox',
            recipeId: POSTER,
            providerId: 'chatgpt',
            workspaceId: 'default',
            tags: [],
            collection: null,
            outputBackground,
          },
        }),
      });
      const expected = outputBackground ?? 'opaque';
      expect(await result.json()).toMatchObject({
        ready: true,
        outputBackground: expected,
        providerPrompt: expected,
      });
    }
    expect((await host.staticFile(WORKFLOW_ID, 'ui/worker.js'))?.contentType).toContain(
      'javascript',
    );
  }, 30_000);

  test('a dry run binds its jobs to an enabled owner across intake, recovery and settlement', async () => {
    const db = new Database(':memory:');
    try {
      migrateDatabase(db);
      devCopy('runs', WORKFLOW_ID, POSTER);
      const target = path.join(root, 'runs', 'dev', WORKFLOW_ID);
      const file = path.join(target, 'extension.json');
      const manifest = JSON.parse(readFileSync(file, 'utf8'));
      manifest.code.studioApi = '^1.14.0';
      manifest.code.permissions.push(
        'storage',
        'workflows.runs',
        'images.process',
        'jobs.submit',
        'outputs.capture',
      );
      const workflow = manifest.code.contributes.workflows[0];
      manifest.code.mcpToolPrefix = 'fixture_';
      manifest.code.tools = ['outputs.capture', 'jobs.submit'].map((runAction) => ({
        name: 'fixture_' + runAction.split('.')[1],
        access: 'write',
        description: runAction,
        input: workflow.parameters,
        runAction,
      }));
      workflow.runs = { paramsKey: 'runId' };
      writeFileSync(file, JSON.stringify(manifest));
      const parameters = path.join(target, workflow.parameters);
      const schema = JSON.parse(readFileSync(parameters, 'utf8'));
      schema.properties.runId = { type: 'string' };
      schema.properties.runItemId = { type: 'string' };
      schema.properties.dispatchId = { type: 'string' };
      schema.properties.correctionMode = { type: 'boolean' };
      writeFileSync(parameters, JSON.stringify(schema));
      const host = makeHost('runs', 3, undefined, undefined, db, () => services);
      const approval = { version: '1.0.0', permissions: manifest.code.permissions };
      await host.enable(WORKFLOW_ID, approval);
      const read = async (space = 'default') =>
        (
          await host.proxy(
            WORKFLOW_ID,
            new Request('http://studio.local/run?space=' + space),
            'run',
          )
        ).json();
      const events: string[] = [];
      const reconciler = createWorkflowRunReconciler({
        extension: host.runs.participant,
        getJob: (id) => getJob(id, db),
        logger: () => {},
        publishEvent: (type, payload) => {
          events.push(type);
          return { type, payload, createdAt: '' };
        },
      });
      const queued: string[] = [];
      const intake = createPersistentJobIntake({
        createJobId: () => (queued.length ? 'job-repeat' : 'job-sample'),
        createJob: (input) => createJob(input, db),
        updateJobFinalPrompt: () => null,
        processReferences: async (prompt) => ({ augmentedPrompt: prompt, persistedRefs: [] }),
        hydrateSourceSpecAssetPaths: (spec) => spec,
        readLibraryDir: () => root,
        resolveProviderExecutionBlocker: () => null,
        isReferenceProcessingError: (_error): _error is never => false,
        publishEvent: (type, payload) => ({ type, payload, createdAt: '' }),
        logJobCreated: () => {},
        enqueueJob: (job) => queued.push(job.id),
        checkExtensionWorkflow: (spec, workspaceId) =>
          checkExtensionWorkflowIntake(host, spec, workspaceId),
        runRetryGuard: host.runs.retryGuard,
        onJobsAccepted: (jobs) => reconciler.jobsAccepted(jobs),
      });
      const services: RunActionServices = {
        getJob: (id) => getJob(id, db),
        intake,
        batches: {
          findAcceptedJobBatch: (id, hash) => findAcceptedJobBatch(id, hash, db),
          createJobBatch: (id, hash, items) => createJobBatch(id, hash, items, db),
        },
        capture: createWorkflowOutputCapture({
          getDb: () => db,
          readLibraryContext: () => ({ libraryId: 'fixture', rootPath: root }),
          publishEvent: () => {},
        }),
      };
      const handoff = { runItemId: 'frame-1', dispatchId: 'dispatch-1', correctionMode: false };
      const submit = (runId: string) =>
        intake.createJob({
          kind: 'dry_run',
          prompt: 'A fox',
          sourceSpec: {
            ...spec('image_generate', { runId, ...handoff }),
            metadata: { extensionRun: { ownerKey: 'forged' } },
          },
        });
      expect(await submit('closed')).toMatchObject({
        ok: false,
        error: { body: { error: 'Run closed.' } },
      });
      expect(queued).toEqual([]);
      expect(await submit('sample')).toMatchObject({ ok: true });
      expect(queued).toEqual(['job-sample']);
      const job = getJob('job-sample', db)!;
      const summary = {
        recipeId: POSTER,
        runId: 'sample',
        ...handoff,
        workspaceId: 'default',
        id: job.id,
        attempt: 1,
        status: 'queued',
        providerId: 'dry_run',
        catalogId: null,
        error: null,
      };
      expect(await read()).toEqual({
        accepted: [summary],
        settled: [],
        page: { jobs: [summary], next: null },
      });
      expect(await read('other')).toMatchObject({ page: { jobs: [] } });
      const beforeDisable = await intake.prepareRetry([job]);
      expect(beforeDisable()).toBe(true);
      await host.disable(WORKFLOW_ID);
      expect(beforeDisable()).toBe(false);
      expect((await intake.prepareRetry([job]))()).toBe(false);
      await reconciler.recover([job]);
      expect(host.processPid(WORKFLOW_ID)).toBeNull();
      await host.enable(WORKFLOW_ID, approval);
      await reconciler.recover([job]);
      const completed = updateJobStatus(job.id, 'completed', null, db)!;
      reconciler.onStudioEvent({ type: 'job.completed', payload: completed, createdAt: '' });
      await reconciler.drain();
      expect(await read()).toMatchObject({
        accepted: [summary],
        settled: [{ ...summary, status: 'completed' }],
      });
      expect(events).toEqual(['workflow-run.updated']);
      expect((await intake.prepareRetry([{ ...job, workspaceId: 'other' }]))()).toBe(false);
      db.run(
        "INSERT INTO libraries(id,name,path,is_default,created_at,kind) VALUES ('fixture','Fixture',?,1,'now','library')",
        [root],
      );
      const filePath = path.join(root, 'sample.svg');
      writeFileSync(filePath, '<svg xmlns="http://www.w3.org/2000/svg"/>');
      const source = registerCatalogImage(
        {
          jobId: job.id,
          workspaceId: job.workspaceId,
          libraryId: 'fixture',
          filePath,
          mimeType: 'image/svg+xml',
          origin: 'generated',
          createdAt: job.createdAt,
        },
        db,
      );
      updateJobFinalization(
        job.id,
        { state: 'completed', sourcePath: filePath, filePath, catalogId: source.id, assetId: null },
        db,
      );
      const settings = createDefaultEditableStudioSettings();
      const mcp = createMcpRoutes({
        extensionHost: host,
        request: async () => new Response(null, { status: 404 }),
        readSettings: () => settings,
      });
      const invoke = (name: string, args: Record<string, unknown>) =>
        mcp.request('/call', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name, arguments: args }),
        });
      const image = (await (
        await host.proxy(
          WORKFLOW_ID,
          new Request('http://studio.local/render', { method: 'POST' }),
          'render',
        )
      ).json()) as { file: string };
      const capture = { operation: 'outputs.capture', jobId: job.id, file: image.file };
      expect(await errorCode(host.callTool('fixture_capture', capture))).toBe('permission_denied');
      const ui = createExtensionHostRoutes(host);
      const review = (input: unknown) =>
        ui.request('/extensions/' + WORKFLOW_ID + '/output-review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
      const targetOutput = {
        recipeId: POSTER,
        runId: 'sample',
        workspaceId: 'default',
        jobId: job.id,
        file: image.file,
      };
      expect((await review({ ...targetOutput, runId: 'different' })).status).toBe(403);
      expect((await review({ ...targetOutput, workspaceId: 'other' })).status).toBe(403);
      const preview = (await (await review(targetOutput)).json()) as { reviewId: string };
      expect(preview).toMatchObject({
        jobId: job.id,
        workspaceId: 'default',
        thumbnail: expect.stringMatching(/^data:image\/png;base64,/),
      });
      const confirm = { reviewId: preview.reviewId, accept: true };
      expect(await (await review({ ...confirm, accept: false })).json()).toBeNull();
      expect((await review(confirm)).status).toBe(403);
      expect(db.query('SELECT COUNT(*) AS n FROM workflow_output_captures').get()).toEqual({
        n: 0,
      });
      const second = (await (await review(targetOutput)).json()) as { reviewId: string };
      const save = { reviewId: second.reviewId, accept: true };
      const uiReceipt = await (await review(save)).json();
      expect(uiReceipt).toEqual({ catalogId: expect.any(String) });
      expect((await review(save)).status).toBe(403);
      settings.mcpAccess = 'read';
      expect((await invoke('fixture_capture', capture)).status).toBe(403);
      settings.mcpAccess = 'write';
      const receipt = await (await invoke('fixture_capture', capture)).json();
      expect(receipt).toEqual({ catalogId: expect.any(String) });
      expect(receipt).toEqual(uiReceipt);
      expect(await (await invoke('fixture_capture', capture)).json()).toEqual(receipt);
      const repeat = {
        operation: 'jobs.submit',
        jobId: job.id,
        requestId: 'repeat-1',
        providerId: 'dry_run',
      };
      expect((await invoke('fixture_submit', { ...repeat, providerId: 'other' })).status).toBe(400);
      for (let i = 0; i < 2; i++)
        expect(await (await invoke('fixture_submit', repeat)).json()).toEqual({
          jobId: 'job-repeat',
        });
      expect(queued).toEqual(['job-sample', 'job-repeat']);
      const stale = (await (await review(targetOutput)).json()) as { reviewId: string };
      await host.disable(WORKFLOW_ID);
      await host.enable(WORKFLOW_ID, approval);
      expect((await review({ reviewId: stale.reviewId, accept: true })).status).toBe(403);

      // Even identical files and a matching run id do not give another installation the old jobs.
      cpSync(target, path.join(root, 'other-runs', 'installed', WORKFLOW_ID), { recursive: true });
      const other = makeHost('other-runs', 3, undefined, undefined, db);
      await other.repinAfterInstall(WORKFLOW_ID, {
        source: 'example/official',
        archiveSha256: 'c'.repeat(64),
      });
      expect((await other.enable(WORKFLOW_ID, approval)).state).toBe('enabled');
      expect(await other.runs.retryGuard(job)).toBeUndefined();
      await other.runs.participant.recover([job]);
      expect(await other.runs.participant.settle(completed)).toBe(false);
      expect(other.processPid(WORKFLOW_ID)).toBeNull();
      const response = await other.proxy(
        WORKFLOW_ID,
        new Request('http://studio.local/run?space=default'),
        'run',
      );
      expect(await response.json()).toMatchObject({
        accepted: [],
        settled: [],
        page: { jobs: [] },
      });
    } finally {
      db.close();
    }
  });

  test('bare recipe ids are first-party only and have one enabled owner', async () => {
    devCopy('owners', 'example.flow-a', 'fixture-poster');
    devCopy('owners', 'example.flow-b', 'fixture-poster');
    devCopy('owners', 'other.flow-c', 'fixture-poster');
    devCopy('owners', 'example.flow-d', 'example.flow-d/sketch', ['fixture-poster']);
    devCopy('owners', 'other.flow-e', 'other.flow-e/sketch', ['fixture-ink']);
    const host = makeHost('owners');
    expect((await host.list()).extensions.find((item) => item.id === 'other.flow-c')).toMatchObject(
      { state: 'blocked', reason: 'uses a workflow id reserved for first-party extensions' },
    );
    expect((await host.list()).extensions.find((item) => item.id === 'other.flow-e')?.state).toBe(
      'blocked',
    );
    await host.enable('example.flow-a', WORKFLOW_APPROVAL);
    expect(await errorCode(host.enable('example.flow-d', WORKFLOW_APPROVAL))).toBe(
      'workflow_in_use',
    );
    expect(await errorCode(host.enable('example.flow-b', WORKFLOW_APPROVAL))).toBe(
      'workflow_in_use',
    );
    expect((await host.findWorkflow('fixture-poster'))?.extensionId).toBe('example.flow-a');

    // A bare id alone cannot take a run folder. Only the verified installation, after migration.
    const id = 'example.animation-sequence';
    const installed = path.join(root, 'transfer', 'installed', id);
    cpSync(WORKFLOW_FIXTURE, installed, { recursive: true });
    const file = path.join(installed, 'extension.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    manifest.id = id;
    manifest.code.permissions.push(
      'storage',
      'workflows.runs',
      'catalog.read',
      'images.process',
      'outputs.capture',
    );
    const workflow = manifest.code.contributes.workflows[0];
    workflow.recipeId = 'animation-sequence';
    workflow.runs = { paramsKey: 'runId' };
    manifest.code.contributes.workflows = [workflow];
    writeFileSync(file, JSON.stringify(manifest));
    const approval = { version: manifest.version, permissions: manifest.code.permissions };
    const locations = new Database(':memory:');
    migrateDatabase(locations);
    const library = { id: 'space-library', path: path.join(root, 'transfer', 'library') };
    let busy = false;
    let revoke = false;
    const owner: ExtensionHost = makeHost(
      'transfer',
      3,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        library: () => library,
        busy: (recipeId) => busy && recipeId === 'animation-sequence',
        drain: async () => {
          if (revoke) await owner.disable(id);
        },
        getDb: () => locations,
        language: () => 'en',
      },
    );
    const enabled = async (recipeId: string) =>
      (await owner.findWorkflow(recipeId))?.enabled === true;
    expect(await errorCode(owner.enable(id, approval))).toBe('extension_blocked');
    await owner.repinAfterInstall(id, {
      source: 'example/official',
      archiveSha256: 'a'.repeat(64),
    });
    const routes = createExtensionHostRoutes(owner);
    const blockedEnable = async () => {
      const response = await routes.request('/extensions/' + id + '/enable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(approval),
      });
      expect(response.status).toBe(409);
      expect((await owner.findWorkflow('animation-sequence'))?.enabled).toBe(false);
      return response.json();
    };
    const params = { label: 'Animation Sequence' };
    busy = true;
    expect(await blockedEnable()).toMatchObject({
      code: 'workflow_in_use',
      errorText: { code: 'extension.runCopyBusy', params },
    });
    busy = false;
    revoke = true;
    expect(await errorCode(owner.enable(id, approval))).toBe('extension_blocked');
    expect(await enabled('animation-sequence')).toBe(false);
    revoke = false;
    const originalDir = path.join(library.path, '.studio', 'state', 'animation-sequence', 'sample');
    const statusPath = path.join(originalDir, 'animation-sequence-run.json');
    mkdirSync(originalDir, { recursive: true });
    const original = {
      workspaceId: '',
      id: 'sample',
      paths: { runDir: originalDir, statusPath },
      frames: [{ status: 'generating', catalogImageId: '../unsafe' }],
      exports: [],
    };
    writeFileSync(statusPath, JSON.stringify(original));
    expect(await blockedEnable()).toMatchObject({
      code: 'workflow_in_use',
      error: expect.stringContaining('finish the run before retrying'),
      errorText: { code: 'extension.runCopyActive', params: { ...params, run: 'sample' } },
    });
    original.frames[0].status = 'planned';
    writeFileSync(statusPath, JSON.stringify(original));
    expect(await blockedEnable()).toMatchObject({
      code: 'workflow_in_use',
      error: expect.stringContaining('Restore invalid Library links'),
      errorText: { code: 'extension.runCopyPending', params: { ...params, invalid: 'sample' } },
    });
    expect(await enabled('animation-sequence')).toBe(false);
    original.frames[0].catalogImageId = 'absent';
    writeFileSync(statusPath, JSON.stringify(original));
    expect(await owner.enable(id, approval)).toMatchObject({
      state: 'enabled',
      missingRuns: ['sample'],
    });
    expect(await enabled('animation-sequence')).toBe(true);
    const own = path.join(root, 'transfer', 'data', id, 'runs', 'example-data.txt');
    writeFileSync(own, 'mine');
    await owner.disable(id);
    expect(await enabled('animation-sequence')).toBe(false);
    const previous = {
      ...spec('image_generate', { runId: 'old-run' }),
      recipeId: workflow.recipeId,
    };
    expect(await checkExtensionWorkflowIntake(owner, previous)).toMatchObject({
      issue: { code: 'workflow_unavailable' },
    });
    expect((await owner.enable(id, approval)).state).toBe('enabled');
    expect(readFileSync(own, 'utf8')).toBe('mine');
    await owner.disable(id);
    const originalText = readFileSync(statusPath, 'utf8');
    appendFileSync(statusPath, ' ');
    expect(await blockedEnable()).toMatchObject({
      code: 'workflow_in_use',
      error: expect.stringContaining('Compare them with the backup'),
      errorText: { code: 'extension.runCopyConflict', params },
    });
    expect(readFileSync(own, 'utf8')).toBe('mine');
    expect(readFileSync(statusPath, 'utf8')).toBe(originalText + ' ');
    writeFileSync(statusPath, originalText);
    library.id = 'other';
    expect(await blockedEnable()).toMatchObject({
      code: 'extension_blocked',
      error: expect.stringContaining('Check the selected Library'),
      errorText: { code: 'extension.runCopyUnverified', params },
    });
    library.id = 'space-library';
    expect((await owner.enable(id, approval)).state).toBe('enabled');
    const atlasId = 'example.sprite-atlas';
    const atlas = path.join(root, 'transfer', 'installed', atlasId);
    cpSync(installed, atlas, { recursive: true });
    manifest.id = atlasId;
    workflow.recipeId = 'sprite-atlas';
    writeFileSync(path.join(atlas, 'extension.json'), JSON.stringify(manifest));
    expect(await errorCode(owner.enable(atlasId, approval))).toBe('extension_blocked');
    await owner.repinAfterInstall(atlasId, {
      source: 'example/official',
      archiveSha256: 'b'.repeat(64),
    });
    busy = true;
    expect((await owner.enable(atlasId, approval)).state).toBe('enabled');
    expect(await enabled('sprite-atlas')).toBe(true);
    expect(await enabled('animation-sequence')).toBe(true);
    library.id = 'other';
    expect(await enabled('animation-sequence')).toBe(false);
    expect(await enabled('sprite-atlas')).toBe(false);
    library.id = 'space-library';
    locations.close();
    await owner.disable(atlasId);
    expect(await enabled('sprite-atlas')).toBe(false);
    expect(await enabled('animation-sequence')).toBe(true);
    appendFileSync(file, ' ');
    await owner.reload(id);
    expect(await enabled('animation-sequence')).toBe(false);
  });
});

describe('prompt extensions', () => {
  const PROMPTS_ID = 'example.fixture-prompts';
  const HELPER = `${PROMPTS_ID}:postcard-briefs`;

  test('contributes lists and helpers, and reads them through ctx by id and by match', async () => {
    cpSync(PROMPTS_FIXTURE, path.join(root, 'prompts', 'dev', PROMPTS_ID), { recursive: true });
    const dataFolder = path.join(root, 'prompts', 'library');
    const store = createExtensionStore([path.join(root, 'prompts', 'dev')]);
    let backends: ExtensionPromptBackends | null = null;
    const host = makeHost('prompts', 3, undefined, () => backends!);
    const wildcards = createWildcardIndex({
      readDataFolder: () => dataFolder,
      extensions: createExtensionWildcardReader({ store, codeFiles: () => host.wildcardFiles() }),
    });
    const helpers = createHelperIndex({
      readDataFolder: () => dataFolder,
      extensions: createExtensionHelperReader({ store, codeFiles: () => host.helperFiles() }),
      workflowHelpers: async (recipeId) =>
        (await host.findWorkflow(recipeId))?.workflow.helpers ?? [],
    });
    backends = createExtensionPromptBackends({ wildcards, helpers });

    // Nothing is listed until the user enables the extension.
    expect(await host.wildcardFiles()).toEqual([]);
    await host.enable(PROMPTS_ID, {
      version: '1.0.0',
      permissions: ['wildcards.read', 'helpers.read', 'workflows.contribute'],
    });
    await wildcards.refresh(true);
    expect(wildcards.search('postcard', 10).lists.map((list) => list.id)).toEqual([
      `${PROMPTS_ID}:postcards/places`,
      `${PROMPTS_ID}:postcards/weather`,
    ]);
    // A plain skill keeps its description in place of a Brief; its scripts are never read.
    await helpers.refresh(true);
    expect(
      helpers
        .list()
        .filter((item) => item.sourceKind === 'extension')
        .map((item) => [item.id, item.hasBrief]),
    ).toEqual([
      [HELPER, true],
      [`${PROMPTS_ID}:plain-skill`, false],
    ]);

    const proxy = async (rest: string) =>
      (
        await host.proxy(
          PROMPTS_ID,
          new Request(`http://studio.local/api/ext/${PROMPTS_ID}/${rest}`),
          rest,
        )
      ).json();
    expect(await proxy('helper-by-id')).toMatchObject({ helper: { id: HELPER }, depth: 'brief' });
    expect(await proxy('helper-by-match')).toEqual([
      expect.objectContaining({
        id: HELPER,
        match: expect.objectContaining({ reason: 'workflow-default' }),
      }),
    ]);
    const block = await proxy('helper-context');
    expect(block.tokens).toBeLessThanOrEqual(400);
    expect(block.lists).toEqual(['postcards/places', 'postcards/weather']);
    expect(await proxy('missing')).toMatchObject({ code: 'not_found' });
    const lists = await proxy('wildcards');
    expect(lists.page).toMatchObject({
      total: 5,
      entries: [{ text: 'a lighthouse on a cliff' }, {}],
    });
    expect(lists.roll.issues).toEqual([]);
    expect(lists.roll.results).toHaveLength(2);
    expect(lists.roll.results[0].text).toContain(' under ');
  }, 30_000);
});

describe('comfy launcher (API 1.6.0)', () => {
  const LAUNCHER_ID = 'example.fixture-launcher';
  const windows = process.platform === 'win32';
  const python = windows ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  let launcher: ComfyLauncher;
  let trust: ReturnType<typeof createExtensionTrustStore>;
  const spawned: { argv: string[]; pid: number }[] = [];
  const killed: number[] = [];
  const live = new Set<number>();
  const exits = new Map<number, () => void>();
  let stopFailure: 'refused' | 'still_alive' | undefined;
  let portCheck: (port: number) => Promise<boolean> = async () => true;
  let beforeHealth: (() => Promise<void>) | undefined;
  let externalScript: string | undefined;
  let queued: unknown[] = [];

  /** A git checkout with `main.py`; its venv is a folder, or a junction to `venvTarget`. */
  function fakeInstall(name: string, venvTarget?: string): ComfyInstallCandidate {
    const installRoot = path.join(root, 'comfy', name);
    mkdirSync(path.join(installRoot, 'comfy'), { recursive: true });
    writeFileSync(path.join(installRoot, 'main.py'), '# fake ComfyUI\n');
    const venv = path.join(installRoot, 'venv');
    if (venvTarget) symlinkSync(venvTarget, venv, 'junction');
    const executable = path.join(venvTarget ?? venv, ...python);
    mkdirSync(path.dirname(executable), { recursive: true });
    writeFileSync(executable, '');
    return {
      id: `git:${installRoot}`,
      flavor: 'git',
      label: `ComfyUI (${name})`,
      root: installRoot,
      outputDir: null,
      inputDir: null,
      portHints: [8188],
      outputSourceId: name,
      status: 'available',
    } as unknown as ComfyInstallCandidate;
  }

  beforeAll(() => {
    const installs = [
      fakeInstall('inside'),
      fakeInstall('escape', path.join(root, 'comfy', 'outside-venv')),
    ];
    trust = createExtensionTrustStore(path.join(root, 'launcher', 'trust.json'));
    launcher = createComfyLauncher({
      readInstalls: async () => installs,
      trust,
      logsDir: (id) => path.join(root, 'launcher', 'logs', id),
      stateDir: path.join(root, 'launcher', 'settings'),
      activeJobs: () => 0,
      publishEvent: () => undefined,
      log: () => undefined,
      isPortFree: (port) => portCheck(port),
      stopTimeoutMs: 20,
      idleCheckMs: 10,
      spawn(argv, { logFile }) {
        writeFileSync(logFile, '');
        const pid = 40_000 + spawned.length;
        spawned.push({ argv, pid });
        live.add(pid);
        return { pid, exited: new Promise<void>((resolve) => exits.set(pid, resolve)) };
      },
      killTree(pid) {
        killed.push(pid);
        if (stopFailure === 'refused') throw new Error('taskkill failed');
        if (stopFailure === 'still_alive') return;
        live.delete(pid);
        exits.get(pid)?.();
      },
      // External answers have no handle, even when they match a detected install.
      fetch: (async (url: string) => {
        if (externalScript && url.includes(':8188/'))
          return Response.json({ system: { argv: [externalScript] } });
        const started = spawned.find(
          ({ argv, pid }) => live.has(pid) && url.includes(`:${argv[argv.indexOf('--port') + 1]}/`),
        );
        if (!started) throw new Error('connection refused');
        if (url.endsWith('/queue'))
          return Response.json({ queue_running: queued, queue_pending: [] });
        await beforeHealth?.();
        return Response.json({ system: { argv: [started.argv[2]] } });
      }) as unknown as typeof fetch,
    });
  });

  const installId = async (label: string) =>
    (await launcher.installs({ id: LAUNCHER_ID, title: 'Fixture Launcher' })).find(
      (install) => install.label === label,
    )!.installId;
  const launchCode = (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (error: { code?: string }) => error.code ?? 'no code',
    );

  test('a venv outside the install folder is refused before anything starts', async () => {
    const ext = { id: LAUNCHER_ID, title: 'Fixture Launcher' };
    const id = await installId('ComfyUI (escape)');
    trust.grantComfy(ext.id, id, { label: 'escape', grantedAt: new Date().toISOString() });
    expect(await launchCode(launcher.start(ext, id, {}))).toBe('path_refused');
    expect(await launchCode(launcher.start(ext, 'C:/ComfyUI', {}))).toBe('unknown_install');
    expect(spawned).toHaveLength(0);
    // Nothing ran, so there is no log to offer.
    expect(launcher.failure(ext.id)).not.toHaveProperty('log');
    expect(launcher.failureLog(ext.id)).toBeNull();
  });

  test('only the allowlisted profile reaches the command line', async () => {
    const ext = { id: LAUNCHER_ID, title: 'Fixture Launcher' };
    const id = await installId('ComfyUI (inside)');
    trust.grantComfy(ext.id, id, { label: 'inside', grantedAt: new Date().toISOString() });
    expect(await launchCode(launcher.start(ext, id, { profile: '--listen 0.0.0.0' }))).toBe(
      'argument_refused',
    );
    expect(await launchCode(launcher.start(ext, id, { args: ['--listen', '0.0.0.0'] }))).toBe(
      'argument_refused',
    );
    expect(spawned).toHaveLength(0);
    const started = await launcher.start(ext, id, { profile: 'lowvram' });
    expect(started).toMatchObject({ state: 'running', attached: false });
    expect(spawned[0]!.argv.slice(1)).toEqual([
      '-s',
      path.join(root, 'comfy', 'inside', 'main.py'),
      '--listen',
      '127.0.0.1',
      '--port',
      '8188',
      '--disable-auto-launch',
      '--lowvram',
    ]);
    await launcher.stopAll(ext.id);
  });

  test('an extension cannot stop a server it did not start', async () => {
    const owner = { id: LAUNCHER_ID, title: 'Fixture Launcher' };
    const other = { id: 'example.other-launcher', title: 'Other' };
    const id = await installId('ComfyUI (inside)');
    const launches = spawned.length;
    try {
      externalScript = path.join(root, 'comfy', 'inside', 'unrelated', 'main.py');
      expect(
        (await launcher.installs(owner)).find((item) => item.installId === id)?.running,
      ).toBeNull();
      externalScript = 'main.py';
      expect(await launchCode(launcher.start(owner, id, {}))).toBe('start_failed');
      externalScript = path.join(root, 'comfy', 'inside', 'main.py');
      expect(await launcher.start(owner, id, {})).toMatchObject({
        attached: true,
        handle: null,
        url: 'http://127.0.0.1:8188',
      });
      expect(spawned).toHaveLength(launches);
    } finally {
      externalScript = undefined;
    }
    const started = await launcher.start(owner, id, {});
    if (started.state !== 'running' || !started.handle) throw new Error('did not start');
    const pid = spawned.at(-1)!.pid;
    expect(await launchCode(launcher.stop(other, started.handle))).toBe('not_owned');
    expect(await launchCode(launcher.stop(owner, pid))).toBe('not_owned');
    expect(await launchCode(launcher.stop(owner, String(pid)))).toBe('not_owned');
    expect(killed).not.toContain(pid);
    expect(launcher.servers(owner.id)).toHaveLength(1);
    // Neither a failed tree kill nor a signal without an exit releases ownership.
    for (const failure of ['refused', 'still_alive'] as const) {
      stopFailure = failure;
      const result = await Promise.allSettled([
        launcher.stop(owner, started.handle),
        launcher.stop(owner, started.handle),
      ]);
      expect(result.map((attempt) => attempt.status)).toEqual(['rejected', 'rejected']);
      expect(launcher.status(owner, started.handle)?.handle).toBe(started.handle);
      expect(await launchCode(launcher.stop(other, started.handle))).toBe('not_owned');
    }
    stopFailure = undefined;
    await launcher.stop(owner, started.handle);
    expect(killed.filter((target) => target === pid)).toHaveLength(3);
    expect(launcher.status(owner, started.handle)).toBeNull();
  });

  test('the user stops a start or a busy server, and an open interface stays on when idle', async () => {
    const ext = { id: LAUNCHER_ID, title: 'Fixture Launcher' };
    const id = await installId('ComfyUI (inside)');
    const startingDuringProbe: boolean[] = [];
    portCheck = async () => {
      // The port check is part of the start: a widget must not show Off with an enabled Start.
      startingDuringProbe.push(launcher.isStarting(ext.id));
      await launcher.cancelStart(ext.id);
      return true;
    };
    expect(await launcher.start(ext, id, {})).toEqual({ state: 'stopped' });
    expect(startingDuringProbe).toEqual([true]);
    expect(launcher.isStarting(ext.id)).toBe(false);
    expect(launcher.failure(ext.id)).toBeNull();
    portCheck = async () => true;

    // A process that exits leaves a log, at a path only the launcher chose.
    beforeHealth = async () => {
      live.delete(spawned.at(-1)!.pid);
      exits.get(spawned.at(-1)!.pid)!();
      throw new Error('connection refused');
    };
    expect(await launchCode(launcher.start(ext, id, {}))).toBe('start_failed');
    beforeHealth = undefined;
    expect(launcher.failure(ext.id)).toMatchObject({ log: true });
    expect(launcher.failureLog(ext.id)).toBe(
      path.join(root, 'launcher', 'logs', ext.id, 'comfyui.log'),
    );

    const start = async () => {
      const result = await launcher.start(ext, id, { idleMinutes: 1 });
      if (result.state !== 'running' || !result.handle) throw new Error('did not start');
      return result.handle;
    };
    const idleFor = async (minutes: number) => {
      setSystemTime(new Date(Date.now() + minutes * 60_000));
      await new Promise((resolve) => setTimeout(resolve, 60));
    };
    try {
      const handle = await start();
      queued = [1];
      await idleFor(2);
      expect(launcher.servers(ext.id)).toHaveLength(1);
      expect(await launcher.userStop(handle, false)).toBe('busy');
      expect(await launcher.userStop(handle, true)).toBe('stopped');
      queued = [];
      await start();
      await idleFor(2);
      expect(launcher.servers(ext.id)).toEqual([]);
      const held = await start();
      launcher.hold(held);
      await idleFor(2);
      expect(launcher.servers(ext.id)).toMatchObject([{ handle: held, held: true }]);
      expect(await launcher.userStop(held, false)).toBe('stopped');
    } finally {
      queued = [];
      setSystemTime();
    }
  });

  test('turning the extension off stops the ComfyUI it started and revokes its grants', async () => {
    const folder = path.join(root, 'launcher', 'dev', LAUNCHER_ID);
    cpSync(LAUNCHER_FIXTURE, folder, { recursive: true });
    const file = path.join(folder, 'extension.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    manifest.code.ui = { entry: 'ui.js', mode: 'module' };
    manifest.code.contributes.settingsPanel = true;
    manifest.code.mcpToolPrefix = 'fixture_';
    manifest.code.tools = ['fixture_start', 'fixture_stop'].map((name) => ({
      name,
      access: 'write',
      description: name,
      input: 'input.json',
    }));
    writeFileSync(file, JSON.stringify(manifest));
    writeFileSync(path.join(folder, 'ui.js'), 'export default () => ({})');
    writeFileSync(path.join(folder, 'input.json'), '{"type":"object"}');
    const host = createExtensionHost({
      store: createExtensionStore([
        path.join(root, 'launcher', 'installed'),
        path.join(root, 'launcher', 'dev'),
      ]),
      installDir: path.join(root, 'launcher', 'installed'),
      dataDir: path.join(root, 'launcher', 'data'),
      settingsDir: path.join(root, 'launcher', 'settings'),
      trust,
      comfy: launcher,
      official: { sources: [], publisher: 'example' },
      catalog,
      studioVersion: '0.3.0',
      publishEvent: () => undefined,
      subscribeEvents: () => () => undefined,
      log: () => undefined,
    });
    hosts.push(host);
    const enabled = await host.enable(LAUNCHER_ID, {
      version: '1.0.0',
      permissions: ['comfy.launch'],
    });
    expect(enabled.settingsPanel).toBe(true);
    expect(enabled.rail).toBeNull();
    expect(
      (await host.listTools()).filter((tool) => tool.comfyStart).map((tool) => tool.name),
    ).toEqual(['fixture_start']);
    expect((await host.findTool('fixture_start'))?.comfyStart).toBe(true);
    expect((await host.findTool('fixture_stop'))?.comfyStart).toBeUndefined();
    trust.revokeComfy(LAUNCHER_ID);
    // First start: no grant yet, so the host asks the user and starts nothing.
    const asked = (await host.startComfyLauncher({})) as { state: string; requestId: string };
    expect(asked).toMatchObject({ state: 'user_action_required', reason: 'grant' });
    expect((await host.comfyLauncher())?.grantRequest?.id).toBe(asked.requestId);
    await launcher.allow(asked.requestId);
    expect(await host.startComfyLauncher({})).toMatchObject({ state: 'running', attached: false });
    const pid = spawned.at(-1)!.pid;
    expect(launcher.servers(LAUNCHER_ID)).toHaveLength(1);

    await host.disable(LAUNCHER_ID);
    expect((await host.findTool('fixture_start'))?.comfyStart).toBeUndefined();
    expect(killed).toContain(pid);
    expect(launcher.servers(LAUNCHER_ID)).toEqual([]);
    expect(trust.comfyGrants(LAUNCHER_ID)).toEqual({});

    // Deactivate during port selection, before there is a process for stopAll to see.
    const ext = { id: LAUNCHER_ID, title: 'Fixture Launcher' };
    const id = await installId('ComfyUI (inside)');
    const grant = () =>
      trust.grantComfy(ext.id, id, { label: 'inside', grantedAt: new Date().toISOString() });
    await host.enable(ext.id, { version: '1.0.0', permissions: ['comfy.launch'] });
    grant();
    const before = spawned.length;
    portCheck = async () => {
      await host.disable(ext.id);
      return true;
    };
    expect(await launchCode(launcher.start(ext, id, {}))).toBe('launcher_unavailable');
    expect(spawned).toHaveLength(before);

    // Only the first start may reach health. Revocation must win even over a late 200.
    await host.enable(ext.id, { version: '1.0.0', permissions: ['comfy.launch'] });
    grant();
    portCheck = async (port) => port !== 8188;
    const duringHealth: { concurrent?: string | null; visible?: number } = {};
    beforeHealth = async () => {
      duringHealth.visible = launcher.servers(ext.id).length;
      duringHealth.concurrent = await launchCode(launcher.start(ext, id, {}));
      stopFailure = 'refused';
      await launcher.revoke(ext.id, id);
    };
    expect(await launchCode(launcher.start(ext, id, {}))).toBe('launcher_unavailable');
    expect(duringHealth.concurrent).toBe('busy');
    expect(duringHealth.visible).toBe(0);
    expect(killed).toContain(spawned.at(-1)!.pid);
    expect(launcher.servers(ext.id)).toEqual([]);

    beforeHealth = undefined;
    grant();
    // A cancelled start pending cleanup must neither appear healthy nor allow a second process.
    expect(await launchCode(launcher.start(ext, id, {}))).toBe('busy');
    stopFailure = undefined;
    await launcher.stopAll(ext.id);
    const ready = await launcher.start(ext, id, {});
    expect(ready).toMatchObject({ state: 'running', url: 'http://127.0.0.1:8189' });
    await launcher.stopAll(ext.id);
    portCheck = async () => {
      await host.shutdown();
      return true;
    };
    expect(await launchCode(launcher.start(ext, id, {}))).toBe('launcher_unavailable');
    expect(await launchCode(launcher.start(ext, id, {}))).toBe('launcher_unavailable');
    expect(spawned).toHaveLength(before + 2);
  }, 30_000);
});
