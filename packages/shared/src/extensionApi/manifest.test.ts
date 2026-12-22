import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkComfyModelRequirements } from '../comfyModels';
import { parseCodeExtensionManifest } from './manifest';
import { parseComfyModelCatalog, parseProviderPresetFile } from './providerPresets';

type Manifest = Record<string, unknown> & { code: Record<string, unknown> };
const readFixture = (id: string) =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../../apps/local-server/test-fixtures/extensions/${id}/extension.json`,
        import.meta.url,
      ),
      'utf8',
    ),
  ) as Manifest;
const fixture = readFixture('example.fixture-ext');
const readFixtureFile = (id: string, file: string) =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../../apps/local-server/test-fixtures/extensions/${id}/${file}`,
        import.meta.url,
      ),
      'utf8',
    ),
  ) as Record<string, unknown>;
const workflowFixture = readFixture('example.fixture-workflow');
const [poster] = (workflowFixture.code.contributes as { workflows: Record<string, unknown>[] })
  .workflows;

const withCode = (patch: Record<string, unknown>, base: Manifest = fixture) => ({
  ...base,
  code: { ...base.code, ...patch },
});
const withWorkflow = (patch: Record<string, unknown>, code: Record<string, unknown> = {}) =>
  withCode({ ...code, contributes: { workflows: [{ ...poster, ...patch }] } }, workflowFixture);
const providerSlot = {
  slot: 'apiKey',
  labelKey: 'ext.example-fixture.apiKey',
  hosts: ['api.vendor.example'],
  methods: ['POST'],
  pathPrefixes: ['/v1/images/'],
  inject: { header: 'Authorization', format: 'Bearer {secret}' },
};
const withProvider = (patch: Record<string, unknown>, credential = providerSlot) =>
  withCode({
    permissions: ['providers.contribute', 'credentials.broker'],
    ui: undefined,
    tools: undefined,
    contributes: {
      providers: [
        {
          id: 'example.fixture-ext/image',
          manifest: 'providers/image.json',
          credentials: [credential],
          ...patch,
        },
      ],
    },
  });

