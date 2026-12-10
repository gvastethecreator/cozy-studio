import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/Slider';
import { useEffect, useState } from 'react';
import { useBoundedNumberInput } from './animationSequenceNumberInput';

interface PreviewFrame {
  id: string;
  catalogImageId?: string | null;
  src?: string;
  unavailable?: boolean;
}

/**
 * Playback is opt-in and includes gaps; exporting still uses the run's full-frame gate.
 * The caller resolves `src` from the run's attached Catalog Entries.
 */
export function AnimationFramePreview({ frames, fps }: { frames: PreviewFrame[]; fps: number }) {
  const [playing, setPlaying] = useState(false);
  const [fpsOverride, setPreviewFps] = useState<number | null>(null);
  const previewFps = fpsOverride ?? fps;
  const previewFpsInput = useBoundedNumberInput(previewFps, 1, 60, setPreviewFps);
  const [loop, setLoop] = useState(true);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!playing || frames.length < 2) return;
    const timer = window.setTimeout(
      () => {
        if (index >= frames.length - 1 && !loop) setPlaying(false);
        else setIndex((value) => (value + 1) % frames.length);
      },
      1000 / Math.max(1, previewFps),
    );
    return () => window.clearTimeout(timer);
  }, [playing, frames.length, previewFps, loop, index]);
  const currentIndex = Math.min(index, Math.max(0, frames.length - 1));
  const frame = frames[currentIndex];
  const src = frame?.src;
  const available = frames.filter((item) => item.src).length;
  return (
    <section
      aria-label="Animation preview"
      className="mb-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] p-3"
    >
      <div className="grid h-[260px] place-items-center bg-[color:var(--wb-well)]">
        {src ? (
          <img
            src={src}
            alt={`Preview frame ${currentIndex + 1}`}
            className="size-full object-contain"
          />
        ) : (
          <p className="p-4 text-center text-sm">
            Frame {currentIndex + 1} ·{' '}
            {frame?.catalogImageId
              ? frame.unavailable
                ? 'Image unavailable'
                : 'Loading image'
              : 'Not generated yet'}
          </p>
        )}
      </div>
      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-3 text-xs">
        <label className="flex shrink-0 items-center gap-1.5">
          Preview FPS{' '}
          <Input
            aria-label="Preview FPS"
            type="number"
            min={1}
            max={60}
            {...previewFpsInput}
            className="w-14 bg-[color:var(--wb-well)] p-1"
          />
        </label>
        <label className="flex shrink-0 items-center gap-2">
          <Checkbox checked={loop} onCheckedChange={(nextChecked) => setLoop(nextChecked)} />
          Loop preview
        </label>
        <Button
          variant="secondary"
          type="button"
          disabled={available === 0 || frames.length < 2}
          onClick={() => setPlaying((value) => !value)}
          className="shrink-0 px-3 py-2"
        >
          {playing ? 'Pause preview' : 'Play preview'}
        </Button>
        <div className="min-w-[120px] flex-1">
          <Slider
            aria-label="Preview frame"
            min={1}
            max={Math.max(1, frames.length)}
            value={currentIndex + 1}
            onValueChange={(nextValue) => {
              setPlaying(false);
              setIndex(nextValue - 1);
            }}
          />
        </div>
        <span className="min-w-0">
          {currentIndex + 1} / {frames.length} · {available} available · {frames.length - available}{' '}
          gaps
        </span>
      </div>
      <p className="mt-2 text-xs text-[color:var(--wb-muted)]">
        Preview works with partial frames. GIF export requires every frame.
      </p>
    </section>
  );
}
