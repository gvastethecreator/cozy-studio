// The state behind the Relight page: the light in the saved parameters, and the picture with its
// local depth.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RELIGHT_DEFAULT_PRESET,
  normalizeRelightParams,
  relightParamsFromPreset,
  type RelightParams,
  type RelightPresetId,
} from '../../../packages/shared/src/relight';
import type { ImageGenerationConfig } from '../../../types';
import type { DepthField } from '../depth/depthField';
import { estimateLocalDepth, loadRgba, type RgbaImage } from '../depth/depthImage';
import { errorText } from '../workflowControls';
import { closestPreset, loadTileImage, matchesPreset } from './relightPictures';

/** The preview and light guide run at this size; the provider still gets the full source. */
const PREVIEW_MAX_SIDE = 1024;

type UpdateConfig = <K extends keyof ImageGenerationConfig>(
  key: K,
  value: ImageGenerationConfig[K],
) => void;

/** The saved parameters are the only state of the light, so a loaded recipe shows its own values. */
export function useRelightLight(config: ImageGenerationConfig, updateConfig: UpdateConfig) {
  const saved = config.recipeId === 'relight' ? config.recipeParams : null;
  const light = useMemo<RelightParams>(
    () => (saved ? normalizeRelightParams(saved) : relightParamsFromPreset(RELIGHT_DEFAULT_PRESET)),
    [saved],
  );
  const write = useCallback(
    (next: RelightParams) => {
      updateConfig('recipeId', 'relight');
      updateConfig('recipeParams', { ...normalizeRelightParams(next) });
    },
    [updateConfig],
  );
  useEffect(() => {
    if (!saved) write(light);
  }, [light, saved, write]);

  // A custom light saves the preset it started from, so its mood stays in the request. An older job
  // has no such preset: the closest one gives the automatic values while this page changes it.
  const key = JSON.stringify(light);
  const [origin, setOrigin] = useState<{ key: string; preset: RelightPresetId } | null>(null);
  const preset = useMemo(
    () => light.mood ?? (origin?.key === key ? origin.preset : closestPreset(light)),
    [key, light, origin],
  );
  const patch = useCallback(
    (changes: Partial<RelightParams>) => {
      const moved = { ...light, ...changes };
      const next = normalizeRelightParams(
        matchesPreset(moved, preset)
          ? { ...moved, preset }
          : {
              ...moved,
              preset: 'custom',
              mood: light.preset === 'custom' ? light.mood : light.preset,
            },
      );
      setOrigin({ key: JSON.stringify(next), preset });
      write(next);
    },
    [light, preset, write],
  );
  return { light, key, preset, patch, write };
}

interface LoadedSource {
  id: string;
  src: string;
  image: RgbaImage;
  tile: RgbaImage;
}

function samePixels(a: RgbaImage, b: RgbaImage) {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.data.every((value, index) => value === b.data[index])
  );
}

async function loadSource(id: string, src: string): Promise<LoadedSource> {
  const full = await loadRgba(src);
  const scale = Math.min(1, PREVIEW_MAX_SIDE / Math.max(full.width, full.height));
  const image =
    scale < 1
      ? await loadRgba(src, {
          width: Math.max(1, Math.round(full.width * scale)),
          height: Math.max(1, Math.round(full.height * scale)),
        })
      : full;
  return { id, src, image, tile: await loadTileImage(src, image.width, image.height) };
}

/** The picture at preview size, its tile size and its depth. */
export function useRelightSource(
  sourceId: string | null,
  sourceSrc: string | null,
  relief: boolean,
  modelReady: boolean,
) {
  const [source, setSource] = useState<LoadedSource | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [depth, setDepth] = useState<{ image: RgbaImage; field: DepthField } | null>(null);
  const [depthError, setDepthError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    setDepthError(null);
    if (!sourceId || !sourceSrc) return;
    loadSource(sourceId, sourceSrc)
      .then((next) => {
        if (cancelled) return;
        // Saving an upload changes its address, not its picture. The image object stays, so its
        // depth stays too.
        setSource((shown) =>
          shown?.id === next.id && samePixels(shown.image, next.image)
            ? { ...shown, src: next.src }
            : next,
        );
      })
      .catch((reason: unknown) => {
        if (!cancelled) setLoadError(errorText(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [sourceId, sourceSrc]);

  const current = sourceSrc && source?.id === sourceId ? source : null;
  const image = current?.image ?? null;
  const field = image && depth?.image === image ? depth.field : null;
  const reading = Boolean(image && relief && modelReady && !field && !depthError);
  // Depth is local and free, so it needs no button.
  useEffect(() => {
    if (!reading || !image) return;
    let cancelled = false;
    estimateLocalDepth(image)
      .then((result) => {
        if (!cancelled) setDepth({ image, field: result.field });
      })
      .catch((reason: unknown) => {
        if (!cancelled) setDepthError(errorText(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [image, reading]);

  return {
    image,
    tile: current?.tile ?? null,
    /** The picture on screen is the one that will be sent. */
    current: current?.src === sourceSrc,
    field,
    reading,
    loadError,
    depthError,
    retryDepth: useCallback(() => setDepthError(null), []),
  };
}
