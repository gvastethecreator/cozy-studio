import { Hono } from 'hono';
import type {
  LibraryLocationStatus,
  LibraryRepairNotice,
} from '../../../packages/shared/src/libraryLocation';

/** The routes of a running Studio: what a repair changed, until the user has seen it. */
export function createLibraryLocationRoutes(dependencies: {
  readNotice: () => LibraryRepairNotice | null;
  dismissNotice: () => void;
}) {
  const routes = new Hono();
  routes.get('/', (c) =>
    c.json<LibraryLocationStatus>({ state: 'ready', notice: dependencies.readNotice() }),
  );
  routes.post('/notice/dismiss', (c) => {
    dependencies.dismissNotice();
    return c.json({ ok: true });
  });
  return routes;
}
