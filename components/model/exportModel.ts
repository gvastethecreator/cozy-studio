import { fetchCatalogModel } from '../../services/studio-api/catalog';
import { downloadBlob } from '../../utils/fileUtils';

/** Export model: save a copy of the GLB kept with an image, named after the image (ADR 0023). */
export async function exportCatalogModel(imageId: string) {
  const response = await fetchCatalogModel(imageId, { download: true });
  if (!response) throw new Error('Model file missing');
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const filename = encoded ? decodeURIComponent(encoded) : 'model.glb';
  downloadBlob(await response.blob(), filename);
}
