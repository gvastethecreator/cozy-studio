// The 3D model viewer's scene (ADR 0023). Three.js and its loaders load on demand with this
// module, so the Library and the image viewer never pay for them until a model opens.
import { MOTION_CHANGE_EVENT, prefersReducedMotion } from '../../lib/motionPreference';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface ModelScene {
  /** Frame the whole model again from the starting angle. */
  resetView: () => void;
  dispose: () => void;
}

/** Use the same WebGL 2 context for detection and rendering. */
export function modelContext() {
  try {
    const canvas = document.createElement('canvas');
    return canvas.getContext('webgl2', { antialias: true, alpha: true });
  } catch {
    return null;
  }
}

/**
 * Draws a checked, self-contained GLB in `container`. Rejects when the bytes do not parse or
 * WebGL cannot start. Frames are drawn only while the view moves.
 */
export async function mountModelScene(
  container: HTMLElement,
  bytes: ArrayBuffer,
  context: WebGL2RenderingContext,
  signal: AbortSignal,
): Promise<ModelScene | null> {
  const gltf = await new GLTFLoader().parseAsync(bytes, '');
  if (signal.aborted) return null;
  const box = new THREE.Box3().setFromObject(gltf.scene);
  if (box.isEmpty()) throw new Error('The model has no visible geometry.');
  const renderer = new THREE.WebGLRenderer({ canvas: context.canvas, context, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = 'model-viewer-canvas';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const environment = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const lighting = environment.fromScene(room, 0.04);
  room.dispose();
  scene.environment = lighting.texture;
  scene.add(gltf.scene);

  // Frame the model: its centre at the origin, the camera far enough to see all of it.
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  gltf.scene.position.sub(center);
  const radius = Math.max(size.length() / 2, 1e-3);
  const camera = new THREE.PerspectiveCamera(35, 1, radius / 100, radius * 100);
  const home = new THREE.Vector3(1, 0.6, 1.4)
    .normalize()
    .multiplyScalar(radius / Math.sin(THREE.MathUtils.degToRad(35 / 2)));

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.autoRotateSpeed = 0.55;
  controls.dampingFactor = 0.12;
  controls.minDistance = radius * 0.2;
  controls.maxDistance = radius * 20;

  let frame = 0;
  let interactive = false;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const draw = () => renderer.render(scene, camera);
  let lastTime = 0;
  const tick = (time: number) => {
    const moved = controls.update(Math.min((time - lastTime) / 1000, 0.05));
    lastTime = time;
    frame = 0;
    draw();
    if (moved || controls.autoRotate) frame = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const syncMotion = () => {
    controls.enableDamping = !prefersReducedMotion();
    controls.autoRotate = controls.enableDamping && !interactive;
    wake();
  };
  const stopTurning = () => {
    interactive = true;
    controls.autoRotate = false;
  };
  motion.addEventListener('change', syncMotion);
  window.addEventListener(MOTION_CHANGE_EVENT, syncMotion);
  controls.addEventListener('start', stopTurning);
  controls.addEventListener('change', wake);

  const resetView = () => {
    stopTurning();
    controls.enableDamping = false;
    controls.update();
    camera.position.copy(home);
    controls.target.set(0, 0, 0);
    controls.update();
    syncMotion();
    draw();
  };
  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.zoom = Math.min(1, camera.aspect) * 0.91;
    camera.updateProjectionMatrix();
    draw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  camera.position.copy(home);
  camera.lookAt(controls.target);
  resize();
  syncMotion();

  return {
    resetView,
    dispose: () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener('change', syncMotion);
      window.removeEventListener(MOTION_CHANGE_EVENT, syncMotion);
      observer.disconnect();
      controls.dispose();
      gltf.scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        for (const material of [object.material].flat() as THREE.Material[]) {
          for (const value of Object.values(material))
            if (value instanceof THREE.Texture) value.dispose();
          material.dispose();
        }
      });
      lighting.dispose();
      environment.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
