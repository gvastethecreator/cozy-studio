import { mkdirSync } from 'node:fs';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { isRecord } from '../../../../packages/shared/src/types';
import {
  WILDCARD_COMBINATION_JOB_LIMIT,
  WILDCARD_MAX_RESOLVED_CHARS,
} from '../../../../packages/shared/src/wildcards/limits';
import { instructionPlan } from '../../../../packages/shared/src/wildcards/resolve';
import { randomWildcardSeed } from '../../../../packages/shared/src/wildcards/rng';
import { serverText } from '../../../../packages/shared/src/serverMessages';
import { convertForeignTokens } from '../../../../packages/shared/src/wildcards/syntax';
import type { WildcardRankContext } from '../../../../packages/shared/src/wildcards/types';
import { listInfo, type WildcardIndex } from './index';
import { saveTemplateEntry } from './savedTemplates';
import { addStarterLists } from './starterLists';
import {
  exportWildcards,
  importWildcards,
  importWildcardUpload,
  WILDCARD_UPLOAD_MAX_BYTES,
} from './transfer';
import { readUserList, saveUserList, WildcardFileError } from './userLists';

/** Do not put a filesystem exception (which can contain an absolute path) on the wire. */
function fileError(error: unknown) {
  return error instanceof WildcardFileError
    ? Response.json(
        { error: error.message, errorText: error.text, code: error.code, file: error.file },
        { status: error.status },
      )
    : Response.json(
        {
          error: 'Studio could not access the wildcard files.',
          errorText: serverText('wildcard.io'),
          code: 'wildcard_io',
        },
        { status: 500 },
      );
}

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

/**
 * The applied styles a search or roll ranks by: `<packId>/<presetId>` ids, pack ids, categories,
 * and the lists active helpers recommend.
 */
export function wildcardRankContext(value: {
  presetIds?: unknown;
  packIds?: unknown;
  categories?: unknown;
  lists?: unknown;
}): WildcardRankContext | undefined {
  const context: WildcardRankContext = {
    presetIds: idList(value.presetIds),
    packIds: idList(value.packIds),
    categories: idList(value.categories)?.map((category) => category.toLowerCase()),
    lists: idList(value.lists),
  };
  return context.presetIds || context.packIds || context.categories || context.lists
    ? context
    : undefined;
}

function intParam(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return value !== undefined && value !== null && value !== '' && Number.isInteger(parsed)
    ? Math.min(Math.max(parsed, min), max)
    : fallback;
}

/** Lists and keywords that match `q`, ranked by the applied styles (route and `ctx.wildcards`). */
export async function searchWildcardIndex(
  index: WildcardIndex,
  query: { q?: unknown; limit?: unknown; context?: WildcardRankContext },
) {
  await index.refresh();
  const limit = intParam(query.limit, 8, 1, MAX_SEARCH_LIMIT);
  return index.search(typeof query.q === 'string' ? query.q : '', limit, query.context);
}

/** One page of a list's entries; null for an unknown list. */
export async function readWildcardPage(
  index: WildcardIndex,
  id: string,
  page: { q?: unknown; offset?: unknown; limit?: unknown } = {},
) {
  await index.refresh();
  const list = index.getList(id);
  if (!list) return null;
  const q = typeof page.q === 'string' ? page.q.trim().toLowerCase() : '';
  const entries = q
    ? list.entries.filter((entry) => entry.text.toLowerCase().includes(q))
    : list.entries;
  const offset = intParam(page.offset, 0, 0, Number.MAX_SAFE_INTEGER);
  const limit = intParam(page.limit, 100, 1, MAX_PAGE);
  return {
    list: listInfo(list),
    offset,
    limit,
    total: entries.length,
    entries: entries.slice(offset, offset + limit),
  };
}

/**
 * A preview roll: the same resolver intake runs, with no job and no spend. `everyCombination`
 * returns one result per combination (at most 16) instead of `count` random ones.
 */
export async function rollWildcards(
  index: WildcardIndex,
  input: {
    prompt: string;
    instructions?: string[];
    seed?: unknown;
    count?: unknown;
    mode?: unknown;
    context?: WildcardRankContext;
  },
) {
  const seed =
    typeof input.seed === 'number' && Number.isInteger(input.seed) && input.seed >= 0
      ? input.seed >>> 0
      : randomWildcardSeed();
  await index.refresh();
  const lookup = index.lookupFor(input.context);
  const folder = index.lookupFolderFor(input.context);
  const template = convertForeignTokens(input.prompt, index.isKnownPath).text;
  const combinations = instructionPlan(
    [
      template,
      ...(input.instructions ?? []).map(
        (text) => convertForeignTokens(text, index.isKnownPath).text,
      ),
    ],
    { lookup, folder },
  );
  const every = input.mode === 'everyCombination';
  const count = every
    ? Math.min(combinations.count, WILDCARD_COMBINATION_JOB_LIMIT)
    : intParam(input.count, 3, 1, MAX_SAMPLES);
  const results = Array.from({ length: count }, (_, position) => {
    const results = combinations.resolve(seed, position, every ? position : undefined);
    const result = results[0]!;
    return {
      index: position,
      text: result.text,
      picks: result.picks,
      issues: results.flatMap((item) => item.issues),
    };
  });
  const issues = results.find((result) => result.issues.length)?.issues ?? [];
  return {
    seed,
    template,
    combinations: {
      count: combinations.count,
      tooMany: combinations.tooMany,
      limit: WILDCARD_COMBINATION_JOB_LIMIT,
    },
    results: issues.length ? [] : results,
    issues,
  };
}

