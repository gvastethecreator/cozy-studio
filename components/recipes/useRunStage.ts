import { useEffect, useState } from 'react';
import { useRequestImages } from '../../hooks/useRequestImages';
import type { RunProgress } from '../../hooks/useRunProgress';

/** A new image reaches the list of results a moment after its run; never wait longer than this. */
const SETTLE_MS = 4000;

/**
 * What the canvas shows while images are made: a place for each one, until the user picks an image
 * or the run ends. Then the canvas moves to the first image of the run, without a flash of the
 * image from before.
 */
export function useRunStage(
  run: RunProgress | null,
  shownImageId: string | null,
  select: (imageId: string) => void,
) {
  const isActive = Boolean(run?.isActive);
  // A retry of what failed starts the same run again.
  const round = isActive ? run!.id : null;
  const [stage, setStage] = useState({ round, open: isActive });
  if (stage.round !== round) setStage({ round, open: round !== null || stage.open });
  const { images } = useRequestImages(
    { batchId: run?.batchId ?? null, jobId: run?.jobIds[0] ?? '' },
    run?.done ?? 0,
  );
  const open = Boolean(run) && stage.open;
  const settling = open && !isActive;
  const firstId = run?.jobIds.flatMap((id) => images.get(id)?.id ?? [])[0];
  const close = () => setStage((current) => ({ ...current, open: false }));
  const hasImages = Boolean(run?.done);

  useEffect(() => {
    if (!settling) return;
    if (firstId) select(firstId);
    const timer = window.setTimeout(close, hasImages ? SETTLE_MS : 0);
    return () => window.clearTimeout(timer);
  }, [settling, firstId, hasImages, select]);
  if (settling && firstId && shownImageId === firstId) close();

  return {
    images,
    isOpen: open,
    show: () => setStage((current) => ({ ...current, open: true })),
    close,
  };
}
