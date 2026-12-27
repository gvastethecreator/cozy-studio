import type { WorkflowPixelSource } from '../packages/shared/src/extensionApi/api';
import {
  jobGuide,
  readWorkflowSource,
  type WorkflowSource,
} from '../services/studio-api/workflowSource';
import type { Attachment } from '../types';
import type { ExtensionWorkflowClaim } from './workflowExtensions';

// A restore copies attachments with a shallow spread. Keep the pair through that copy,
// but never serialize guide access into a job, recipe, saved draft or extension params.
const restored = Symbol('restored workflow guide');
type PairedInput = Attachment & {
  [restored]?: {
    owner: string;
    recipe: string;
    inputId: string;
    guide: WorkflowSource;
  };
};

export function pairWorkflowGuide(
  input: Attachment,
  guide: WorkflowSource,
  claim: ExtensionWorkflowClaim,
) {
  if (
    !input.catalogImageId ||
    !guide.catalogImageId ||
    (input.catalogImageId === guide.catalogImageId) !== !!guide[jobGuide]
  )
    return false;
  (input as PairedInput)[restored] = {
    owner: claim.extension.id,
    recipe: claim.workflow.recipeId,
    inputId: input.catalogImageId,
    guide,
  };
  return true;
}

export function pairJobGuide(input: Attachment, url: string, claim: ExtensionWorkflowClaim) {
  return (
    claim.workflow.sourcePixels === 'input-and-guide' &&
    /^\/library\/[^/]+\/\.studio\/inputs\/[a-f0-9]{64}\.(?:webp|png|jpg|jpeg)$/.test(url) &&
    pairWorkflowGuide(
      input,
      {
        id: crypto.randomUUID(),
        catalogImageId: input.catalogImageId,
        name: 'guide.png',
        strength: 1,
        dataUrl: '',
        [jobGuide]: url,
      },
      claim,
    )
  );
}

export function restoredWorkflowGuide(input: PairedInput, claim: ExtensionWorkflowClaim) {
  const pair = input[restored];
  return pair &&
    claim.workflow.sourcePixels === 'input-and-guide' &&
    pair.owner === claim.extension.id &&
    pair.recipe === claim.workflow.recipeId &&
    pair.inputId === input.catalogImageId
    ? pair.guide
    : undefined;
}

/** Each mounted editor has one lifetime. A cancelled read cannot resume after a remount. */
export function workflowPixelScope(
  input: Attachment,
  guide: WorkflowSource | undefined,
  workspaceId: string,
  current: () => boolean,
) {
  let lifetime: AbortController | undefined;
  function handle(item: Attachment, expectedJobId?: string): WorkflowPixelSource {
    let busy = false;
    return {
      id: crypto.randomUUID(),
      async read(options = {}) {
        if (!lifetime || !current())
          throw new DOMException('Inactive workflow source', 'AbortError');
        if (!options || typeof options !== 'object' || Array.isArray(options))
          throw new TypeError('Invalid source read options');
        const { maxEdge = 8192, signal } = options;
        if (
          !Number.isInteger(maxEdge) ||
          maxEdge < 1 ||
          maxEdge > 8192 ||
          (signal !== undefined && !(signal instanceof AbortSignal)) ||
          Object.keys(options).some((key) => key !== 'signal' && key !== 'maxEdge')
        )
          throw new TypeError('Invalid source read options');
        const stop = signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
        if (busy) throw new Error('Source read in progress');
        busy = true;
        try {
          const pixels = await readWorkflowSource(item, workspaceId, maxEdge, stop, expectedJobId);
          if (stop.aborted || !current()) throw new Error();
          return pixels;
        } catch {
          // Never pass through catalog errors, file names or URLs.
          if (stop.aborted || !current())
            throw new DOMException('Source read cancelled', 'AbortError');
          throw new Error('Source image unavailable or too large');
        } finally {
          busy = false;
        }
      },
    };
  }
  return {
    savedGuideUrl: guide?.[jobGuide],
    pixels: Object.freeze({
      input: Object.freeze(handle(input)),
      ...(guide && { guide: Object.freeze(handle(guide)) }),
    }),
    // Only the host's batch receipt can mint a result handle. Never give the view a lookup API.
    result(jobId: string, catalogImageId: string) {
      if (!lifetime || !current() || !jobId || !catalogImageId) throw new Error();
      return Object.freeze(
        handle(
          { id: crypto.randomUUID(), catalogImageId, name: 'result.png', dataUrl: '', strength: 1 },
          jobId,
        ),
      );
    },
    isActive: () => !!lifetime && current(),
    get signal() {
      return lifetime?.signal;
    },
    activate() {
      const controller = new AbortController();
      lifetime = controller;
      return () => {
        lifetime = undefined;
        controller.abort();
      };
    },
  };
}
