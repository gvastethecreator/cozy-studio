import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../lib/i18n';
import { isInstalledStylePack } from '../../lib/installedStylePacks';
import { PERSONAL_STYLE_COLLECTIONS } from '../../lib/installedStylePackRegistry';
import type { WorkspaceStyleRef } from '../../packages/shared/src/workspaceContracts';
import {
  changeRecentStyles,
  readRecentStyles,
  RECENT_STYLES_CHANGED,
} from '../../services/studio-api/workspaces';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';
import { createWorkspaceStyleCollection } from './workspaceStyleScope';
import { useWorkspaceStyleCount } from './useWorkspaceStyleCount';

const recent = PERSONAL_STYLE_COLLECTIONS.find((item) => item.id === 'recent')!;
const empty: WorkspaceStyleRef[] = [];

export function useRecentStyles(
  workspaceId: string,
  open: boolean,
  personal: ReadonlyMap<string, unknown>,
) {
  const { t } = useT();
  const [history, setHistory] = useState<{
    workspaceId: string;
    styles: WorkspaceStyleRef[];
    failed?: boolean;
  }>();
  const [revision, refresh] = useState(0);
  const retry = () => refresh((n) => n + 1);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    window.addEventListener(RECENT_STYLES_CHANGED, retry);
    window.addEventListener('focus', retry);
    void readRecentStyles(workspaceId).then(
      ({ styles }) => {
        if (!cancelled) setHistory({ workspaceId, styles });
      },
      () => {
        if (!cancelled) setHistory({ workspaceId, styles: empty, failed: true });
      },
    );
    return () => {
      cancelled = true;
      window.removeEventListener(RECENT_STYLES_CHANGED, retry);
      window.removeEventListener('focus', retry);
    };
  }, [open, workspaceId, revision]);
  const current = history?.workspaceId === workspaceId ? history : undefined;
  const styles = current?.styles ?? empty;
  const visible = useMemo(
    () =>
      styles.filter((ref) =>
        ref.packId === USER_STYLE_PACK_ID
          ? personal.has(ref.presetId!)
          : isInstalledStylePack(ref.packId),
      ),
    [styles, personal],
  );
  const installed = useWorkspaceStyleCount(visible);
  const count =
    installed === null || !current || current.failed
      ? '…'
      : String(installed + visible.filter((ref) => ref.packId === USER_STYLE_PACK_ID).length);
  const collection = useMemo(() => {
    const title = t('recentStyles.title');
    const description = t('recentStyles.empty');
    const scope = createWorkspaceStyleCollection(visible, { title, description });
    return {
      ...recent,
      title,
      description,
      sourcePackIds: scope?.sourcePackIds ?? [],
      entries: scope?.entries ?? [],
    };
  }, [visible, t]);
  return {
    workspaceId,
    collection,
    count,
    loading: !current,
    failed: current?.failed,
    hasHistory: styles.length > 0,
    clear: () => changeRecentStyles(workspaceId, 'clear'),
    retry,
  };
}
