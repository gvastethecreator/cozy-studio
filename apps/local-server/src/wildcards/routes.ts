import { mkdirSync } from 'node:fs';
import { Hono } from 'hono';
import { isRecord } from '../../../../packages/shared/src/types';
import { WILDCARD_MAX_RESOLVED_CHARS } from '../../../../packages/shared/src/wildcards/limits';
import { resolvePrompt } from '../../../../packages/shared/src/wildcards/resolve';
import { randomWildcardSeed } from '../../../../packages/shared/src/wildcards/rng';
import { convertForeignTokens } from '../../../../packages/shared/src/wildcards/syntax';
import { listInfo, type WildcardIndex } from './index';

const MAX_SEARCH_LIMIT = 50;
const MAX_PAGE = 500;
const MAX_SAMPLES = 10;

function intParam(value: string | undefined, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(Math.max(parsed, min), max) : fallback;
}

/** `/api/wildcards`: read, search and preview the user's lists. Nothing here writes a list. */
export function createWildcardRoutes({
  index,
  openFolder,
}: {
  index: WildcardIndex;
  /** Opens a folder in the OS file manager (UI only). */
  openFolder: (folderPath: string) => Promise<void>;
}) {
  const routes = new Hono();

  routes.get('/', (c) => {
    const limit = intParam(c.req.query('limit'), 8, 1, MAX_SEARCH_LIMIT);
    const { lists, keywords } = index.search(c.req.query('q') ?? '', limit);
    return c.json({
      revision: index.revision(),
      sources: index.sources(),
      skipped: index.skipped(),
      lists,
      keywords,
    });
  });

  routes.get('/ids', (c) => c.json({ revision: index.revision(), lists: index.listIndex() }));

  routes.get('/lists/:id{.+}', (c) => {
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
    const template = convertForeignTokens(body.prompt, index.isKnownPath).text;
    const results = Array.from({ length: count }, (_, position) => {
      const result = resolvePrompt(template, { lookup: index.lookup, seed, index: position });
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

  routes.post('/rescan', (c) => {
    index.rescan();
    return c.json({
      revision: index.revision(),
      sources: index.sources(),
      skipped: index.skipped(),
    });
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
