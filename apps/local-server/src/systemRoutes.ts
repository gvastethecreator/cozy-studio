import { Hono } from 'hono';

import {
  PICK_FOLDER_PURPOSES,
  type PickFolderPurpose,
} from '../../../packages/shared/src/systemContracts';
import { createFolderPicker, FolderPickerBusyError, type FolderPicker } from './folderPicker';
import { isLoopbackHostname } from './localApiSecurity';

const DEFAULT_TITLES: Record<PickFolderPurpose, string> = {
  images: 'Choose where new images go',
  'studio-data': 'Choose where Studio keeps its data',
  comfy: 'Choose the ComfyUI folder',
  wildcards: 'Choose a folder of wildcard lists',
};

/** Only the Studio page on this computer may open a window on the user's screen. */
function isStudioPageRequest(url: string, origin: string | undefined, requestedWith?: string) {
  try {
    const source = new URL(origin ?? '');
    return (
      (source.protocol === 'http:' || source.protocol === 'https:') &&
      isLoopbackHostname(source.hostname) &&
      isLoopbackHostname(new URL(url).hostname) &&
      requestedWith === 'CozyStudio'
    );
  } catch {
    return false;
  }
}

export function createSystemRoutes({
  pickFolder = createFolderPicker(),
}: { pickFolder?: FolderPicker } = {}) {
  const routes = new Hono();

  routes.post('/pick-folder', async (c) => {
    if (!isStudioPageRequest(c.req.url, c.req.header('Origin'), c.req.header('X-Requested-With'))) {
      return c.json(
        { error: 'Choose folders from Studio on this computer.', code: 'local_action_unavailable' },
        403,
      );
    }
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const purpose = PICK_FOLDER_PURPOSES.find((value) => value === body?.purpose);
    if (!purpose) {
      return c.json({ error: 'Unknown folder purpose.', code: 'invalid_request_body' }, 400);
    }
    try {
      return c.json(
        await pickFolder({
          title:
            typeof body?.title === 'string' && body.title.trim()
              ? body.title.trim()
              : DEFAULT_TITLES[purpose],
          initialPath: typeof body?.initialPath === 'string' ? body.initialPath : undefined,
        }),
      );
    } catch (error) {
      if (error instanceof FolderPickerBusyError) {
        return c.json({ error: error.message, code: 'picker_busy' }, 409);
      }
      throw error;
    }
  });

  return routes;
}
