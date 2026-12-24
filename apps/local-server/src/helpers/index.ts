// The in-memory helper index (ADR 0021). The user's folder is rescanned on start, on rescan, and
// on a read when a cheap stat pass (at most once every 2 s) finds a change; pack and extension
// helpers are reread when their manifests change. No watcher. A helper never changes a prompt, a
// job or a setting: every call here only reads.
import path from 'node:path';
import type { HelperSettings } from '../../../../packages/shared/src/studioSettings';
import { coreHelper } from '../../../../packages/shared/src/helpers/coreHelper';
import {
  HELPER_DEFAULT_BUDGET,
  HELPER_MAX_BUDGET,
  HELPER_MAX_IDS,
} from '../../../../packages/shared/src/helpers/limits';
import { estimateTokens } from '../../../../packages/shared/src/helpers/skillFile';
import type {
  Helper,
  HelperContextBlock,
  HelperContextRequest,
  HelperDepth,
  HelperErrorCode,
  HelperInfo,
  HelperMatchContext,
  HelperMatchReason,
  HelperMatchSummary,
  HelperSourceKind,
  HelperText,
} from '../../../../packages/shared/src/helpers/types';
import { buildHelperContextBlock, matchHelpers } from './match';
import type { PresetFactsReader } from './presetFacts';
import {
  HELPERS_FOLDER_NAME,
  helperFolderSignature,
  scanUserHelpers,
  type ExtensionHelperReader,
  type HelperSkip,
  type HelperSourceScan,
} from './sources';

const STAT_INTERVAL_MS = 2_000;
const KIND_RANK: Record<HelperSourceKind, number> = { user: 0, pack: 1, extension: 2, core: 3 };

export interface HelperSourceSummary {
  id: string;
  kind: HelperSourceKind;
  title: string;
  version: string | null;
  packId: string | null;
  helperCount: number;
  skipped: HelperSkip[];
}

export interface HelperListItem extends HelperInfo {
  enabled: boolean;
  pinned: boolean;
}

export class HelperRequestError extends Error {
  constructor(
    readonly code: HelperErrorCode,
    message: string,
    readonly status: 404 | 409,
  ) {
    super(message);
  }
}

export function helperInfo(helper: Helper): HelperInfo {
  const { brief: _brief, body: _body, recipes: _recipes, ...info } = helper;
  return info;
}

const DEFAULT_SETTINGS: HelperSettings = { disabled: [], pinned: [] };

