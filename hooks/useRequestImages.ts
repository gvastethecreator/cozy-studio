import { useEffect, useState } from 'react';
import type { CatalogImage } from '../packages/shared/src';
import { queryCatalog } from '../services/studio-api/catalog';

interface RequestImages {
  id: string;
  images: ReadonlyMap<string, CatalogImage>;
  total: number;
}

const NO_IMAGES: RequestImages = { id: '', images: new Map(), total: 0 };

/** The Library images that a request made, by job. It reads them again when `completed` changes. */
export function useRequestImages(
  { batchId, jobId }: { batchId: string | null; jobId: string },
  completed: number,
): RequestImages {
  const id = batchId ?? jobId;
  const [loaded, setLoaded] = useState(NO_IMAGES);
  useEffect(() => {
    if (!completed) return;
    let closed = false;
    queryCatalog({ ...(batchId ? { batchId } : { jobId }), sort: 'asc', limit: 24 }).then(
      (page) => {
        if (closed) return;
        const images = page.images.flatMap((image) =>
          image.jobId ? ([[image.jobId, image]] as const) : [],
        );
        setLoaded({ id, images: new Map(images), total: page.total });
      },
      // The card keeps its text; the next change reads the images again.
      () => undefined,
    );
    return () => {
      closed = true;
    };
  }, [id, batchId, jobId, completed]);
  return completed && loaded.id === id ? loaded : NO_IMAGES;
}
