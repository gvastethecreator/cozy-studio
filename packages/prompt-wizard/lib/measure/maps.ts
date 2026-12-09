import { deltaEOk, hexToRgb, type PixelBuffer } from './color';

export interface PixelMapsResult {
  width: number;
  height: number;
  notan3Url: string;
  notan5Url: string;
  edgesUrl: string;
  edgeDensityPct: number;
  highlightColorUrl: (hex: string, threshold?: number) => string;
}

function pixelsToDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imageData = ctx.createImageData(width, height);
  imageData.data.set(rgba);
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

function posterizeBuffer({ data, width, height }: PixelBuffer, levels: 3 | 5): string {
  const out = new Uint8ClampedArray(width * height * 4);
  const step = 255 / (levels - 1);
  for (let i = 0; i < width * height * 4; i += 4) {
    const a = data[i + 3];
    if (a < 8) {
      out[i + 3] = 0;
      continue;
    }
    const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    const bucket = Math.min(levels - 1, Math.floor((luma / 256) * levels));
    const gray = Math.round(bucket * step);
    out[i] = gray;
    out[i + 1] = gray;
    out[i + 2] = gray;
    out[i + 3] = a;
  }
  return pixelsToDataUrl(out, width, height);
}

function sobelEdgesBuffer({ data, width, height }: PixelBuffer): {
  url: string;
  densityPct: number;
} {
  const luma = new Float32Array(width * height);
  for (let p = 0; p < width * height; p += 1) {
    const i = p * 4;
    luma[p] = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  const out = new Uint8ClampedArray(width * height * 4);
  let strongCount = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const idx = y * width + x;
      const tl = luma[idx - width - 1];
      const t = luma[idx - width];
      const tr = luma[idx - width + 1];
      const l = luma[idx - 1];
      const r = luma[idx + 1];
      const bl = luma[idx + width - 1];
      const b = luma[idx + width];
      const br = luma[idx + width + 1];
      const gx = -tl - 2 * l - bl + tr + 2 * r + br;
      const gy = -tl - 2 * t - tr + bl + 2 * b + br;
      const mag = Math.min(255, Math.round(Math.hypot(gx, gy) * 0.45));
      if (mag > 48) strongCount += 1;
      const oi = idx * 4;
      // Dark teal -> warm gold -> hot crimson density ramp
      out[oi] = mag > 110 ? mag : Math.round(mag * 0.35);
      out[oi + 1] = mag > 180 ? Math.round(mag * 0.55) : Math.round(mag * 0.85);
      out[oi + 2] = mag < 70 ? Math.min(255, mag * 2) : 32;
      out[oi + 3] = 235;
    }
  }
  const innerPixels = Math.max(1, (width - 2) * (height - 2));
  return {
    url: pixelsToDataUrl(out, width, height),
    densityPct: Math.round((strongCount / innerPixels) * 100),
  };
}

/** Builds interactive Notan (3/5), Sobel edge heatmap, and per-swatch region highlights off one downscaled bitmap. */
export async function buildMeasuredImageMaps(
  src: string,
  maxEdge = 256,
): Promise<PixelMapsResult | null> {
  if (typeof document === 'undefined' || !src) return null;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
  const natW = img.naturalWidth || 1;
  const natH = img.naturalHeight || 1;
  const scale = Math.min(1, maxEdge / Math.max(natW, natH));
  const width = Math.max(4, Math.round(natW * scale));
  const height = Math.max(4, Math.round(natH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  const buffer: PixelBuffer = ctx.getImageData(0, 0, width, height);
  const notan3Url = posterizeBuffer(buffer, 3);
  const notan5Url = posterizeBuffer(buffer, 5);
  const edges = sobelEdgesBuffer(buffer);
  const cache = new Map<string, string>();

  const highlightColorUrl = (hex: string, threshold = 0.14) => {
    const key = `${hex}:${threshold}`;
    const existing = cache.get(key);
    if (existing) return existing;
    const target = hexToRgb(hex);
    const out = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height * 4; i += 4) {
      if (buffer.data[i + 3] < 8) continue;
      const dist = deltaEOk(target, {
        r: buffer.data[i],
        g: buffer.data[i + 1],
        b: buffer.data[i + 2],
      });
      if (dist <= threshold) {
        out[i] = target.r;
        out[i + 1] = target.g;
        out[i + 2] = target.b;
        out[i + 3] = 225;
      } else {
        // Dim non-matching region gently so matching regions pop cleanly on the hero.
        out[i] = 10;
        out[i + 1] = 12;
        out[i + 2] = 16;
        out[i + 3] = 165;
      }
    }
    const url = pixelsToDataUrl(out, width, height);
    cache.set(key, url);
    return url;
  };

  return {
    width,
    height,
    notan3Url,
    notan5Url,
    edgesUrl: edges.url,
    edgeDensityPct: edges.densityPct,
    highlightColorUrl,
  };
}
