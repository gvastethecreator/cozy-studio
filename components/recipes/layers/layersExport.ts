// ZIP export for the Layers workflow: one PNG per layer, the stack and the order. Browser only;
// it starts only from the user's Download click.
import { downloadBlob } from '../../../utils/fileUtils';
import { rgbaToPngBlob, type RgbaImage } from '../depth/depthImage';

function slug(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'layer'
  );
}

/** `layers` runs bottom to top: the background first. */
export async function exportLayersZip(input: {
  sourceName: string;
  layers: readonly { name: string; role: 'background' | 'element'; image: RgbaImage }[];
  stack: RgbaImage;
}) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const files: { file: string; name: string; role: string }[] = [];
  for (const [index, layer] of input.layers.entries()) {
    const file = `${String(index).padStart(2, '0')}-${slug(layer.name)}.png`;
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Encode one full-size layer at a time to bound memory.
    zip.file(file, await rgbaToPngBlob(layer.image));
    files.push({ file, name: layer.name, role: layer.role });
  }
  zip.file('stack.png', await rgbaToPngBlob(input.stack));
  zip.file(
    'layers.json',
    JSON.stringify(
      {
        source: input.sourceName,
        width: input.stack.width,
        height: input.stack.height,
        order: 'bottom-to-top',
        layers: files,
      },
      null,
      2,
    ),
  );
  const base = input.sourceName.replace(/\.[a-z0-9]+$/i, '') || 'image';
  downloadBlob(await zip.generateAsync({ type: 'blob' }), `${base}-layers.zip`);
}
