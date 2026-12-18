import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconRefresh as ResetIcon,
  IconSunFilled as SunIcon,
  IconX as CloseIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/Slider';
import { decodeCameraSpaceNormalRgb } from '../packages/shared/src/visualPerceptionContract';
import { t } from '../lib/i18n';

interface NormalMapRelightInspectorProps {
  src: string;
  onClose: () => void;
}

interface DecodedNormalsBuffer {
  width: number;
  height: number;
  normals: Float32Array;
  rgba: Uint8ClampedArray;
}

interface RelightSettings {
  lightX: number;
  lightY: number;
  lightZ: number;
  intensity: number;
  ambient: number;
  specular: number;
  lightColorIndex: number;
  showRawNormals: boolean;
}

const LIGHT_PRESETS = [
  { label: 'Warm', rgb: [1.0, 0.94, 0.84] as const, hex: '#FFF0D6' },
  { label: 'Daylight', rgb: [0.95, 0.98, 1.0] as const, hex: '#F2FAFF' },
  { label: 'Cyan', rgb: [0.4, 0.92, 1.0] as const, hex: '#66EBFF' },
  { label: 'Coral', rgb: [1.0, 0.55, 0.45] as const, hex: '#FF8C73' },
] as const;

const PRESET_KEYS = {
  Warm: 'normalRelight.preset.warm',
  Daylight: 'normalRelight.preset.daylight',
  Cyan: 'normalRelight.preset.cyan',
  Coral: 'normalRelight.preset.coral',
} as const;

const DEFAULT_SETTINGS: RelightSettings = {
  lightX: 0.35,
  lightY: 0.3,
  lightZ: 0.65,
  intensity: 1.15,
  ambient: 0.18,
  specular: 0.35,
  lightColorIndex: 0,
  showRawNormals: false,
};

const MAX_BUFFER_DIM = 960;

function decodeNormalsFromImage(img: HTMLImageElement): DecodedNormalsBuffer | null {
  const scale = Math.min(1, MAX_BUFFER_DIM / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  const { data: rgba } = ctx.getImageData(0, 0, width, height);
  const pixelCount = width * height;
  const normals = new Float32Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4;
    const [nx, ny, nz] = decodeCameraSpaceNormalRgb(
      rgba[offset]!,
      rgba[offset + 1]!,
      rgba[offset + 2]!,
    );
    const nOffset = i * 3;
    normals[nOffset] = nx;
    normals[nOffset + 1] = ny;
    normals[nOffset + 2] = nz;
  }
  return { width, height, normals, rgba };
}

function renderRelitNormals(
  canvas: HTMLCanvasElement,
  buffer: DecodedNormalsBuffer,
  settings: RelightSettings,
) {
  if (canvas.width !== buffer.width || canvas.height !== buffer.height) {
    canvas.width = buffer.width;
    canvas.height = buffer.height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height, normals, rgba } = buffer;
  if (settings.showRawNormals) {
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    return;
  }
  const out = ctx.createImageData(width, height);
  const dst = out.data;
  const [lr, lg, lb] = LIGHT_PRESETS[settings.lightColorIndex]!.rgb;
  const invW = 1 / Math.max(1, width - 1);
  const invH = 1 / Math.max(1, height - 1);
  for (let y = 0; y < height; y += 1) {
    const dy = -(settings.lightY - y * invH);
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const a = rgba[idx * 4 + 3]!;
      const dstOffset = idx * 4;
      if (a === 0) continue;
      const nOffset = idx * 3;
      const nx = normals[nOffset]!;
      const ny = normals[nOffset + 1]!;
      const nz = normals[nOffset + 2]!;
      const dx = settings.lightX - x * invW;
      const dz = settings.lightZ;
      const dist = Math.hypot(dx, dy, dz) || 1;
      const lx = dx / dist;
      const ly = dy / dist;
      const lz = dz / dist;
      const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
      const hLen = Math.hypot(lx, ly, lz + 1) || 1;
      const ndoth = Math.max(0, (nx * lx + ny * ly + nz * (lz + 1)) / hLen);
      const spec = settings.specular * Math.pow(ndoth, 28);
      const shade = settings.ambient + ndotl * settings.intensity;
      dst[dstOffset] = Math.min(255, Math.round((shade * lr + spec) * 235));
      dst[dstOffset + 1] = Math.min(255, Math.round((shade * lg + spec) * 235));
      dst[dstOffset + 2] = Math.min(255, Math.round((shade * lb + spec) * 235));
      dst[dstOffset + 3] = a;
    }
  }
  ctx.putImageData(out, 0, 0);
}

