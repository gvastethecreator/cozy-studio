// `ctx.wildcards` and `ctx.helpers` of code extensions (Extension API 1.5.0): the same wildcard
// and helper indexes the HTTP routes read, with their errors mapped to extension error codes.
import { HelperRequestError, type HelperIndex } from '../../helpers/index';
import type { WildcardIndex } from '../../wildcards/index';
import {
  readWildcardPage,
  rollWildcards,
  searchWildcardIndex,
  wildcardRankContext,
} from '../../wildcards/routes';
import type { ExtensionPromptBackends } from './extensionHost';
import { ExtensionHostError } from './supervisor';

const notFound = (message: string) => new ExtensionHostError('not_found', message, 404);

function helperError(error: unknown) {
  if (!(error instanceof HelperRequestError)) return error;
  return error.code === 'helper_disabled'
    ? new ExtensionHostError('helper_disabled', error.message, 409)
    : notFound(error.message);
}

export function createExtensionPromptBackends({
  wildcards,
  helpers,
}: {
  wildcards: WildcardIndex;
  helpers: HelperIndex;
}): ExtensionPromptBackends {
  return {
    wildcards: {
      search: async ({ q, limit, ...styles }) =>
        searchWildcardIndex(wildcards, { q, limit, context: wildcardRankContext(styles) }),
      get: async (listId, page) => {
        const found = await readWildcardPage(wildcards, listId, page);
        if (!found) throw notFound(`Unknown wildcard list ${listId}.`);
        return found;
      },
      resolve: async (prompt, { seed, count, ...styles }) =>
        rollWildcards(wildcards, { prompt, seed, count, context: wildcardRankContext(styles) }),
    },
    helpers: {
      match: (context) => helpers.match(context),
      get: (id, depth) =>
        helpers.read(id, depth).catch((error) => Promise.reject(helperError(error))),
      context: (request) =>
        helpers.context(request).catch((error) => Promise.reject(helperError(error))),
    },
  };
}
