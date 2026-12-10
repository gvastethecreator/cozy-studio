import type { CatalogBatchCommandResult, CatalogImage } from '../packages/shared/src';
import { t } from './i18n';

export type CatalogRefreshScope =
  | { kind: 'all' }
  | { kind: 'active' }
  | { kind: 'trash' }
  | { kind: 'workspace'; workspaceId: string | null };

export interface CatalogOperationToast {
  message: string;
  type: 'success' | 'error' | 'info';
}

function isCatalogBatchCommandResult(value: unknown): value is CatalogBatchCommandResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as CatalogBatchCommandResult).ok === true &&
    typeof (value as CatalogBatchCommandResult).action === 'string' &&
    typeof (value as CatalogBatchCommandResult).matchedCount === 'number' &&
    typeof (value as CatalogBatchCommandResult).changedCount === 'number' &&
    Array.isArray((value as CatalogBatchCommandResult).failed)
  );
}

const CHANGED_MESSAGE_KEYS = {
  archive: 'library.batch.archived',
  restore: 'library.batch.restored',
  purge: 'library.batch.purged',
} as const satisfies Record<CatalogBatchCommandResult['action'], string>;

export function describeCatalogOperationResult(value: unknown): CatalogOperationToast | null {
  if (!isCatalogBatchCommandResult(value)) return null;

  const changed = t(CHANGED_MESSAGE_KEYS[value.action], { count: String(value.changedCount) });
  if (value.failed.length > 0) {
    return {
      type: 'error',
      message: `${changed} ${t('library.batch.failedCount', { count: String(value.failed.length) })}`,
    };
  }

  if (value.changedCount > 0) {
    const rehomed = value.rehomedCount
      ? ` ${t('library.batch.rehomed', { count: String(value.rehomedCount) })}`
      : '';
    return { type: 'success', message: `${changed}${rehomed}` };
  }

  return { type: 'info', message: t('library.batch.noChange') };
}

export function mergeCatalogRefreshScopes(scopes: CatalogRefreshScope[]): CatalogRefreshScope {
  if (scopes.some((scope) => scope.kind === 'all')) return { kind: 'all' };
  if (scopes.some((scope) => scope.kind === 'trash')) return { kind: 'all' };
  const workspaceScopes = scopes.filter(
    (scope): scope is Extract<CatalogRefreshScope, { kind: 'workspace' }> =>
      scope.kind === 'workspace',
  );
  if (workspaceScopes.length > 0) {
    const workspaceId = workspaceScopes[0].workspaceId;
    if (workspaceScopes.every((scope) => scope.workspaceId === workspaceId)) {
      return { kind: 'workspace', workspaceId };
    }
  }
  return { kind: 'active' };
}

export function catalogRefreshScopeFromImage(image: CatalogImage): CatalogRefreshScope {
  if (image.isDeleted) return { kind: 'trash' };
  return { kind: 'workspace', workspaceId: image.workspaceId ?? null };
}
