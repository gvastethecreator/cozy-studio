import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useLatestRef } from './useLatestRef';
import {
  STAGE_VIEW_FOV,
  STAGE_TARGET_Y,
  createCameraStage,
  readStagePalette,
  type CameraStage,
  type CameraStageLabels,
} from './cameraStage';

const loadThree = () => import('three');

type CameraAction = {
  key: keyof CameraViewportState;
  value: number | ((prev: number) => number);
  range: CameraViewportRange;
};

function clampToRange(value: number, range: CameraViewportRange) {
  return Math.min(range.max, Math.max(range.min, value));
}

// Every write (sliders, drag, wheel, restored drafts) stays inside the recipe's accepted ranges.
function cameraReducer(prev: CameraViewportState, action: CameraAction): CameraViewportState {
  const next = typeof action.value === 'function' ? action.value(prev[action.key]) : action.value;
  return { ...prev, [action.key]: clampToRange(next, action.range) };
}

export interface CameraViewportState {
  azimuth: number;
  elevation: number;
  distance: number;
}

export interface CameraViewportRange {
  min: number;
  max: number;
}

export type CameraViewportRanges = Record<keyof CameraViewportState, CameraViewportRange>;

export interface UseCameraViewportOptions {
  aspectRatio: string;
  initialState?: Partial<CameraViewportState>;
  ranges: CameraViewportRanges;
  /** Floor labels for the subject's front and back. */
  labels?: CameraStageLabels;
}

export interface UseCameraViewportResult {
  mountRef: React.RefObject<HTMLDivElement | null>;
  cameraState: CameraViewportState;
  viewportError: string | null;
  /** Grows when the stage opens or changes its colors; 0 while there is no stage. */
  stageVersion: number;
  /** One small picture per camera, as that camera sees the subject. Empty without a stage. */
  renderViews: (views: readonly CameraViewportState[], width: number, height: number) => string[];
  setAzimuth: React.Dispatch<React.SetStateAction<number>>;
  setElevation: React.Dispatch<React.SetStateAction<number>>;
  setDistance: React.Dispatch<React.SetStateAction<number>>;
}

const DEFAULT_LABELS: CameraStageLabels = { front: 'Front', back: 'Back' };

const STAGE_FOV = 36;

/** A stage narrower than it is tall sees the same width, so the circle is never cut at the sides. */
const stageFov = (aspect: number) =>
  aspect >= 1
    ? STAGE_FOV
    : (Math.atan(Math.tan((STAGE_FOV * Math.PI) / 360) / aspect) * 360) / Math.PI;

export const parseAspectRatio = (aspectRatio: string) => {
  const [width = 1, height = 1] = aspectRatio.split(':').map(Number);
  const ratio = width / Math.max(height, 1);
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
};

/** Shortest signed turn from `from` to `to`, in degrees. */
const turnDelta = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

