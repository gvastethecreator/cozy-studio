import { useEffect } from 'react';
import { useLatestRef } from './useLatestRef';

/** Asks the Studio shell to show a batch in Jobs or a catalog image in the viewer. */
export const STUDIO_OPEN_REQUEST = 'studio:open-request';

export type StudioOpenRequest =
  | { kind: 'compare'; imageIds: string[] }
  | { kind: 'batch'; batchId: string }
  /** The images that may already be made and charged, in Activity's Review list. */
  | { kind: 'review' }
  /** `imageIds` are the images the viewer browses; the default is only `imageId`. */
  | { kind: 'image'; imageId: string; imageIds?: string[] }
  /** Opens Create with this workflow selected; the prompt and the references stay. */
  | { kind: 'workflow'; recipeId: string }
  /** Opens Cozy's Styles browser, optionally prefilled with a search query. */
  | { kind: 'styles'; query?: string }
  /** Create gets this prompt, optional mode ('replace' | 'append'), and references. */
  | {
      kind: 'create';
      prompt: string;
      referenceIds: readonly string[];
      referenceUrls: readonly string[];
      mode?: 'replace' | 'append';
    }
  /** Adds one installed style preset as a slot of Create's style mix. Prompt and references stay. */
  | { kind: 'style'; packId: string; presetId: string }
  /**
   * A variation of a Library image. Create gets the original's settings (style, size, recipe
   * and references) with only the prompt swapped.
   */
  | { kind: 'variation'; sourceImageId: string; prompt: string }
  /** Create gets what this job asked for (prompt, style, size, references) to change and resend. */
  | { kind: 'job'; jobId: string };

/** True when the shell took the request. A page without the shell gets false. */
export function requestStudioOpen(request: StudioOpenRequest): boolean {
  const event = new CustomEvent<StudioOpenRequest>(STUDIO_OPEN_REQUEST, {
    detail: request,
    cancelable: true,
  });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Handles one kind of open request for as long as the caller is mounted. */
export function useStudioOpenRequest<K extends StudioOpenRequest['kind']>(
  kind: K,
  handle: (request: Extract<StudioOpenRequest, { kind: K }>) => void,
) {
  const handler = useLatestRef(handle);
  useEffect(() => {
    const listener = (event: Event) => {
      const request = (event as CustomEvent<StudioOpenRequest>).detail;
      if (request?.kind !== kind) return;
      event.preventDefault();
      handler.current(request as Extract<StudioOpenRequest, { kind: K }>);
    };
    window.addEventListener(STUDIO_OPEN_REQUEST, listener);
    return () => window.removeEventListener(STUDIO_OPEN_REQUEST, listener);
  }, [kind, handler]);
}
