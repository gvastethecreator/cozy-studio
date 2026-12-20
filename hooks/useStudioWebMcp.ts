import { useCodeExtensions } from '../lib/codeExtensionState';
import { useEffect, useRef } from 'react';

import type { StudioMcpAccess } from '../packages/shared/src/studioSettings';
import type { ModelContextLike, StudioWebMcpPage } from '../lib/webMcp';

/** document.modelContext, or navigator.modelContext on Chrome 150-151; null where WebMCP is missing. */
export function readModelContext(): ModelContextLike | null {
  if (typeof window === 'undefined' || !window.isSecureContext) return null;
  const candidate =
    (document as { modelContext?: ModelContextLike }).modelContext ??
    (navigator as { modelContext?: ModelContextLike }).modelContext;
  return typeof candidate?.registerTool === 'function' ? candidate : null;
}

/**
 * Offers Studio tools to browser agents through WebMCP while Agent access (MCP) allows it. Where
 * the browser has no WebMCP this does nothing and loads nothing.
 */
export function useStudioWebMcp(
  access: StudioMcpAccess | null | undefined,
  page: StudioWebMcpPage,
) {
  const pageRef = useRef(page);
  const toolSources = useCodeExtensions()
    .filter(
      (ext) =>
        ext.state === 'enabled' &&
        (ext.tools.length || ext.viewActions?.some((action) => action.placements.includes('page'))),
    )
    .map((ext) => ext.id + '@' + ext.version)
    .join(',');
  useEffect(() => {
    pageRef.current = page;
  });

  useEffect(() => {
    if (!access || access === 'off') return;
    const modelContext = readModelContext();
    if (!modelContext) return;
    const controller = new AbortController();
    void import('../lib/webMcp')
      .then(({ registerStudioWebMcp }) =>
        controller.signal.aborted
          ? undefined
          : registerStudioWebMcp(modelContext, access, () => pageRef.current, controller.signal),
      )
      // eslint-disable-next-line no-console -- Developer-facing diagnostic; the page works without WebMCP.
      .catch((error: unknown) => console.debug('[webmcp] Registration failed.', error));
    // A new access level aborts this registration and registers the tools it allows.
    return () => controller.abort();
  }, [access, toolSources]);
}
