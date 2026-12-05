import { LocalLibrary, openLibrary } from './library';
import { resolveLibraryFile } from './paths';

export interface LibraryHolder {
  /** Opens the library once; a failed open is retried by the next call. */
  get(): Promise<LocalLibrary>;
  /** Runs one operation and lets `close` wait for it. */
  run<T>(operation: (library: LocalLibrary) => T | Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** The single owner of the open library, shared by the HTTP routes and the MCP tools. */
export function createLibraryHolder(
  open: () => LocalLibrary = () => openLibrary(resolveLibraryFile()),
): LibraryHolder {
  let library: Promise<LocalLibrary> | undefined;
  let closed = false;
  const pending = new Set<Promise<unknown>>();
  const get = () => {
    if (closed) return Promise.reject(new Error('La biblioteca local está cerrada.'));
    return (library ??= Promise.resolve()
      .then(open)
      .catch((error: unknown) => {
        library = undefined;
        throw error;
      }));
  };
  return {
    get,
    async run(operation) {
      const task = get().then(operation);
      pending.add(task);
      try {
        return await task;
      } finally {
        pending.delete(task);
      }
    },
    async close() {
      closed = true;
      await Promise.allSettled(pending);
      (await library?.catch(() => undefined))?.close();
    },
  };
}
