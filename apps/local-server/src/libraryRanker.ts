import { type LibraryRanker, rankedStatusSchema } from '../../../packages/shared/src/catalogRanked';
import type { ExtensionHost } from './extensions/host/extensionHost';

export function libraryRanker(host: ExtensionHost): LibraryRanker {
  async function call(method: string, payload: object) {
    const id = await host.librarySearch();
    if (!id) throw Error('No active Library search extension');
    const response = await host.proxy(
      id,
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(60000),
      }),
      'search/' + method,
    );
    if (!response.ok) throw Error('Search unavailable');
    return response.json();
  }
  return {
    async status(workspaceId) {
      return rankedStatusSchema.parse(await call('status', { workspaceId }));
    },
    async rank(workspaceId, query, candidateIds, limit) {
      const ids = await call('rank', { workspaceId, query, candidateIds, limit });
      if (!Array.isArray(ids) || ids.length > limit || !ids.every((id) => typeof id === 'string'))
        throw Error('Invalid search response');
      return ids;
    },
  };
}
