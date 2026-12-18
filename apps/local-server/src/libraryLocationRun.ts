/** Starts the child process that works on a data folder, and reads what it says. */
import { serverText, withServerText } from '../../../packages/shared/src/serverMessages';
import path from 'node:path';
import type { LibraryChoice, LibraryWorkStep } from '../../../packages/shared/src/libraryLocation';
import type { LibraryLocation } from './libraryLocation';

export const LIBRARY_WORKER_PREFIX = '@@studio-library ';
export type LibraryWorkerMessage = { step: LibraryWorkStep } | { result: LibraryLocation };

export async function runLibraryWorker(
  opened: string,
  choice: LibraryChoice | 'start',
  onStep: (step: LibraryWorkStep) => void,
): Promise<LibraryLocation> {
  const child = Bun.spawn(
    [process.execPath, path.join(import.meta.dirname, 'libraryLocationWorker.ts'), choice],
    {
      cwd: process.cwd(),
      env: { ...process.env, STUDIO_LIBRARY_DIR: opened },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'inherit',
    },
  );
  let result: LibraryLocation | null = null;
  let pending = '';
  const decoder = new TextDecoder();
  // The child outlives a parent that exits during a repair unless the parent takes it along.
  // `exit` cannot await, but killing the child is the synchronous part that matters.
  const killChildOnExit = () => {
    child.kill();
  };
  process.on('exit', killChildOnExit);
  try {
    for await (const chunk of child.stdout) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith(LIBRARY_WORKER_PREFIX)) {
          process.stdout.write(`${line}\n`);
          continue;
        }
        const message = JSON.parse(
          line.slice(LIBRARY_WORKER_PREFIX.length),
        ) as LibraryWorkerMessage;
        if ('step' in message) onStep(message.step);
        else result = message.result;
      }
    }
    const code = await child.exited;
    if (!result)
      throw withServerText(
        new Error(`The update of the data folder stopped with code ${code}.`),
        serverText('maintenance.folderExit', { code }),
      );
    return result;
  } catch (error) {
    // A broken stream or progress handler can fail while the worker still owns the folder.
    if (child.exitCode === null && !child.killed) child.kill();
    throw error;
  } finally {
    process.off('exit', killChildOnExit);
  }
}
