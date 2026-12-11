import { mkdirSync } from 'node:fs';
import { Hono } from 'hono';
import { isRecord } from '../../../../packages/shared/src/types';
import { WILDCARD_MAX_RESOLVED_CHARS } from '../../../../packages/shared/src/wildcards/limits';
import { resolvePrompt } from '../../../../packages/shared/src/wildcards/resolve';
import { randomWildcardSeed } from '../../../../packages/shared/src/wildcards/rng';
import { convertForeignTokens } from '../../../../packages/shared/src/wildcards/syntax';
import type { WildcardRankContext } from '../../../../packages/shared/src/wildcards/types';
import { listInfo, type WildcardIndex } from './index';

const MAX_SEARCH_LIMIT = 50;
const MAX_PAGE = 500;
const MAX_SAMPLES = 10;

const MAX_CONTEXT_IDS = 50;

function idList(value: unknown): string[] | undefined {
  const items = typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : [];
  const ids = items
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item && item.length <= 200)
    .slice(0, MAX_CONTEXT_IDS);
  return ids.length ? ids : undefined;
}

/** The applied styles a search or roll ranks by: `<packId>/<presetId>` ids, pack ids, categories. */
export function wildcardRankContext(value: {
  presetIds?: unknown;
  packIds?: unknown;
  categories?: unknown;
}): WildcardRankContext | undefined {
  const context: WildcardRankContext = {
    presetIds: idList(value.presetIds),
    packIds: idList(value.packIds),
    categories: idList(value.categories)?.map((category) => category.toLowerCase()),
  };
  return context.presetIds || context.packIds || context.categories ? context : undefined;
}

function intParam(value: string | undefined, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(Math.max(parsed, min), max) : fallback;
}

/**
 * `/api/wildcards`: read, search and preview Wildcard Lists of every source. Nothing here writes a
 * list; `/favorites` writes only ranking state.
 */
export function createWildcardRoutes({
  index,
  openFolder,
}: {
  index: WildcardIndex;
  /** Opens a folder in the OS file manager (UI only). */
  openFolder: (folderPath: string) => Promise<void>;
}) {
  const routes = new Hono();

  routes.get('/', async (c) => {
    await index.refresh();
    const limit = intParam(c.req.query('limit'), 8, 1, MAX_SEARCH_LIMIT);
    const context = wildcardRankContext({
      presetIds: c.req.query('presetIds'),
      packIds: c.req.query('packIds'),
      categories: c.req.query('categories'),
    });
    const { forStyles, lists, keywords } = index.search(c.req.query('q') ?? '', limit, context);
    return c.json({
      revision: index.revision(),
      sources: index.sources(),
      skipped: index.skipped(),
      forStyles,
      lists,
      keywords,
    });
  });

  routes.get('/ids', async (c) => {
    await index.refresh();
    return c.json({ revision: index.revision(), lists: index.listIndex() });
  });

  routes.get('/lists/:id{.+}', async (c) => {
    await index.refresh();
    const list = index.getList(c.req.param('id'));
    if (!list) return c.json({ error: 'Unknown wildcard list.', code: 'wildcard_unknown' }, 404);
    const offset = intParam(c.req.query('offset'), 0, 0, Number.MAX_SAFE_INTEGER);
    const limit = intParam(c.req.query('limit'), 100, 1, MAX_PAGE);
    return c.json({
      list: listInfo(list),
      offset,
      limit,
      total: list.entries.length,
      entries: list.entries.slice(offset, offset + limit),
    });
  });

  // A preview roll: the same resolver intake runs, with no job and no spend.
  routes.post('/resolve', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.prompt !== 'string' ||
      !body.prompt.trim() ||
      body.prompt.length > WILDCARD_MAX_RESOLVED_CHARS
    )
      return c.json({ error: 'Send a prompt of 1 to 65,536 characters.' }, 400);
    const seed =
      typeof body.seed === 'number' && Number.isInteger(body.seed) && body.seed >= 0
        ? body.seed >>> 0
        : randomWildcardSeed();
    const count =
      typeof body.count === 'number' && Number.isInteger(body.count)
        ? Math.min(Math.max(body.count, 1), MAX_SAMPLES)
        : 3;
    await index.refresh();
    const lookup = index.lookupFor(
      isRecord(body.context) ? wildcardRankContext(body.context) : undefined,
    );
    const template = convertForeignTokens(body.prompt, index.isKnownPath).text;
    const results = Array.from({ length: count }, (_, position) => {
      const result = resolvePrompt(template, { lookup, seed, index: position });
      return { index: position, text: result.text, picks: result.picks, issues: result.issues };
    });
    const issues = results[0]?.issues ?? [];
    return c.json({
      seed,
      template,
      results: issues.length ? [] : results,
      issues,
    });
  });

  routes.post('/rescan', async (c) => {
    await index.rescan();
    return c.json({
      revision: index.revision(),
      sources: index.sources(),
      skipped: index.skipped(),
    });
  });

  // Ranking state only: a favorite list ranks above others of the same match quality.
  routes.post('/favorites', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (!isRecord(body) || typeof body.list !== 'string' || typeof body.favorite !== 'boolean')
      return c.json({ error: 'Send { list, favorite }.' }, 400);
    await index.refresh();
    if (!index.getList(body.list))
      return c.json({ error: 'Unknown wildcard list.', code: 'wildcard_unknown' }, 404);
    index.setFavorite(body.list, body.favorite);
    return c.json({ list: body.list, favorite: body.favorite });
  });

  // Opens the Wildcards folder; Studio creates it only here, when the user asks for it.
  routes.post('/reveal', async (c) => {
    const folder = index.folder();
    try {
      mkdirSync(folder, { recursive: true });
      await openFolder(folder);
      return c.json({ ok: true });
    } catch (error) {
      return c.json(
        { error: error instanceof Error ? error.message : 'Could not open the folder.' },
        500,
      );
    }
  });

  return routes;
}