function RelightHeaderBar({
  ready,
  showRawNormals,
  onToggleRaw,
  onReset,
  onClose,
}: {
  ready: boolean;
  showRawNormals: boolean;
  onToggleRaw: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-3 py-1.5 text-xs">
      <span className="inline-flex items-center gap-1.5 font-medium text-[color:var(--wb-ink)]">
        <SunIcon width={14} height={14} aria-hidden="true" />
        {t('normalRelight.title')}
      </span>
      {ready && !showRawNormals ? (
        <span className="text-[color:var(--wb-muted)]">{t('normalRelight.drag')}</span>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-1">
        {ready ? (
          <>
            <Button
              type="button"
              size="xs"
              variant={showRawNormals ? 'default' : 'secondary'}
              aria-pressed={showRawNormals}
              onClick={onToggleRaw}
            >
              {showRawNormals ? t('normalRelight.showRelit') : t('normalRelight.showNormals')}
            </Button>
            <Button type="button" size="xs" variant="ghost" onClick={onReset}>
              <ResetIcon width={13} height={13} aria-hidden="true" />
              {t('composer.options.workflowReset')}
            </Button>
          </>
        ) : null}
        <Button
          type="button"
          size="xs"
          variant="ghost"
          data-tooltip={t('normalRelight.exit')}
          onClick={onClose}
          aria-label={t('normalRelight.exit')}
        >
          <CloseIcon width={14} height={14} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function RelightControlsBar({
  settings,
  hoverInfo,
  onPatch,
}: {
  settings: RelightSettings;
  hoverInfo: string | null;
  onPatch: (patch: Partial<RelightSettings>) => void;
}) {
  return (
    <div className="flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-[color:var(--wb-muted)]">{t('normalRelight.light')}</span>
          {LIGHT_PRESETS.map((preset, index) => (
            <button
              key={preset.label}
              type="button"
              aria-label={t('normalRelight.lightAria', { name: t(PRESET_KEYS[preset.label]) })}
              data-tooltip={t('normalRelight.lightAria', { name: t(PRESET_KEYS[preset.label]) })}
              aria-pressed={settings.lightColorIndex === index}
              onClick={() => onPatch({ lightColorIndex: index })}
              style={{ backgroundColor: preset.hex }}
              className={`size-4 rounded-full border ${
                settings.lightColorIndex === index
                  ? 'border-white ring-2 ring-[color:var(--wb-accent)]'
                  : 'border-black/40 opacity-80 hover:opacity-100'
              }`}
            />
          ))}
        </div>
        <label className="flex w-28 items-center gap-1.5">
          <span className="shrink-0 text-[color:var(--wb-muted)]">{t('normalRelight.height')}</span>
          <Slider
            min={15}
            max={180}
            step={5}
            value={Math.round(settings.lightZ * 100)}
            aria-label={t('normalRelight.lightHeight')}
            onValueChange={(value) => onPatch({ lightZ: value / 100 })}
          />
        </label>
        <label className="flex w-28 items-center gap-1.5">
          <span className="shrink-0 text-[color:var(--wb-muted)]">{t('normalRelight.power')}</span>
          <Slider
            min={30}
            max={200}
            step={5}
            value={Math.round(settings.intensity * 100)}
            aria-label={t('normalRelight.lightIntensity')}
            onValueChange={(value) => onPatch({ intensity: value / 100 })}
          />
        </label>
        <label className="flex w-28 items-center gap-1.5">
          <span className="shrink-0 text-[color:var(--wb-muted)]">{t('normalRelight.spec')}</span>
          <Slider
            min={0}
            max={100}
            step={5}
            value={Math.round(settings.specular * 100)}
            aria-label={t('normalRelight.specular')}
            onValueChange={(value) => onPatch({ specular: value / 100 })}
          />
        </label>
      </div>
      <span className="font-mono text-[11px] text-[color:var(--wb-muted)]">
        {hoverInfo ?? t('normalRelight.hover')}
      </span>
    </div>
  );
}

export const NormalMapRelightInspector: React.FC<NormalMapRelightInspectorProps> = ({
  src,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bufferRef = useRef<DecodedNormalsBuffer | null>(null);
  const draggingRef = useRef(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [settings, setSettings] = useState<RelightSettings>(DEFAULT_SETTINGS);
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);

  const patchSettings = useCallback(
    (patch: Partial<RelightSettings>) => setSettings((prev) => ({ ...prev, ...patch })),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setHoverInfo(null);
    bufferRef.current = null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const decoded = decodeNormalsFromImage(img);
        bufferRef.current = decoded;
        setStatus(decoded ? 'ready' : 'error');
      } catch {
        setStatus('error');
      }
    };
    img.onerror = () => {
      if (!cancelled) setStatus('error');
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src, attempt]);

  useEffect(() => {
    if (status === 'ready' && canvasRef.current && bufferRef.current) {
      renderRelitNormals(canvasRef.current, bufferRef.current, settings);
    }
  }, [settings, status]);

  const updateLight = useCallback((clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const lightX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const lightY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    setSettings((prev) => ({ ...prev, lightX, lightY }));
  }, []);

  const updateHover = useCallback((clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const buffer = bufferRef.current;
    if (!rect || !buffer || rect.width <= 0 || rect.height <= 0) return;
    const px = Math.max(
      0,
      Math.min(buffer.width - 1, Math.floor(((clientX - rect.left) / rect.width) * buffer.width)),
    );
    const py = Math.max(
      0,
      Math.min(buffer.height - 1, Math.floor(((clientY - rect.top) / rect.height) * buffer.height)),
    );
    const idx = py * buffer.width + px;
    setHoverInfo(
      `RGB(${buffer.rgba[idx * 4]}, ${buffer.rgba[idx * 4 + 1]}, ${buffer.rgba[idx * 4 + 2]}) → N(${buffer.normals[idx * 3]!.toFixed(2)}, ${buffer.normals[idx * 3 + 1]!.toFixed(2)}, ${buffer.normals[idx * 3 + 2]!.toFixed(2)})`,
    );
  }, []);

  const endDrag = useCallback((event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    draggingRef.current = false;
  }, []);

  return (
    <div
      className="flex size-full min-h-0 flex-col items-center justify-between gap-3 p-4"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <RelightHeaderBar
        ready={status === 'ready'}
        showRawNormals={settings.showRawNormals}
        onToggleRaw={() => patchSettings({ showRawNormals: !settings.showRawNormals })}
        onReset={() => setSettings(DEFAULT_SETTINGS)}
        onClose={onClose}
      />
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        {status === 'loading' ? (
          <p role="status" className="text-xs text-[color:var(--wb-muted)]">
            {t('normalRelight.decoding')}
          </p>
        ) : status === 'error' ? (
          <div className="grid justify-items-center gap-2 px-9 text-center">
            <p role="alert" className="text-xs text-[color:var(--wb-ink)]">
              {t('normalRelight.readFailed')}
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setAttempt((n) => n + 1)}
            >
              {t('viewer.retry')}
            </Button>
          </div>
        ) : (
          <div className="relative inline-block max-h-full max-w-full">
            <canvas
              ref={canvasRef}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                draggingRef.current = true;
                updateLight(event.clientX, event.clientY);
              }}
              onPointerMove={(event) => {
                updateHover(event.clientX, event.clientY);
                if (draggingRef.current) updateLight(event.clientX, event.clientY);
              }}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onPointerLeave={() => setHoverInfo(null)}
              className="block max-h-[calc(100vh-250px)] max-w-full cursor-crosshair rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] object-contain shadow-lg"
            />
            {!settings.showRawNormals ? (
              <div
                aria-hidden="true"
                style={{
                  left: `${settings.lightX * 100}%`,
                  top: `${settings.lightY * 100}%`,
                  backgroundColor: LIGHT_PRESETS[settings.lightColorIndex]!.hex,
                }}
                className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black/80 ring-2 ring-white/80"
              />
            ) : null}
          </div>
        )}
      </div>
      {status === 'ready' ? (
        <RelightControlsBar settings={settings} hoverInfo={hoverInfo} onPatch={patchSettings} />
      ) : null}
    </div>
  );
};
