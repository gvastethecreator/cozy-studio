import type { Database } from 'bun:sqlite';
import { existsSync, readdirSync, lstatSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import {
  SEMANTIC_ACTIONS,
  SEMANTIC_RESULT_LIMIT,
  type SemanticAction,
  type SemanticQuery,
  type SemanticStatus,
} from '../../../../packages/shared/src/catalogSemantic';
import { resolveStudioDataRoot } from '../config';
import { RuntimeError } from '../extensions/host/runtime/errors';
import {
  downloadBytes,
  installedBytes,
  install,
  SEMANTIC_REVISION,
  supported,
  verifyInstallation,
} from './assets';
import { createEngine } from './engine';
import { groupVisually } from './visualGroups';
import { createVectors, fingerprint } from './vectors';

interface State {
  status: SemanticStatus;
  controller: AbortController;
  lastCheck: number;
}
const unavailable = () =>
  new Error('Semantic search is unavailable for this workspace or selection.');
const CHECK_INTERVAL = 30000;
function failure(error: unknown): SemanticStatus['error'] {
  if (error instanceof RuntimeError) {
    if (['network', 'http_error'].includes(error.code)) return 'network';
    if (['mismatch', 'archive_unsafe'].includes(error.code)) return 'integrity';
    return 'runtime';
  }
  return 'index';
}

export function createSemanticSearch({
  db,
  publishEvent,
}: {
  db: Database;
  publishEvent?: (type: string, payload: unknown) => void;
}) {
  const base = path.join(resolveStudioDataRoot(), 'semantic');
  // Keep native DLL paths below the Windows loader's legacy path limit.
  const prefix =
    createHash('sha256')
      .update(SEMANTIC_REVISION + process.platform + process.arch)
      .digest('hex')
      .slice(0, 12) + '-';
  // Completed installations use unique directories. A repair publishes a new verified copy
  // without touching the damaged revision or anything else the user might have placed there.
  const latest =
    existsSync(base) && lstatSync(base).isDirectory()
      ? readdirSync(base)
          .filter(
            (name) =>
              name.startsWith(prefix) && /^\d{13}-[a-f0-9]{12}$/.test(name.slice(prefix.length)),
          )
          .sort()
          .at(-1)
      : undefined;
  let root = path.join(base, latest ?? prefix + 'missing');
  const vectors = createVectors(db);
  let engine = createEngine(root);
  const spaces = new Map<string, State>();
  let closed = false;
  let tail = Promise.resolve();
  let verified = false;
  function state(workspace: string) {
    if (closed || !workspace.trim()) throw unavailable();
    let item = spaces.get(workspace);
    if (!item) {
      const mode = supported ? vectors.mode(workspace) : 'off';
      const status: SemanticStatus = {
        supported,
        phase: !supported ? 'unavailable' : mode === 'enabled' ? 'ready' : mode,
        downloadBytes,
        installedBytes,
        downloadedBytes: 0,
        total: 0,
        indexed: 0,
        failed: 0,
        error: null,
      };
      if (supported) Object.assign(status, vectors.counts(workspace));
      if (mode !== 'off' || status.indexed || status.failed) {
        status.total = vectors.entries(workspace).length;
        if (existsSync(root)) status.downloadedBytes = downloadBytes;
      }
      item = { status, controller: new AbortController(), lastCheck: 0 };
      spaces.set(workspace, item);
    }
    return item;
  }

  function schedule(workspace: string, item: State, activate: boolean) {
    const {
      status,
      controller: { signal },
    } = item;
    const repair = activate && status.error === 'integrity';
    status.phase = 'checking';
    status.error = null;
    tail = tail.then(async () => {
      if (signal.aborted) return;
      try {
        if (!verified || activate) {
          if (repair || !existsSync(root)) {
            if (!activate) throw new RuntimeError('not_installed');
            status.phase = 'downloading';
            status.downloadedBytes = 0;
            const destination = path.join(
              base,
              prefix + Date.now() + '-' + randomBytes(6).toString('hex'),
            );
            await install(destination, signal, (bytes) => {
              if (!signal.aborted) status.downloadedBytes = bytes;
            });
            signal.throwIfAborted();
            await engine.stop();
            signal.throwIfAborted();
            root = destination;
            engine = createEngine(root);
          } else {
            try {
              await verifyInstallation(root, signal);
            } catch {
              throw new RuntimeError('mismatch');
            }
          }
          signal.throwIfAborted();
          verified = true;
        }
        status.downloadedBytes = downloadBytes;
        const rows = vectors.entries(workspace);
        vectors.purgeRemoved(workspace, rows);
        status.phase = 'indexing';
        status.total = rows.length;
        Object.assign(status, vectors.counts(workspace));
        let changed = 0;
        for (const row of rows) {
          signal.throwIfAborted();
          const hash = await fingerprint(row);
          signal.throwIfAborted();
          const previous = vectors.state(workspace, row.id);
          if (previous?.fingerprint === (hash ?? 'missing')) continue;
          const current = vectors.find(workspace, row.id);
          if (!current || current.file !== row.file || current.root !== row.root) continue;
          const vector = hash ? await engine.infer({ file: row.file }, signal) : null;
          signal.throwIfAborted();
          const latest = vectors.find(workspace, row.id);
          if (
            !latest ||
            latest.file !== row.file ||
            latest.root !== row.root ||
            (await fingerprint(latest)) !== hash
          )
            continue;
          signal.throwIfAborted();
          vectors.write(workspace, row.id, hash ?? 'missing', vector);
          changed++;
          if (previous) status[previous.indexed ? 'indexed' : 'failed']--;
          status[vector ? 'indexed' : 'failed']++;
        }
        status.phase = 'ready';
        status.error = null;
        if (changed)
          publishEvent?.('catalog.batch_changed', {
            action: 'semantic',
            changedCount: changed,
            scope: { kind: 'workspace', workspaceId: workspace },
          });
      } catch (error) {
        if (!signal.aborted) {
          status.phase = 'error';
          status.error = failure(error);
          verified = false;
        }
      } finally {
        item.lastCheck = Date.now();
      }
    });
  }

  function status(workspace: string): SemanticStatus {
    const item = state(workspace);
    if (item.status.phase === 'ready' && Date.now() - item.lastCheck > CHECK_INTERVAL)
      schedule(workspace, item, false);
    return { ...item.status };
  }

  async function act(workspace: string, action: SemanticAction): Promise<SemanticStatus> {
    const item = state(workspace);
    const { status } = item;
    if (!supported || !SEMANTIC_ACTIONS.includes(action)) throw unavailable();
    if (action === 'disable' && status.phase === 'off') return { ...status };
    if (action === 'pause' && !['indexing', 'checking', 'ready'].includes(status.phase))
      throw unavailable();
    if (action === 'resume' && status.phase !== 'paused') throw unavailable();
    if (action === 'rebuild' && !['ready', 'paused', 'error'].includes(status.phase))
      throw unavailable();
    if (action === 'activate' && !['off', 'error'].includes(status.phase)) throw unavailable();
    item.controller.abort();
    item.controller = new AbortController();
    if (action === 'disable' || action === 'purge' || action === 'pause') {
      status.error = null;
      status.phase = action === 'pause' ? 'paused' : 'off';
      vectors.setMode(workspace, status.phase);
      if (action === 'purge') {
        vectors.clear(workspace);
        status.total = status.indexed = status.failed = 0;
      }
      if (
        !Array.from(spaces.values()).some(
          (other) =>
            other !== item &&
            ['checking', 'downloading', 'indexing', 'ready'].includes(other.status.phase),
        )
      )
        await engine.stop();
    } else {
      if (action === 'rebuild') {
        vectors.clear(workspace);
        status.indexed = status.failed = 0;
      }
      vectors.setMode(workspace, 'enabled');
      schedule(workspace, item, action === 'activate');
    }
    return { ...status };
  }

  async function rank(
    workspace: string,
    query: SemanticQuery,
    candidateIds: readonly string[],
    limit: number = SEMANTIC_RESULT_LIMIT,
  ) {
    if (!Number.isInteger(limit) || limit < 1 || limit > SEMANTIC_RESULT_LIMIT) throw unavailable();
    const item = state(workspace);
    if (!['ready', 'indexing', 'paused'].includes(item.status.phase) || !item.status.indexed)
      throw unavailable();
    const { signal } = item.controller;
    const candidates = new Set(candidateIds);
    const example = 'imageId' in query ? query.imageId : null;
    let vector: Float32Array | null;
    if ('imageId' in query) {
      if ('text' in query || !example || !candidates.has(example)) throw unavailable();
      const row = vectors.find(workspace, example);
      if (!row) throw unavailable();
      vector = await vectors.read(workspace, row);
    } else {
      const text = query.text?.trim();
      if (!text || text.length > 512) throw unavailable();
      try {
        vector = await engine.infer({ text }, signal);
      } catch (error) {
        if (!signal.aborted) {
          item.status.phase = 'error';
          item.status.error = failure(error);
          verified = false;
          // An indexing run in progress must not finish later and show Ready beside this error.
          item.controller.abort();
          item.controller = new AbortController();
        }
        throw unavailable();
      }
    }
    signal.throwIfAborted();
    if (!vector) throw unavailable();
    if (example) candidates.delete(example);
    const ranked = await vectors.nearest(workspace, candidates, vector, limit, signal);
    signal.throwIfAborted();
    if (example && !vectors.find(workspace, example)) throw unavailable();
    return ranked;
  }
  /**
   * Groups of references that look alike. `ids` lists the references to group, oldest first. Reads
   * stored vectors only: it never starts a download or an index. `pending` counts the references
   * that are not indexed yet (one that failed to read is not pending), and `state` is off while the workspace has no usable index (unavailable when this computer cannot run it).
   */
  async function groups(workspace: string, ids: readonly string[]) {
    const item = state(workspace);
    if (!['ready', 'indexing', 'paused'].includes(item.status.phase))
      return {
        state: item.status.phase === 'unavailable' ? ('unavailable' as const) : ('off' as const),
        groups: [] as string[][],
        pending: ids.length,
      };
    const rows = new Float32Array(ids.length * 768);
    const grouped: string[] = [];
    let pending = 0;
    for (const id of ids) {
      const row = vectors.find(workspace, id);
      const vector = row && (await vectors.read(workspace, row));
      if (vector) {
        rows.set(vector, grouped.length * 768);
        grouped.push(id);
      } else if (!vectors.state(workspace, id)) pending++;
    }
    const found = groupVisually(rows, grouped.length).map((group) => group.map((i) => grouped[i]));
    return { state: pending ? ('indexing' as const) : ('ready' as const), groups: found, pending };
  }
  async function close() {
    closed = true;
    for (const item of spaces.values()) item.controller.abort();
    await engine.stop();
    await tail;
    vectors.close();
  }
  return { status, act, rank, groups, close };
}
export type SemanticSearch = ReturnType<typeof createSemanticSearch>;
