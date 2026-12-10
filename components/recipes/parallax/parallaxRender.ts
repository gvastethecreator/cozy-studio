// Draws and exports the Parallax result. Browser only; spends no provider usage.
import { downloadBlob } from '../../../utils/fileUtils';
import { rgbaToCanvas, rgbaToPngBlob, type RgbaImage } from '../depth/depthImage';
import { coverScale, layerOffsets, type ParallaxIntensity } from './parallaxLayers';

export type ParallaxMotion = 'orbit' | 'sway' | 'pointer';

export interface ParallaxScene {
  width: number;
  height: number;
  /** Back to front. Layer 0 is opaque; the others carry alpha. */
  layers: HTMLCanvasElement[];
  focusLayer: number;
  intensity: ParallaxIntensity;
}

export function sceneFromLayers(
  layers: RgbaImage[],
  focusLayer: number,
  intensity: ParallaxIntensity,
): ParallaxScene {
  return {
    width: layers[0]?.width ?? 1,
    height: layers[0]?.height ?? 1,
    layers: layers.map(rgbaToCanvas),
    focusLayer,
    intensity,
  };
}

/** Camera position in [-1, 1] at time `t` seconds for the looping motions. */
export function cameraAt(motion: Exclude<ParallaxMotion, 'pointer'>, t: number, period = 4) {
  const phase = (t / period) * Math.PI * 2;
  return motion === 'orbit'
    ? { cx: Math.cos(phase), cy: Math.sin(phase) }
    : { cx: Math.sin(phase), cy: 0 };
}

export function drawParallaxFrame(
  context: CanvasRenderingContext2D,
  scene: ParallaxScene,
  camera: { cx: number; cy: number },
) {
  const { width, height } = context.canvas;
  const scale = coverScale({
    layers: scene.layers.length,
    focusLayer: scene.focusLayer,
    intensity: scene.intensity,
  });
  const offsets = layerOffsets({
    layers: scene.layers.length,
    focusLayer: scene.focusLayer,
    width,
    intensity: scene.intensity,
    cx: camera.cx,
    cy: camera.cy,
  });
  const drawWidth = width * scale;
  const drawHeight = height * scale;
  context.clearRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  scene.layers.forEach((layer, index) => {
    context.drawImage(
      layer,
      (width - drawWidth) / 2 + offsets[index].x,
      (height - drawHeight) / 2 + offsets[index].y,
      drawWidth,
      drawHeight,
    );
  });
}

function baseName(name: string) {
  return (
    name
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w.-]+/g, '-')
      .slice(0, 60) || 'parallax'
  );
}

/** ZIP with one PNG per layer (back to front), the depth map and a small JSON manifest. */
export async function exportParallaxZip(input: {
  sourceName: string;
  layers: RgbaImage[];
  depth: RgbaImage;
  thresholds: number[];
  depthSource: 'local' | 'model';
}) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const name = baseName(input.sourceName);
  const files: string[] = [];
  for (const [index, layer] of input.layers.entries()) {
    const role =
      index === 0 ? 'back' : index === input.layers.length - 1 ? 'front' : `middle-${index}`;
    const file = `${String(index).padStart(2, '0')}-${role}.png`;
    files.push(file);
    zip.file(file, await rgbaToPngBlob(layer));
  }
  zip.file('depth.png', await rgbaToPngBlob(input.depth));
  zip.file(
    'parallax.json',
    JSON.stringify(
      {
        version: 1,
        width: input.layers[0]?.width ?? 0,
        height: input.layers[0]?.height ?? 0,
        layers: files,
        order: 'back-to-front',
        depth: { file: 'depth.png', encoding: 'white-is-near', source: input.depthSource },
        thresholds: input.thresholds,
      },
      null,
      2,
    ),
  );
  downloadBlob(await zip.generateAsync({ type: 'blob' }), `${name}-parallax-layers.zip`);
}

export function canRecordWebm() {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
    MediaRecorder.isTypeSupported('video/webm')
  );
}

/** Records one loop of the motion to WebM and downloads it. */
export async function exportParallaxWebm(input: {
  sourceName: string;
  scene: ParallaxScene;
  motion: Exclude<ParallaxMotion, 'pointer'>;
  seconds?: number;
  maxSide?: number;
}) {
  const seconds = input.seconds ?? 4;
  const scale = Math.min(
    1,
    (input.maxSide ?? 1280) / Math.max(input.scene.width, input.scene.height),
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((input.scene.width * scale) / 2) * 2;
  canvas.height = Math.round((input.scene.height * scale) / 2) * 2;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is not available.');
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';
  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  drawParallaxFrame(context, input.scene, cameraAt(input.motion, 0, seconds));
  recorder.start();
  const started = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = (performance.now() - started) / 1000;
      drawParallaxFrame(
        context,
        input.scene,
        cameraAt(input.motion, Math.min(t, seconds), seconds),
      );
      if (t >= seconds) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  recorder.stop();
  await stopped;
  for (const track of stream.getTracks()) track.stop();
  downloadBlob(
    new Blob(chunks, { type: 'video/webm' }),
    `${baseName(input.sourceName)}-parallax.webm`,
  );
}
