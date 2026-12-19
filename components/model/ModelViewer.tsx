import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconAlertTriangleFilled as AlertIcon,
  IconCube as CubeIcon,
  IconCubeOff as CubeOffIcon,
  IconDownloadFilled as DownloadIcon,
  IconLoader2 as LoaderIcon,
  IconRefresh as RetryIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import Tooltip from '../StudioTooltip';
import { formatBytes, formatNumber, useT } from '../../lib/i18n';
import type { CatalogImageModel } from '../../packages/shared/src';
import { fetchCatalogModel } from '../../services/studio-api/catalog';
import { exportCatalogModel } from './exportModel';
import type { ModelScene } from './modelScene';

type ViewerState = 'loading' | 'ready' | 'failed' | 'missing' | 'no-webgl';

interface ModelViewerProps {
  imageId: string;
  preview: string;
  /** The model's facts when the entry was read in detail; the card shows them. */
  model?: CatalogImageModel;
  /** Hands the view reset to the viewer's tool pill once the model is drawn. */
  onResetViewChange?: (reset: (() => void) | null) => void;
}

/**
 * Turns the 3D model kept with a picture (ADR 0023). The scene and Three.js load on demand. Every
 * state keeps the stage size; a state that cannot show the model offers Export model instead.
 */
export function ModelViewer({ imageId, preview, model, onResetViewChange }: ModelViewerProps) {
  const { t } = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ViewerState>('loading');
  const [attempt, setAttempt] = useState(0);
  const [exportState, setExportState] = useState<'idle' | 'pending' | 'failed'>('idle');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const controller = new AbortController();
    let scene: ModelScene | null = null;
    let context: WebGL2RenderingContext | null = null;
    let cancelled = false;
    setState('loading');
    setExportState('idle');
    onResetViewChange?.(null);
    void (async () => {
      const module = await import('./modelScene');
      if (cancelled) return;
      context = module.modelContext();
      if (!context) {
        setState('no-webgl');
        return;
      }
      const response = await fetchCatalogModel(imageId, { signal: controller.signal });
      if (!response) {
        if (!cancelled) setState('missing');
        return;
      }
      const bytes = await response.arrayBuffer();
      if (cancelled) return;
      const mounted = await module.mountModelScene(host, bytes, context, controller.signal);
      if (cancelled || !mounted) {
        mounted?.dispose();
        return;
      }
      scene = mounted;
      setState('ready');
      onResetViewChange?.(() => mounted.resetView());
    })().catch(() => {
      if (!cancelled) setState('failed');
    });
    return () => {
      cancelled = true;
      controller.abort();
      scene?.dispose();
      context?.getExtension('WEBGL_lose_context')?.loseContext();
      onResetViewChange?.(null);
    };
  }, [imageId, attempt, onResetViewChange]);

  const runExport = useCallback(() => {
    setExportState('pending');
    exportCatalogModel(imageId).then(
      () => setExportState('idle'),
      () => setExportState('failed'),
    );
  }, [imageId]);

  const facts = model
    ? [
        t('model.trianglesCount', { count: formatNumber(model.stats.triangles) }),
        formatBytes(model.sizeBytes),
      ].join(' · ')
    : null;
  const exportButton = (
    <Button
      variant={state === 'ready' ? 'ghost' : 'secondary'}
      size={state === 'ready' ? 'icon' : 'sm'}
      type="button"
      aria-label={t('model.export')}
      status={
        exportState === 'pending' ? 'pending' : exportState === 'failed' ? 'error' : undefined
      }
      onClick={runExport}
      className="model-viewer-export"
    >
      <DownloadIcon width={16} height={16} aria-hidden="true" />
      {state === 'ready' ? null : t('model.export')}
    </Button>
  );

  return (
    <div
      className="model-viewer"
      data-state={state}
      aria-busy={state === 'loading'}
      onContextMenu={(event) => {
        event.stopPropagation();
        event.preventDefault();
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <div
        ref={hostRef}
        className="model-viewer-host"
        aria-hidden={state !== 'ready'}
        role="img"
        aria-label={t('model.canvasLabel')}
      />
      {state === 'ready' ? (
        <div className="model-viewer-card">
          <CubeIcon width={16} height={16} aria-hidden="true" />
          <Tooltip content={t('model.controlsHint')} position="bottom">
            <span className="model-viewer-card-text" tabIndex={0}>
              <span className="model-viewer-card-title">{t('model.title')}</span>
              {facts ? <span className="model-viewer-card-facts">{facts}</span> : null}
            </span>
          </Tooltip>
          <Tooltip
            content={exportState === 'failed' ? t('model.exportFailed') : t('model.export')}
            position="bottom"
          >
            {exportButton}
          </Tooltip>
        </div>
      ) : (
        <div
          className="model-viewer-status"
          role={state === 'loading' ? 'status' : 'alert'}
          aria-live="polite"
        >
          {state === 'no-webgl' && <img src={preview} alt="" className="model-viewer-preview" />}
          {state === 'loading' && model && (
            <span className="model-viewer-card-facts">{formatBytes(model.sizeBytes)}</span>
          )}
          {state === 'loading' ? (
            <LoaderIcon
              width={28}
              height={28}
              className="motion-safe:animate-spin"
              aria-hidden="true"
            />
          ) : state === 'no-webgl' ? (
            <CubeOffIcon width={28} height={28} aria-hidden="true" />
          ) : (
            <AlertIcon width={28} height={28} className="model-viewer-alert" aria-hidden="true" />
          )}
          <p className="model-viewer-status-title">
            {state === 'loading'
              ? t('model.loading')
              : state === 'no-webgl'
                ? t('model.noWebgl')
                : state === 'missing'
                  ? t('model.missing')
                  : t('model.failed')}
          </p>
          {state === 'loading' ? null : (
            <p className="model-viewer-status-detail">
              {state === 'no-webgl'
                ? t('model.noWebglHint')
                : state === 'missing'
                  ? t('model.missingHint')
                  : t('model.failedHint')}
            </p>
          )}
          {state === 'failed' || state === 'missing' ? (
            <div className="model-viewer-status-actions">
              <Button
                variant="default"
                size="sm"
                type="button"
                onClick={() => setAttempt((value) => value + 1)}
              >
                <RetryIcon width={16} height={16} aria-hidden="true" />
                {t('model.retry')}
              </Button>
              {state === 'failed' ? exportButton : null}
            </div>
          ) : state === 'no-webgl' ? (
            <div className="model-viewer-status-actions">{exportButton}</div>
          ) : null}
          {exportState === 'failed' ? (
            <p className="model-viewer-status-detail">{t('model.exportFailed')}</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
