import { mkdirSync } from 'node:fs';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { HELPER_ID_PATTERN, HELPER_MAX_IDS } from '../../../../packages/shared/src/helpers/limits';
import type { HelperMatchContext } from '../../../../packages/shared/src/helpers/types';
import { HelperRequestError, type HelperIndex } from './index';

const MAX_CONTEXT_IDS = 50;

function idList(value: unknown, max = MAX_CONTEXT_IDS): string[] | undefined {
  const items = typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : [];
  const ids = items
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item && item.length <= 270)
    .slice(0, max);
  return ids.length ? ids : undefined;
}

/**
 * A match context from a query string (comma lists) or an object (string arrays), checked: at most
 * 50 ids a field, each at most 270 characters, and one recipe id.
 */
export function helperMatchContext(value: unknown): HelperMatchContext {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const recipeId = typeof input.recipeId === 'string' ? input.recipeId.trim() : '';
  const presetIds = idList(input.presetIds);
  const packIds = idList(input.packIds);
  const categories = idList(input.categories);
  const lists = idList(input.lists);
  return {
    ...(presetIds && { presetIds }),
    ...(packIds && { packIds }),
    ...(categories && { categories: categories.map((item) => item.toLowerCase()) }),
    ...(recipeId && recipeId.length <= 200 && { recipeId }),
    ...(lists && { lists }),
  };
}

function answerError(c: Context, error: unknown) {
  if (error instanceof HelperRequestError)
    return c.json({ error: error.message, code: error.code }, error.status);
  throw error;
}

/**
 * `/api/helpers`: list, match and read helpers (ADR 0021). Everything here reads; Settings turns
 * helpers off through Studio Settings, and nothing writes a helper file.
 */
export function createHelperRoutes({
  index,
  openFolder,
}: {
  index: HelperIndex;
  /** Opens a folder in the OS file manager (UI only). */
  openFolder: (folderPath: string) => Promise<void>;
}) {
  const routes = new Hono();

  // Every helper, and with a context the ones that apply. `text=1` adds each match's Brief and
  // recipe lines, for Create's helper popover.
  routes.get('/', async (c) => {
    await index.refresh();
    const context = helperMatchContext(c.req.query());
    const withText = c.req.query('text') === '1';
    const matches = await index.match(context);
    // `byPreset=1`: what applies to each preset alone, for studio_find_styles.
    const byPreset =
      c.req.query('byPreset') === '1' && context.presetIds?.length
        ? await index.perPreset(context.presetIds)
        : undefined;
    return c.json({
      ...(byPreset && { byPreset }),
      revision: index.revision(),
      sources: index.sources(),
      skipped: index.skipped(),
      helpers: index.list(),
      matches: withText
        ? matches.map((found) => {
            const helper = index.peek(found.id)!;
            return { ...found, brief: helper.brief, recipes: helper.recipes };
          })
        : matches,
    });
  });

  // One block inside a token budget, for small local models and agents.
  routes.get('/context', async (c) => {
    const ids = idList(c.req.query('ids'), HELPER_MAX_IDS + 1);
    if (ids && (ids.length > HELPER_MAX_IDS || !ids.every((id) => HELPER_ID_PATTERN.test(id))))
      return c.json({ error: `Send at most ${HELPER_MAX_IDS} ids like <source>:<name>.` }, 400);
    const budget = c.req.query('budget');
    const context = helperMatchContext(c.req.query());
    try {
      return c.json(
        await index.context({
          ...(Object.keys(context).length && { context }),
          ...(ids && { ids }),
          ...(budget !== undefined && { budget: Number(budget) || undefined }),
        }),
      );
    } catch (error) {
      return answerError(c, error);
    }
  });

  routes.post('/rescan', async (c) => {
    await index.rescan();
    return c.json({
      revision: index.revision(),
      sources: index.sources(),
      skipped: index.skipped(),
    });
  });

  // Opens the Helpers folder; Studio creates it only here, when the user asks for it.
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

  routes.get('/:id{.+}', async (c) => {
    const id = c.req.param('id');
    const depth = c.req.query('depth') === 'full' ? 'full' : 'brief';
    try {
      return c.json(await index.read(id, depth));
    } catch (error) {
      return answerError(c, error);
    }
  });

  return routes;
}