/**
 * `/api/wildcards`: read, search and preview Wildcard Lists of every source. Nothing here edits a
 * list; `/favorites` writes only ranking state and `/templates` appends one saved template.
 */
export function createWildcardRoutes({
  index,
  openFolder,
  readImportRoots,
}: {
  index: WildcardIndex;
  readImportRoots: () => string[];
  /** Opens a folder in the OS file manager (UI only). */
  openFolder: (folderPath: string) => Promise<void>;
}) {
  const routes = new Hono();

  routes.get('/', async (c) => {
    const context = wildcardRankContext({
      presetIds: c.req.query('presetIds'),
      packIds: c.req.query('packIds'),
      categories: c.req.query('categories'),
      lists: c.req.query('lists'),
    });
    const { forStyles, lists, keywords } = await searchWildcardIndex(index, {
      q: c.req.query('q'),
      limit: c.req.query('limit'),
      context,
    });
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
    const page = await readWildcardPage(index, c.req.param('id'), {
      q: c.req.query('q'),
      offset: c.req.query('offset'),
      limit: c.req.query('limit'),
    });
    if (!page)
      return c.json(
        {
          error: 'Unknown wildcard list.',
          errorText: serverText('wildcard.unknown'),
          code: 'wildcard_unknown',
        },
        404,
      );
    return c.json(page);
  });

  // A preview roll: the same resolver intake runs, with no job and no spend.
  routes.post('/resolve', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.prompt !== 'string' ||
      (!body.prompt.trim() && !Array.isArray(body.instructions)) ||
      (body.instructions !== undefined &&
        (!Array.isArray(body.instructions) ||
          body.instructions.length > 512 ||
          !body.instructions.every((value) => typeof value === 'string') ||
          body.instructions.join('').length > WILDCARD_MAX_RESOLVED_CHARS)) ||
      body.prompt.length > WILDCARD_MAX_RESOLVED_CHARS
    )
      return c.json(
        {
          error: 'Send a prompt of 1 to 65,536 characters.',
          errorText: serverText('wildcard.prompt'),
        },
        400,
      );
    return c.json(
      await rollWildcards(index, {
        prompt: body.prompt,
        instructions: body.instructions as string[] | undefined,
        seed: body.seed,
        count: body.count,
        mode: body.mode,
        context: isRecord(body.context) ? wildcardRankContext(body.context) : undefined,
      }),
    );
  });

  routes.get('/text', (c) => {
    try {
      return c.json(readUserList(index.folder(), c.req.query('id') ?? ''));
    } catch (error) {
      return fileError(error);
    }
  });

  routes.post('/save', async (c) => {
    try {
      const body: unknown = await c.req.json().catch(() => null);
      const saved = saveUserList(index, body);
      return c.json(saved, saved.created ? 201 : 200);
    } catch (error) {
      return fileError(error);
    }
  });

  // Copies the starter lists that ship with Studio; the files that are there stay as they are.
  routes.post('/starter', (c) => {
    try {
      return c.json(addStarterLists(index));
    } catch (error) {
      return fileError(error);
    }
  });

  routes.post('/import', async (c) => {
    try {
      const body: unknown = await c.req.json().catch(() => null);
      return c.json(await importWildcards(index, body, readImportRoots()), 201);
    } catch (error) {
      return fileError(error);
    }
  });

  // The page sends what the person picked: the content, never a path of this computer.
  routes.post(
    '/import/upload',
    bodyLimit({
      maxSize: WILDCARD_UPLOAD_MAX_BYTES,
      onError: () =>
        fileError(
          new WildcardFileError(
            'Wildcard transfer exceeds the file or collection size limit.',
            413,
            'wildcard_too_large',
            serverText('wildcard.tooLarge'),
          ),
        ),
    }),
    async (c) => {
      try {
        const form = await c.req.formData().catch(() => null);
        if (!form) throw new WildcardFileError('Send the files as multipart form data.');
        return c.json(
          await importWildcardUpload(index, c.req.query('collection') ?? '', form),
          201,
        );
      } catch (error) {
        return fileError(error);
      }
    },
  );

  routes.get('/export', async (c) => {
    try {
      const source = c.req.query('source') ?? '';
      const zip = await exportWildcards(index.folder(), source);
      return new Response(zip, {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${source}.zip"`,
          'Access-Control-Expose-Headers': 'Content-Disposition',
          'Cache-Control': 'no-store',
        },
      });
    } catch (error) {
      return fileError(error);
    }
  });

  // Save prompt as template appends one line to a user collection.
  routes.post('/templates', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.prompt !== 'string' ||
      (body.collection !== undefined &&
        body.collection !== null &&
        typeof body.collection !== 'string')
    )
      return c.json({ error: 'Send { prompt, collection? }.' }, 400);
    const saved = saveTemplateEntry(index.folder(), {
      prompt: body.prompt,
      collection: body.collection as string | null | undefined,
    });
    if (!saved.ok)
      return c.json(
        { error: saved.error, errorText: saved.errorText, code: saved.code },
        saved.status,
      );
    await index.rescan();
    return c.json(saved, saved.created ? 201 : 200);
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
      return c.json(
        {
          error: 'Unknown wildcard list.',
          errorText: serverText('wildcard.unknown'),
          code: 'wildcard_unknown',
        },
        404,
      );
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