describe('parseCodeExtensionManifest', () => {
  it('accepts the fixture extensions', () => {
    expect(parseCodeExtensionManifest(fixture)).toMatchObject({ ok: true });
    const labels = { en: 'Notes', es: 'Notas' };
    const contributes = {
      keepMounted: true,
      imageBadge: { path: 'notes/images', labels },
      viewActions: [
        { id: 'notes', placements: ['header', 'image', 'page'], labels, target: 'dock' },
      ],
    };
    expect(parseCodeExtensionManifest(withCode({ contributes })).ok).toBe(true);
    expect(parseCodeExtensionManifest(withCode({ contributes, permissions: [] })).ok).toBe(false);
    expect(
      parseCodeExtensionManifest(
        withCode({ contributes: { ...contributes, imageBadge: { path: '../private', labels } } }),
      ).ok,
    ).toBe(false);
    expect(parseCodeExtensionManifest(withCode({ permissions: ['generation.submit'] })).ok).toBe(
      false,
    );
    expect(
      parseCodeExtensionManifest(withCode({ permissions: ['catalog.read', 'generation.submit'] }))
        .ok,
    ).toBe(true);
    expect(parseCodeExtensionManifest(withProvider({}))).toMatchObject({ ok: true });
    expect(
      parseCodeExtensionManifest(
        withCode({
          ui: undefined,
          permissions: ['catalog.read', 'storage', 'runtime'],
          contributes: { librarySearch: true },
          runtime: { kind: 'files', catalog: 'runtime/catalog.json', downloadsOnInstall: false },
        }),
      ).ok,
    ).toBe(true);
    // API 1.19.0: a files runtime has no engine, so it needs only the permission and a UI.
    expect(
      parseCodeExtensionManifest(
        withCode({
          permissions: ['storage', 'runtime'],
          runtime: { kind: 'files', catalog: 'runtime/catalog.json', downloadsOnInstall: false },
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(parseCodeExtensionManifest(workflowFixture)).toMatchObject({ ok: true });
    // Stored Character Lab links are validated by their manifest, without a Studio module list.
    const labViews = [
      ['character-poses', 'poses'],
      ['character-sprites', 'spritesheets'],
      ['character-scenes', 'scenes'],
      ['character-variants', 'special'],
      ['character-transforms', 'effects'],
    ].map(([alias, mode]) => ({ alias, mode, labels: poster.labels }));
    const lab = {
      recipeId: 'character-lab',
      aliases: labViews.map((view) => view.alias),
      views: labViews,
    };
    expect(parseCodeExtensionManifest(withWorkflow(lab))).toMatchObject({ ok: true });
    expect(parseCodeExtensionManifest(withWorkflow({ ...lab, views: lab.views.slice(1) })).ok).toBe(
      false,
    );
    const sketch = readFixtureFile('example.fixture-workflow', 'sketch.aliases.json');
    const views = ['outline', 'shade'].map((mode) => ({
      mode,
      alias: 'fixture-' + mode,
      labels: poster.labels,
      card: 'assets/' + mode + '.webp',
      defaults: { strength: 1 },
      actions: ['draw'],
      sheetFillParam: 'color',
    }));
    const workflows = (workflowFixture.code.contributes as { workflows: Record<string, unknown>[] })
      .workflows;
    const updated = workflows.map((item) =>
      item.recipeId === sketch.recipeId ? { ...item, ...sketch, views } : item,
    );
    expect(
      parseCodeExtensionManifest(
        withCode({ contributes: { workflows: updated } }, workflowFixture),
      ),
    ).toMatchObject({ ok: true });
    expect(
      parseCodeExtensionManifest(withWorkflow({ ...sketch, views: [views[0], views[0]] })).ok,
    ).toBe(false);
    expect(
      parseCodeExtensionManifest(
        withWorkflow({ ...sketch, views: [views[0], { ...views[1], card: '../file.png' }] }),
      ).ok,
    ).toBe(false);
    const action = { title: 'Drawing', single: 'Draw', many: 'Draw several', edit: 'Edit' };
    expect(
      parseCodeExtensionManifest(
        withWorkflow({ composer: { dock: 'studio', trackedAction: { en: action } } }),
      ).ok,
    ).toBe(true);
    expect(
      parseCodeExtensionManifest(
        withWorkflow({
          composer: { dock: 'studio', trackedAction: { en: { ...action, edit: '' } } },
        }),
      ).ok,
    ).toBe(false);
    const pixels = {
      studioApi: '^1.34.0',
      permissions: ['workflows.contribute', 'workflows.pixels'],
      ui: { entry: 'ui/index.js', mode: 'module' },
    };
    const source = { dock: 'studio', sourceFirst: true, sourceRequired: { en: 'Choose an image' } };
    expect(parseCodeExtensionManifest(withWorkflow({ composer: source })).ok).toBe(true);
    expect(
      parseCodeExtensionManifest(withWorkflow({ composer: source, references: { max: 0 } })).ok,
    ).toBe(false);
    expect(
      parseCodeExtensionManifest(
        withWorkflow({ composer: { ...source, sourceRequired: { en: '' } } }),
      ).ok,
    ).toBe(false);
    const editor = { composer: { sourceFirst: true }, sourcePixels: 'input' };
    expect(parseCodeExtensionManifest(withWorkflow(editor, pixels)).ok).toBe(true);
    const edit = { ...editor, references: { max: 2 }, reviewedEdit: { guide: true, mask: true } };
    const rule = { when: { transparent: true }, ifUnset: true, background: 'transparent' };
    expect(
      parseCodeExtensionManifest(
        withWorkflow(
          {
            ...edit,
            output: { backgroundRules: [rule] },
          },
          { ...pixels, studioApi: '^1.35.0' },
        ),
      ).ok,
    ).toBe(true);
    const steps = { ...edit, reviewedEdit: { ...edit.reviewedEdit, steps: true } };
    expect(
      parseCodeExtensionManifest(withWorkflow(steps, { ...pixels, studioApi: '^1.36.0' })).ok,
    ).toBe(true);
    const pair = { ...editor, sourcePixels: 'input-and-guide', references: { max: 2 } };
    expect(parseCodeExtensionManifest(withWorkflow(pair, pixels)).ok).toBe(true);
    for (const invalid of [
      withWorkflow(editor),
      withWorkflow({ ...steps, reviewedEdit: { steps: 5 } }, pixels),
      withWorkflow({ ...steps, sourcePixels: undefined }, pixels),
      withWorkflow({ ...edit, sourcePixels: undefined }, pixels),
      withWorkflow({ ...edit, references: { max: 1 } }, pixels),
      withWorkflow({ ...edit, reviewedEdit: { input: true } }, pixels),
      withWorkflow({ output: { backgroundRules: [{ ...rule, when: {} }] } }),
      withWorkflow({ output: { backgroundRules: Array(17).fill(rule) } }),
      withWorkflow({}, pixels),
      withWorkflow(editor, { ...pixels, ui: undefined }),
      withWorkflow({ ...editor, sourcePixels: 'input-and-guide' }, pixels),
      withWorkflow({ ...editor, sourcePixels: 'all' }, pixels),
      withWorkflow({ ...editor, composer: {} }, pixels),
    ])
      expect(parseCodeExtensionManifest(invalid).ok).toBe(false);
    for (const dock of ['studio', 'workflow']) {
      expect(parseCodeExtensionManifest(withWorkflow({ composer: { dock } }))).toMatchObject({
        ok: true,
      });
    }
    expect(parseCodeExtensionManifest(readFixture('example.fixture-prompts'))).toMatchObject({
      ok: true,
    });
  });

  it.each([
    ['an unknown permission', withCode({ permissions: ['storage', 'secrets'] }), 'subset'],
    [
      'a provider outside its namespace',
      withProvider({ id: 'other.ext/image' }),
      'scoped providers',
    ],
    [
      'a duplicate credential',
      withProvider({ credentials: [providerSlot, providerSlot] }),
      'credential destinations',
    ],
    [
      'a wildcard host',
      withProvider({}, { ...providerSlot, hosts: ['*.vendor.example'] }),
      'credential destinations',
    ],
    [
      'a numeric address',
      withProvider({}, { ...providerSlot, hosts: ['127.0.0.1'] }),
      'credential destinations',
    ],
    [
      'a path traversal',
      withProvider({}, { ...providerSlot, pathPrefixes: ['/v1/%2e%2e/'] }),
      'credential destinations',
    ],
    [
      'a custom injection',
      withProvider({}, { ...providerSlot, inject: { header: 'Cookie', format: '{secret}' } }),
      'credential destinations',
    ],
    [
      'a provider without the broker grant',
      withCode({ permissions: ['providers.contribute'] }, withProvider({})),
      'credentials.broker',
    ],
    [
      'model task without its feature',
      withWorkflow({ tasks: { default: 'model_generate', supported: ['model_generate'] } }),
      'model_output',
    ],
    [
      'aliases of another publisher',
      withWorkflow({ aliases: ['other.example/outline'] }),
      'aliases',
    ],
    ['duplicate aliases', withWorkflow({ aliases: ['fixture-shade', 'fixture-shade'] }), 'aliases'],
    ['alias shadows a recipe', withWorkflow({ aliases: [poster.recipeId] }), 'duplicate'],
    ['core route alias', withWorkflow({ aliases: ['styles'] }), 'aliases'],
    [
      'saving to the Library without a source to read',
      withCode({ permissions: ['library.save'] }),
      'library.save needs',
    ],
    ['image processing without storage', withCode({ permissions: ['images.process'] }), 'storage'],
    [
      'the reserved iframe mode',
      withCode({ ui: { entry: 'ui/index.js', mode: 'iframe' } }),
      'reserved',
    ],
    [
      'a translation without a title',
      { ...fixture, labels: { es: { description: 'Un ejemplo.' } } },
      'labels.es',
    ],
    ['a reserved tool prefix', withCode({ mcpToolPrefix: 'studio_' }), 'reserved by Studio'],
    [
      'a tool outside its prefix',
      withCode({
        tools: [
          { name: 'other_echo', access: 'read', description: 'x', input: 'schemas/echo.json' },
        ],
      }),
      'must start with fixture_',
    ],
    ['a path that escapes the folder', withCode({ server: '../server.js' }), 'relative .js path'],
    [
      'a runtime without its permission',
      withCode({
        runtime: {
          kind: 'llama-server',
          catalog: 'runtime/catalog.json',
          downloadsOnInstall: false,
        },
      }),
      'runtime permission',
    ],
    [
      'a files runtime without a UI to read it',
      withCode({
        ui: undefined,
        permissions: ['storage', 'runtime'],
        runtime: { kind: 'files', catalog: 'runtime/catalog.json', downloadsOnInstall: false },
      }),
      'needs a ui entry',
    ],
    ['workflows without their permission', withWorkflow({}, { permissions: [] }), 'permission'],
    [
      'runs without their permissions',
      withWorkflow({ runs: { paramsKey: 'runId' } }),
      'workflows.runs',
    ],
    [
      'a frame sequence without catalog access',
      withWorkflow({ composer: { sequence: true }, references: { max: 2 } }),
      'catalog.read',
    ],
    ['a dock without an owner', withWorkflow({ composer: { dock: true } }), 'composer.dock'],
    ['a string composer flag', withWorkflow({ composer: { sourceFirst: 'false' } }), 'composer'],
    ['a string sheet flag', withWorkflow({ output: { sheetFill: 'false' } }), 'sheetFill'],
    [
      'a workflow id of another extension',
      withWorkflow({ recipeId: 'example.other/poster' }),
      'example.fixture-workflow/<name>',
    ],
    [
      'a helper path that is not a SKILL.md',
      withCode({ contributes: { helpers: ['helpers/notes.md'] } }),
      '<name>/SKILL.md',
    ],
    [
      'a workflow helper that is not an id',
      withWorkflow({ helpers: ['notes'] }),
      '<source>:<name>',
    ],
    [
      'an MCP workflow without a server',
      withWorkflow({}, { server: undefined, ui: { entry: 'ui/index.js', mode: 'module' } }),
      'must be ui-only',
    ],
  ])('refuses %s', (_label, manifest, issue) => {
    const parsed = parseCodeExtensionManifest(manifest);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.issues.join('; ')).toContain(issue);
  });

  it('reads a presets-only extension and resolves its preset against the model catalog', () => {
    const presets = readFixture('example.fixture-presets');
    expect(parseCodeExtensionManifest(presets)).toMatchObject({ ok: true });
    // Without presets, an extension still needs a server or a UI.
    expect(parseCodeExtensionManifest(withCode({ contributes: {} }, presets))).toMatchObject({
      ok: false,
    });
    const catalog = parseComfyModelCatalog(
      readFixtureFile('example.fixture-presets', 'models/catalog.json'),
    );
    if (!catalog.ok) throw new Error(catalog.issues.join('; '));
    const file = readFixtureFile(
      'example.fixture-presets',
      'presets/fixture-quick.cozy-provider.json',
    );
    const parsed = parseProviderPresetFile(file, 'fixture-quick', catalog.catalog);
    if (!parsed.ok) throw new Error(parsed.issues.join('; '));
    const [requirement] = parsed.descriptor.modelFiles ?? [];
    expect(requirement?.files[0]).toMatchObject({ size: 1048576, commercial: true });
    // ComfyUI lists linked files with their subfolder; the check matches by file name.
    expect(
      checkComfyModelRequirements(
        [requirement!],
        new Map([[requirement!.ref, ['starters\\example-fixture-model.safetensors']]]),
      )[0],
    ).toMatchObject({
      state: 'present',
      listedName: 'starters\\example-fixture-model.safetensors',
    });
    expect(parseProviderPresetFile(file, 'fixture-quick', null)).toMatchObject({
      ok: false,
      issues: [expect.stringContaining("not in the extension's model catalog")],
    });
  });
});