export function createHelperIndex({
  readDataFolder,
  extensions,
  presets,
  workflowHelpers,
  readSettings = () => DEFAULT_SETTINGS,
  now = Date.now,
}: {
  /** The Studio Data Folder; user helpers live in its `Helpers` folder. */
  readDataFolder: () => string;
  /** Helpers of installed style packs and code extensions; absent in tests. */
  extensions?: ExtensionHelperReader;
  /** Categories and notes of applied presets. */
  presets?: PresetFactsReader;
  /** The `helpers` of a workflow's manifest entry, by recipe id. */
  workflowHelpers?: (recipeId: string) => Promise<readonly string[]>;
  readSettings?: () => HelperSettings;
  now?: () => number;
}) {
  let revision = 0;
  let user: { dir: string; signature: string; scan: HelperSourceScan } | null = null;
  let lastCheck = 0;
  let extensionSources: HelperSourceScan[] = [];
  let packAliases: ReadonlyMap<string, string> = new Map();
  let extensionSignature: string | null = null;
  let lastRefresh = 0;
  let refreshing: Promise<void> | null = null;
  let state: { key: number; helpers: Helper[]; byId: Map<string, Helper> } | null = null;

  const folder = () => path.join(readDataFolder(), HELPERS_FOLDER_NAME);
  const core: HelperSourceScan = {
    id: 'core',
    kind: 'core',
    title: 'Cozy Studio',
    version: null,
    packId: null,
    order: 0,
    helpers: [coreHelper()],
    skipped: [],
  };

  function scanUser(dir: string) {
    user = { dir, signature: helperFolderSignature(dir), scan: scanUserHelpers(dir) };
    revision += 1;
    lastCheck = now();
  }

  function userScan() {
    const dir = folder();
    if (!user || user.dir !== dir) scanUser(dir);
    else if (now() - lastCheck >= STAT_INTERVAL_MS) {
      lastCheck = now();
      if (helperFolderSignature(dir) !== user.signature) scanUser(dir);
    }
    return user!.scan;
  }

  function allSources() {
    return [
      userScan(),
      ...[...extensionSources].sort(
        (a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.order - b.order,
      ),
      core,
    ];
  }

  function current() {
    const sources = allSources();
    if (state && state.key === revision) return state;
    const helpers = sources.flatMap((source) => source.helpers);
    return (state = { key: revision, helpers, byId: new Map(helpers.map((h) => [h.id, h])) });
  }

  async function readExtensions(force: boolean) {
    if (!extensions) return;
    const signature = await extensions.signature();
    if (!force && signature === extensionSignature) return;
    const read = await extensions.read();
    extensionSources = read.sources;
    packAliases = read.packAliases;
    extensionSignature = signature;
    revision += 1;
  }

  /** Rereads pack and extension helpers when an extension changed; at most once every 2 s. */
  function refresh(force = false): Promise<void> {
    if (!extensions) return Promise.resolve();
    if (!force && now() - lastRefresh < STAT_INTERVAL_MS && extensionSignature !== null)
      return refreshing ?? Promise.resolve();
    lastRefresh = now();
    const run = (refreshing ?? Promise.resolve())
      .then(() => readExtensions(force))
      .catch(() => {
        /* An unreadable extension folder keeps the last helpers. */
      })
      .finally(() => {
        if (refreshing === run) refreshing = null;
      });
    refreshing = run;
    return run;
  }

  const settings = () => readSettings();
  const disabledSet = () => new Set(settings().disabled);

  function find(id: string): Helper {
    const helper = current().byId.get(id);
    if (!helper) throw new HelperRequestError('helper_not_found', `Unknown helper ${id}.`, 404);
    if (disabledSet().has(id))
      throw new HelperRequestError(
        'helper_disabled',
        `The user turned ${id} off in Settings > Wildcards & helpers.`,
        409,
      );
    return helper;
  }

  /** Adds the categories of the applied presets, so callers may send preset ids alone. */
  async function enrich(context: HelperMatchContext): Promise<HelperMatchContext> {
    if (!context.presetIds?.length || !presets) return context;
    const facts = await presets.read(context.presetIds).catch(() => []);
    const categories = new Set((context.categories ?? []).map((item) => item.toLowerCase()));
    for (const fact of facts) if (fact.category) categories.add(fact.category.toLowerCase());
    return { ...context, categories: [...categories] };
  }

  async function match(context: HelperMatchContext = {}): Promise<HelperMatchSummary[]> {
    await refresh();
    const enriched = await enrich(context);
    const defaults =
      context.recipeId && workflowHelpers
        ? await workflowHelpers(context.recipeId).catch(() => [])
        : [];
    const { helpers, byId } = current();
    return matchHelpers(helpers, enriched, {
      ...matchOptions(),
      pinned: settings().pinned,
      workflowDefaults: defaults,
    }).map((found) => ({ ...helperInfo(byId.get(found.id)!), match: found }));
  }

  function matchOptions() {
    return {
      disabled: disabledSet(),
      packAliases,
      sourcePackIds: new Map(
        extensionSources
          .filter((source) => source.packId)
          .map((source) => [source.id, source.packId!]),
      ),
    };
  }

  /**
   * For each `<packId>/<presetId>`: the helpers written for that preset, its category or its pack
   * (no pins, no generic helper), and the preset's own notes when the pack provides them.
   */
  async function perPreset(presetIds: readonly string[]) {
    await refresh();
    const facts = presets ? await presets.read(presetIds).catch(() => []) : [];
    const { helpers } = current();
    const options = { ...matchOptions(), pinned: [], workflowDefaults: [] };
    return Object.fromEntries(
      facts.map((fact) => [
        fact.presetId,
        {
          helperIds: matchHelpers(
            helpers,
            {
              presetIds: [fact.presetId],
              ...(fact.category && { categories: [fact.category.toLowerCase()] }),
            },
            options,
          )
            .filter((found) => found.reason !== 'generic')
            .map((found) => found.id),
          useWhen: fact.useWhen,
          avoidWhen: fact.avoidWhen,
          examples: fact.examples,
        },
      ]),
    );
  }

  function text(helper: Helper, depth: HelperDepth): HelperText {
    const body = depth === 'full' ? helper.body : helper.brief;
    return {
      helper: helperInfo(helper),
      depth,
      tokens: estimateTokens(body),
      text: body,
      recipes: helper.recipes,
    };
  }

  return {
    folder,
    refresh,
    perPreset,
    revision: () => {
      current();
      return revision;
    },
    async rescan() {
      scanUser(folder());
      await refresh(true);
      return revision;
    },
    sources(): HelperSourceSummary[] {
      return allSources().map((source) => ({
        id: source.id,
        kind: source.kind,
        title: source.title,
        version: source.version,
        packId: source.packId,
        helperCount: source.helpers.length,
        skipped: source.skipped,
      }));
    },
    /** Every helper with its on/off state, disabled ones included. */
    list(): HelperListItem[] {
      const disabled = disabledSet();
      const pinned = new Set(settings().pinned);
      return current().helpers.map((helper) => ({
        ...helperInfo(helper),
        enabled: !disabled.has(helper.id),
        pinned: pinned.has(helper.id),
      }));
    },
    /** One helper with its text, whatever its state, for Settings; null when unknown. */
    peek: (id: string): Helper | null => current().byId.get(id) ?? null,
    match,
    /** The Brief or the full body; throws `helper_not_found` or `helper_disabled`. */
    async read(id: string, depth: HelperDepth = 'brief'): Promise<HelperText> {
      await refresh();
      return text(find(id), depth);
    },
    /** One block inside a budget: explicit ids first, then matches by score. */
    async context(request: HelperContextRequest): Promise<HelperContextBlock> {
      await refresh();
      const budget = Math.min(
        Math.max(Math.trunc(request.budget ?? HELPER_DEFAULT_BUDGET), 1),
        HELPER_MAX_BUDGET,
      );
      const ids = [...new Set(request.ids ?? [])].slice(0, HELPER_MAX_IDS);
      const ordered: { helper: Helper; reason: HelperMatchReason; depth?: HelperDepth }[] = ids.map(
        (id) => ({ helper: find(id), reason: 'requested' as const }),
      );
      const seen = new Set(ids);
      if (request.context)
        for (const found of await match(request.context)) {
          if (seen.has(found.id)) continue;
          seen.add(found.id);
          ordered.push({ helper: current().byId.get(found.id)!, reason: found.match.reason });
        }
      const notes = request.context?.presetIds?.length
        ? await (presets?.read(request.context.presetIds).catch(() => []) ?? [])
        : [];
      return buildHelperContextBlock(ordered, budget, notes);
    },
    /** Every helper folder or file Studio skipped, with its reason. */
    skipped(): HelperSkip[] {
      return allSources().flatMap((source) =>
        source.skipped.map((skip) => ({ ...skip, path: `${source.id}/${skip.path}` })),
      );
    },
  };
}

export type HelperIndex = ReturnType<typeof createHelperIndex>;
