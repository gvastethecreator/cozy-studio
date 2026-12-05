import { create } from 'zustand';
import { measureImage } from '../lib/measure/measure';
import { MediaType, type MeasuredImage, type UploadedMedia } from '../types';
import { sessionImageUrl } from './workspaceStore';

/**
 * What comparing a result needs besides the agent's text. Delta E bars come from the
 * colors of the result, measured here in the browser and never saved with the session. Not
 * persisted.
 */
export interface MeasuredImageEntry {
  /** `unsupported`: not a PNG, JPEG, WebP or GIF (a dry run draws an SVG), so no agent can read it. */
  status: 'loading' | 'ready' | 'missing' | 'unsupported' | 'failed';
  measured?: MeasuredImage;
  mimeType?: string;
}

interface CompareState {
  /** Colors of images read by id (a result or a reference), by image id. */
  images: Record<string, MeasuredImageEntry>;
  /** The prompts being compared now, by result id. */
  running: Record<string, boolean>;
  errors: Record<string, string | null>;
  /** Reads and measures an image once; later calls share the same promise. */
  measureById: (imageId: string) => Promise<MeasuredImageEntry>;
  setRunning: (resultId: string, running: boolean) => void;
  setError: (resultId: string, message: string | null) => void;
}

/** What an analysis can read. */
const RASTER_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

const inflight = new Map<string, Promise<MeasuredImageEntry>>();

export const useCompareStore = create<CompareState>((set, get) => ({
  images: {},
  running: {},
  errors: {},
  measureById: (imageId) => {
    const known = get().images[imageId];
    if (known && known.status !== 'loading' && known.status !== 'failed')
      return Promise.resolve(known);
    const shared = inflight.get(imageId);
    if (shared) return shared;
    set((state) => ({ images: { ...state.images, [imageId]: { status: 'loading' } } }));
    const read = (async (): Promise<MeasuredImageEntry> => {
      try {
        const response = await fetch(sessionImageUrl(imageId));
        if (response.status === 404) return { status: 'missing' };
        if (!response.ok) return { status: 'failed' };
        const blob = await response.blob();
        if (!RASTER_TYPES.has(blob.type)) return { status: 'unsupported', mimeType: blob.type };
        return { status: 'ready', measured: await measureImage(blob), mimeType: blob.type };
      } catch {
        return { status: 'failed' };
      }
    })().then((entry) => {
      inflight.delete(imageId);
      set((state) => ({ images: { ...state.images, [imageId]: entry } }));
      return entry;
    });
    inflight.set(imageId, read);
    return read;
  },
  setRunning: (resultId, running) =>
    set((state) => ({ running: { ...state.running, [resultId]: running } })),
  setError: (resultId, message) =>
    set((state) => ({ errors: { ...state.errors, [resultId]: message } })),
}));

/** The result image as the analysis names it: by its catalog id, no bytes. */
export const resultMedia = (catalogImageId: string, mimeType: string): UploadedMedia => ({
  name: catalogImageId,
  mimeType,
  type: MediaType.IMAGE,
  previewUrl: sessionImageUrl(catalogImageId),
  catalogImageId,
});
