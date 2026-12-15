import { useEffect, useState } from 'react';
import type { UpdateShowcaseRef } from '../packages/shared/src/repositoryUpdates';
import { parseUpdateShowcase, type UpdateShowcase } from '../packages/shared/src/updateShowcase';
import { getUpdateShowcases } from '../services/studio-api/updates';

/** Most scenes that one dialog shows, newest release first. */
export const MAX_SHOWN_SCENES = 6;

/**
 * One showcase from several releases: scenes newest first, a scene that an older release repeats
 * left out, at most `MAX_SHOWN_SCENES`. The translated change list stays only when it is the one
 * release that the update installs; otherwise the notes of every release stay in the side column.
 */
export function mergeUpdateShowcases(
  showcases: UpdateShowcase[],
  targetVersion: string | null,
): UpdateShowcase | null {
  const [newest] = showcases;
  if (!newest) return null;
  const seen = new Set<string>();
  const scenes = showcases
    .flatMap((showcase) => showcase.scenes)
    .filter((scene) => !seen.has(scene.id) && seen.add(scene.id))
    .slice(0, MAX_SHOWN_SCENES);
  if (!scenes.length) return null;
  const single = showcases.length === 1 && newest.version === targetVersion;
  return {
    schema: newest.schema,
    version: newest.version,
    scenes,
    ...(single && newest.changes ? { changes: newest.changes } : {}),
  };
}

/**
 * The scenes of the update that the server reports, read and checked again here with the shared
 * validator, before anything is drawn. Any failure gives null: the notes dialog then looks as it
 * always did. It loads as soon as the status lists scenes, so the dialog knows before it opens.
 */
export function useUpdateShowcase(
  refs: UpdateShowcaseRef[] | undefined,
  targetVersion: string | null,
): UpdateShowcase | null {
  const key = refs?.map((ref) => `${ref.version}:${ref.digest}`).join(',') ?? '';
  const [loaded, setLoaded] = useState<{ key: string; showcase: UpdateShowcase | null }>({
    key: '',
    showcase: null,
  });
  useEffect(() => {
    if (!refs?.length) return;
    const controller = new AbortController();
    void getUpdateShowcases()
      .then(({ showcases }) => {
        if (controller.signal.aborted) return;
        const valid: UpdateShowcase[] = [];
        for (const ref of refs) {
          // Version and digest must both match what the status lists.
          const entry = (showcases as ({ version?: unknown; digest?: unknown } | null)[]).find(
            (item) => item?.version === ref.version && item?.digest === ref.digest,
          ) as { showcase?: unknown } | undefined;
          const parsed = parseUpdateShowcase(JSON.stringify(entry?.showcase ?? null), ref.version);
          if (parsed.ok) valid.push(parsed.showcase);
        }
        setLoaded({ key, showcase: mergeUpdateShowcases(valid, targetVersion) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ key, showcase: null });
      });
    return () => controller.abort();
    // `key` names the refs by value, so a new status object with the same scenes does not reload.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [key, targetVersion]);
  return key && loaded.key === key ? loaded.showcase : null;
}