export const useCameraViewport = ({
  aspectRatio,
  initialState,
  ranges,
  labels = DEFAULT_LABELS,
}: UseCameraViewportOptions): UseCameraViewportResult => {
  const initialCamera: CameraViewportState = {
    azimuth: clampToRange(initialState?.azimuth ?? 0, ranges.azimuth),
    elevation: clampToRange(initialState?.elevation ?? 0, ranges.elevation),
    distance: clampToRange(initialState?.distance ?? 100, ranges.distance),
  };
  const [cameraState, dispatch] = useReducer(cameraReducer, initialCamera);
  const { azimuth, elevation, distance } = cameraState;
  const rangesRef = useLatestRef(ranges);
  const labelsRef = useLatestRef(labels);

  const setAzimuth = useCallback(
    (value: number | ((prev: number) => number)) =>
      dispatch({ key: 'azimuth', value, range: rangesRef.current.azimuth }),
    [rangesRef],
  );
  const setElevation = useCallback(
    (value: number | ((prev: number) => number)) =>
      dispatch({ key: 'elevation', value, range: rangesRef.current.elevation }),
    [rangesRef],
  );
  const setDistance = useCallback(
    (value: number | ((prev: number) => number)) =>
      dispatch({ key: 'distance', value, range: rangesRef.current.distance }),
    [rangesRef],
  );

  const [viewportError, setViewportError] = useState<string | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<CameraStage | null>(null);
  const [stageVersion, setStageVersion] = useState(0);
  const renderViewsRef = useRef<UseCameraViewportResult['renderViews']>(() => []);
  const requestRenderRef = useRef<() => void>(() => {});
  const targetRef = useRef<CameraViewportState>(initialCamera);

  useEffect(() => {
    targetRef.current = { azimuth, elevation, distance };
    requestRenderRef.current();
  }, [azimuth, elevation, distance]);

  const { front, back } = labels;
  useEffect(() => {
    stageRef.current?.setLabels({ front, back });
    requestRenderRef.current();
  }, [front, back]);

  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup
  // react-doctor-disable-next-line react-doctor/no-cascading-set-state
  useEffect(() => {
    if (!mountRef.current) return;

    const mountNode = mountRef.current;
    setViewportError(null);
    let cancelled = false;
    let cleanupViewport: (() => void) | undefined;
    let resizeObserver: ResizeObserver | null = null;
    let resizeFrameId = 0;

    const initialize = async () => {
      const THREE = await loadThree();
      if (cancelled || mountRef.current !== mountNode) return;

      const aspect = parseAspectRatio(aspectRatio);
      const width = mountNode.clientWidth;
      const height = mountNode.clientHeight;

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      let pipRenderer: import('three').WebGLRenderer | null = null;
      let stage: CameraStage | null = null;
      cleanupViewport = () => {
        renderer.domElement.remove();
        renderer.dispose();
        pipRenderer?.domElement.remove();
        pipRenderer?.dispose();
        stage?.dispose();
      };
      const configureRenderer = (target: import('three').WebGLRenderer) => {
        target.setClearColor(0x000000, 0);
        target.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        target.toneMapping = THREE.ACESFilmicToneMapping;
        target.toneMappingExposure = 1.05;
        target.shadowMap.enabled = true;
        target.shadowMap.type = THREE.PCFShadowMap;
        // Only the still mannequin casts shadows: draw the shadow map once.
        target.shadowMap.autoUpdate = false;
        target.shadowMap.needsUpdate = true;
      };
      configureRenderer(renderer);
      renderer.setSize(width, height);
      renderer.domElement.style.touchAction = 'none';
      mountNode.appendChild(renderer.domElement);

      stage = await createCameraStage(THREE, {
        aspect,
        palette: readStagePalette(mountNode),
        labels: labelsRef.current,
        fontFamily: getComputedStyle(mountNode).fontFamily,
      });
      if (cancelled) {
        cleanupViewport();
        return;
      }
      stageRef.current = stage;
      const activeStage = stage;

      const camera = new THREE.PerspectiveCamera(
        stageFov(width / height || 1),
        width / height || 1,
        0.1,
        200,
      );
      camera.position.set(19, 14.5, 24.5);
      camera.lookAt(0, STAGE_TARGET_Y - 1.2, 0);

      const pipMountNode = mountNode.querySelector('.pip-viewport') as HTMLElement | null;
      let pipCamera: import('three').PerspectiveCamera | null = null;
      if (pipMountNode) {
        pipCamera = new THREE.PerspectiveCamera(STAGE_VIEW_FOV, aspect, 0.1, 100);
        pipRenderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
        });
        configureRenderer(pipRenderer);
        pipRenderer.setSize(pipMountNode.clientWidth, pipMountNode.clientHeight);
        pipMountNode.appendChild(pipRenderer.domElement);
      }

      // Big jumps (Reset camera, a click far along a slider) ease over a few frames. Small steps
      // from drag, keys and sliders draw at once, so input never runs a frame loop.
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
      const shown: CameraViewportState = { ...targetRef.current };
      let frameId = 0;
      let lastTime = 0;
      let easing = false;
      let disposed = false;

      const draw = () => {
        activeStage.update(shown, pipCamera);
        renderer.render(activeStage.scene, camera);
        if (pipRenderer && pipCamera) {
          activeStage.guides.forEach((guide) => {
            guide.visible = false;
          });
          pipRenderer.render(activeStage.scene, pipCamera);
          activeStage.guides.forEach((guide) => {
            guide.visible = true;
          });
        }
      };

      // The small renderer also draws the pictures of the view choices, then goes back to its size.
      renderViewsRef.current = (views, width, height) => {
        if (disposed || !pipRenderer || !pipMountNode) return [];
        const viewCamera = new THREE.PerspectiveCamera(STAGE_VIEW_FOV, width / height, 0.1, 100);
        const ratio = pipRenderer.getPixelRatio();
        activeStage.guides.forEach((guide) => {
          guide.visible = false;
        });
        pipRenderer.setPixelRatio(1);
        pipRenderer.setSize(width, height, false);
        const pictures = views.map((view) => {
          activeStage.update(view, viewCamera);
          pipRenderer!.render(activeStage.scene, viewCamera);
          return pipRenderer!.domElement.toDataURL('image/webp', 0.85);
        });
        activeStage.guides.forEach((guide) => {
          guide.visible = true;
        });
        pipRenderer.setPixelRatio(ratio);
        pipRenderer.setSize(pipMountNode.clientWidth, pipMountNode.clientHeight);
        draw();
        return pictures;
      };

      const animate = (time: number) => {
        frameId = 0;
        const step = lastTime ? Math.min(0.05, (time - lastTime) / 1000) : 1 / 60;
        lastTime = time;
        const target = targetRef.current;
        const azimuthGap = turnDelta(shown.azimuth, target.azimuth);
        const elevationGap = target.elevation - shown.elevation;
        const distanceGap = target.distance - shown.distance;
        const smallStep =
          Math.abs(azimuthGap) <= 8 && Math.abs(elevationGap) <= 8 && Math.abs(distanceGap) <= 10;
        if (!smallStep && !reducedMotion?.matches) easing = true;
        const ease = easing ? 1 - Math.exp(-step * 14) : 1;
        const settled =
          Math.abs(azimuthGap) < 0.05 &&
          Math.abs(elevationGap) < 0.05 &&
          Math.abs(distanceGap) < 0.1;
        if (settled || ease >= 1) {
          Object.assign(shown, target);
          easing = false;
        } else {
          shown.azimuth = ((shown.azimuth + azimuthGap * ease + 540) % 360) - 180;
          shown.elevation += elevationGap * ease;
          shown.distance += distanceGap * ease;
        }
        draw();
        if (!settled && ease < 1) frameId = requestAnimationFrame(animate);
        else lastTime = 0;
      };

      const requestRender = () => {
        if (disposed || frameId !== 0) return;
        frameId = requestAnimationFrame(animate);
      };
      requestRenderRef.current = requestRender;
      requestRender();
      setStageVersion((version) => version + 1);

      // Drag to orbit (mouse, pen or touch), wheel to zoom.
      let dragPointer: number | null = null;
      let lastX = 0;
      let lastY = 0;
      const canvasElement = renderer.domElement;
      canvasElement.style.cursor = 'grab';

      const onPointerDown = (event: PointerEvent) => {
        if (event.button !== 0) return;
        dragPointer = event.pointerId;
        lastX = event.clientX;
        lastY = event.clientY;
        canvasElement.setPointerCapture?.(event.pointerId);
        canvasElement.style.cursor = 'grabbing';
      };
      const onPointerMove = (event: PointerEvent) => {
        if (event.pointerId !== dragPointer) return;
        const deltaX = event.clientX - lastX;
        const deltaY = event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;
        setAzimuth((previous) => {
          const next = previous + deltaX * 0.5;
          if (next > 180) return next - 360;
          if (next < -180) return next + 360;
          return next;
        });
        setElevation((previous) => previous - deltaY * 0.5);
      };
      const onPointerUp = (event: PointerEvent) => {
        if (event.pointerId !== dragPointer) return;
        dragPointer = null;
        canvasElement.releasePointerCapture?.(event.pointerId);
        canvasElement.style.cursor = 'grab';
      };
      const onWheel = (event: WheelEvent) => {
        event.preventDefault();
        setDistance((previous) => previous - event.deltaY * 0.1);
      };

      canvasElement.addEventListener('pointerdown', onPointerDown);
      canvasElement.addEventListener('pointermove', onPointerMove);
      canvasElement.addEventListener('pointerup', onPointerUp);
      canvasElement.addEventListener('pointercancel', onPointerUp);
      // react-doctor-disable-next-line react-doctor/client-passive-event-listeners
      canvasElement.addEventListener('wheel', onWheel, { passive: false });

      // Theme switches change the workbench tokens on <html>; repaint the stage with them.
      let themeFrameId = 0;
      const themeObserver = new MutationObserver(() => {
        if (themeFrameId !== 0) return;
        themeFrameId = requestAnimationFrame(() => {
          themeFrameId = 0;
          activeStage.setPalette(readStagePalette(mountNode));
          draw();
          setStageVersion((version) => version + 1);
        });
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-theme-appearance'],
      });

      // The effect cleanup disconnects this observer and cancels its pending animation frame.
      // react-doctor-disable-next-line react-doctor/effect-observer-needs-disconnect
      const observer = new ResizeObserver((entries) => {
        if (!Array.isArray(entries) || entries.length === 0) return;

        if (resizeFrameId !== 0) window.cancelAnimationFrame(resizeFrameId);
        resizeFrameId = window.requestAnimationFrame(() => {
          resizeFrameId = 0;
          if (!mountRef.current) return;

          const nextWidth = mountNode.clientWidth;
          const nextHeight = mountNode.clientHeight;
          // Results can take the place of the stage; it keeps its last size until it is back.
          if (!nextWidth || !nextHeight) return;
          camera.aspect = nextWidth / nextHeight;
          camera.fov = stageFov(camera.aspect);
          camera.updateProjectionMatrix();
          renderer.setSize(nextWidth, nextHeight);

          if (pipMountNode && pipRenderer) {
            pipRenderer.setSize(pipMountNode.clientWidth, pipMountNode.clientHeight);
          }

          draw();
        });
      });
      resizeObserver = observer;
      observer.observe(mountNode);

      cleanupViewport = () => {
        disposed = true;
        if (frameId !== 0) cancelAnimationFrame(frameId);
        if (themeFrameId !== 0) cancelAnimationFrame(themeFrameId);
        if (resizeFrameId !== 0) {
          window.cancelAnimationFrame(resizeFrameId);
          resizeFrameId = 0;
        }
        if (requestRenderRef.current === requestRender) requestRenderRef.current = () => {};
        if (stageRef.current === activeStage) stageRef.current = null;
        renderViewsRef.current = () => [];
        themeObserver.disconnect();
        observer.disconnect();
        if (resizeObserver === observer) resizeObserver = null;
        canvasElement.removeEventListener('pointerdown', onPointerDown);
        canvasElement.removeEventListener('pointermove', onPointerMove);
        canvasElement.removeEventListener('pointerup', onPointerUp);
        canvasElement.removeEventListener('pointercancel', onPointerUp);
        canvasElement.removeEventListener('wheel', onWheel);

        if (renderer.domElement.parentNode === mountNode) {
          mountNode.removeChild(renderer.domElement);
        }
        renderer.dispose();

        if (pipRenderer && pipMountNode && pipRenderer.domElement.parentNode === pipMountNode) {
          pipMountNode.removeChild(pipRenderer.domElement);
          pipRenderer.dispose();
        }

        activeStage.dispose();
      };
    };
    void initialize().catch(() => {
      cleanupViewport?.();
      cleanupViewport = undefined;
      if (!cancelled)
        setViewportError(
          '3D preview is unavailable. You can still set the camera using the numeric controls.',
        );
    });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (resizeFrameId !== 0) {
        window.cancelAnimationFrame(resizeFrameId);
        resizeFrameId = 0;
      }
      cleanupViewport?.();
    };
  }, [aspectRatio, labelsRef, setAzimuth, setDistance, setElevation]);

  const renderViews = useCallback<UseCameraViewportResult['renderViews']>(
    (...args) => renderViewsRef.current(...args),
    [],
  );

  return {
    viewportError,
    stageVersion,
    renderViews,
    mountRef,
    cameraState: { azimuth, elevation, distance },
    setAzimuth,
    setElevation,
    setDistance,
  };
};
