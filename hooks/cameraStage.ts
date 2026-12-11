// Camera View stage: a lit studio floor, a neutral mannequin that faces the front, a camera rig
// and the orbit, height and zoom guides. Colors come from the workbench tokens so the stage
// follows the light and dark themes. The hook owns renderers, input and the frame loop.
type Three = typeof import('three');
type Object3D = import('three').Object3D;
type Mesh = import('three').Mesh;
type Material = import('three').Material;
type Texture = import('three').Texture;

export interface CameraStageState {
  azimuth: number;
  elevation: number;
  distance: number;
}

export interface CameraStageLabels {
  front: string;
  back: string;
}

export interface CameraStagePalette {
  dark: boolean;
  panel: string;
  ink: string;
  muted: string;
  accent: string;
  orbit: string;
  height: string;
  zoom: string;
}

/** Field of view of the camera-view preview; the framing rectangle uses the same value. */
export const STAGE_VIEW_FOV = 36;
/** The camera aims at the mannequin's chest. */
export const STAGE_TARGET_Y = 2.5;
const ORBIT_RADIUS = 8;
const FLOOR_RADIUS = 14;
const ELEVATION_LIMIT = 85;

const FALLBACK_PALETTE: CameraStagePalette = {
  dark: false,
  panel: 'rgb(250, 250, 249)',
  ink: 'rgb(28, 28, 30)',
  muted: 'rgb(113, 113, 122)',
  accent: 'rgb(124, 92, 255)',
  orbit: 'rgb(8, 145, 178)',
  height: 'rgb(219, 39, 119)',
  zoom: 'rgb(202, 138, 4)',
};

/** Visual distance from the target: 200% zoom is close, 20% is far. */
export const stageViewDistance = (distance: number) => 4 + ((200 - distance) / 200) * 8;

/** Resolves any CSS color (tokens may be oklch or color-mix) to an sRGB `rgb()` string. */
const createColorResolver = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return (value: string, fallback: string) => {
    if (!ctx || !value.trim()) return fallback;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = fallback;
    ctx.fillStyle = value.trim();
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  };
};

export const readStagePalette = (element: Element): CameraStagePalette => {
  const style = getComputedStyle(element);
  const resolve = createColorResolver();
  const token = (name: string, fallback: string) => resolve(style.getPropertyValue(name), fallback);
  return {
    dark: document.documentElement.classList.contains('dark'),
    panel: token('--wb-panel', FALLBACK_PALETTE.panel),
    ink: token('--wb-ink', FALLBACK_PALETTE.ink),
    muted: token('--wb-muted', FALLBACK_PALETTE.muted),
    accent: token('--wb-accent', FALLBACK_PALETTE.accent),
    orbit: token('--wb-info', FALLBACK_PALETTE.orbit),
    height: token('--wb-danger', FALLBACK_PALETTE.height),
    zoom: token('--wb-warning', FALLBACK_PALETTE.zoom),
  };
};

const withAlpha = (rgb: string, alpha: number) =>
  rgb.replace(/^rgb\((.*)\)$/, `rgba($1, ${alpha})`);

/** Floor shading only: a soft pool of tone that fades into the viewport background. */
const paintFloor = (canvas: HTMLCanvasElement, palette: CameraStagePalette) => {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const center = size / 2;
  ctx.clearRect(0, 0, size, size);
  const pool = ctx.createRadialGradient(center, center, 0, center, center, center);
  pool.addColorStop(0, withAlpha(palette.ink, palette.dark ? 0.1 : 0.07));
  pool.addColorStop(0.55, withAlpha(palette.ink, palette.dark ? 0.05 : 0.035));
  pool.addColorStop(1, withAlpha(palette.ink, 0));
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, size, size);
};

/** Floor marks: rings, spokes, orbit ticks and the Front/Back labels. Hidden in the preview. */
const paintMarks = (
  canvas: HTMLCanvasElement,
  palette: CameraStagePalette,
  labels: CameraStageLabels,
  fontFamily: string,
) => {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const center = size / 2;
  const unit = center / FLOOR_RADIUS;
  // Canvas top is the back of the stage (-Z), canvas bottom is the front (+Z).
  const point = (radius: number, azimuthDeg: number) => {
    const angle = (azimuthDeg * Math.PI) / 180;
    return [center + Math.sin(angle) * radius * unit, center + Math.cos(angle) * radius * unit];
  };
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = 'round';

  ctx.strokeStyle = withAlpha(palette.ink, palette.dark ? 0.1 : 0.08);
  ctx.lineWidth = 2;
  for (const radius of [4, 12]) {
    ctx.beginPath();
    ctx.arc(center, center, radius * unit, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let azimuth = 0; azimuth < 360; azimuth += 45) {
    const [x1, y1] = point(2, azimuth);
    const [x2, y2] = point(azimuth === 0 ? 7.6 : 13, azimuth);
    ctx.strokeStyle =
      azimuth === 0
        ? withAlpha(palette.accent, 0.4)
        : withAlpha(palette.ink, palette.dark ? 0.08 : 0.06);
    ctx.lineWidth = azimuth === 0 ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  for (let azimuth = 0; azimuth < 360; azimuth += 15) {
    const major = azimuth % 45 === 0;
    const [x1, y1] = point(ORBIT_RADIUS + 0.25, azimuth);
    const [x2, y2] = point(ORBIT_RADIUS + (major ? 0.85 : 0.5), azimuth);
    ctx.strokeStyle = withAlpha(palette.ink, major ? 0.4 : 0.2);
    ctx.lineWidth = major ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.round(unit * 0.9)}px ${fontFamily}`;
  const [frontX, frontY] = point(ORBIT_RADIUS + 1.9, 0);
  ctx.fillStyle = withAlpha(palette.accent, 0.95);
  ctx.fillText(labels.front.toUpperCase(), frontX, frontY);
  const [backX, backY] = point(ORBIT_RADIUS + 1.9, 180);
  ctx.fillStyle = withAlpha(palette.muted, 0.9);
  ctx.fillText(labels.back.toUpperCase(), backX, backY);
};

const mixColor = (THREE: Three, from: string, to: string, amount: number) =>
  new THREE.Color().setStyle(from).lerp(new THREE.Color().setStyle(to), amount);

const capsuleMesh = (
  THREE: Three,
  material: Material,
  radius: number,
  length: number,
  position: [number, number, number],
) => {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 8, 24), material);
  mesh.position.set(...position);
  mesh.castShadow = true;
  return mesh;
};

/** A neutral posing mannequin, 3.5 units tall before scaling, facing +Z. The visor marks the face. */
const buildMannequin = (THREE: Three, clay: Material, base: Material, visor: Material) => {
  const group = new THREE.Group();
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.16, 64), base);
  pedestal.position.y = 0.08;
  pedestal.receiveShadow = true;
  pedestal.castShadow = true;
  group.add(pedestal);

  group.add(capsuleMesh(THREE, clay, 0.17, 1.05, [-0.21, 0.86, 0]));
  group.add(capsuleMesh(THREE, clay, 0.17, 1.05, [0.21, 0.86, 0]));

  const hips = capsuleMesh(THREE, clay, 0.27, 0.22, [0, 1.62, 0]);
  hips.rotation.z = Math.PI / 2;
  hips.scale.set(1, 1, 0.8);
  group.add(hips);

  const torso = capsuleMesh(THREE, clay, 0.4, 0.62, [0, 2.2, 0]);
  torso.scale.set(1.12, 1, 0.72);
  group.add(torso);

  for (const side of [-1, 1]) {
    const arm = capsuleMesh(THREE, clay, 0.11, 1.0, [side * 0.6, 2.06, 0]);
    arm.rotation.z = side * 0.1;
    group.add(arm);
  }

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.22, 24), clay);
  neck.position.y = 2.82;
  neck.castShadow = true;
  group.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.31, 48, 32), clay);
  head.scale.set(0.92, 1.12, 1);
  head.position.y = 3.15;
  head.castShadow = true;
  group.add(head);

  const visorMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.3, 6, 16), visor);
  visorMesh.rotation.z = Math.PI / 2;
  visorMesh.position.set(0, 3.2, 0.27);
  visorMesh.scale.set(1, 1, 0.6);
  group.add(visorMesh);

  return group;
};

/** A compact cinema camera, lens along +Z. It casts no shadow, so the shadow map stays static. */
const buildCameraRig = async (
  THREE: Three,
  body: Material,
  lens: Material,
  ring: Material,
  glass: Material,
  tally: Material,
) => {
  const { RoundedBoxGeometry } =
    await import('three/examples/jsm/geometries/RoundedBoxGeometry.js');
  const group = new THREE.Group();
  const shell = new THREE.Mesh(new RoundedBoxGeometry(1.2, 0.86, 1.1, 4, 0.12), body);
  group.add(shell);

  const grip = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.8, 0.62, 4, 0.1), body);
  grip.position.set(0.68, -0.04, 0.12);
  group.add(grip);

  const hump = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.26, 0.56, 3, 0.08), body);
  hump.position.set(0, 0.5, -0.08);
  group.add(hump);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.37, 0.72, 48), lens);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = 0.9;
  group.add(barrel);

  const focusRing = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.035, 12, 48), ring);
  focusRing.position.z = 1.0;
  group.add(focusRing);

  const front = new THREE.Mesh(new THREE.CircleGeometry(0.28, 48), glass);
  front.position.z = 1.265;
  group.add(front);

  const light = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), tally);
  light.position.set(-0.42, 0.28, 0.56);
  group.add(light);

  return group;
};

/** Points of a vertical arc in the local YZ plane, from `fromDeg` to `toDeg` of elevation. */
const elevationArc = (THREE: Three, fromDeg: number, toDeg: number) => {
  const steps = Math.max(2, Math.ceil(Math.abs(toDeg - fromDeg) / 3));
  const points: import('three').Vector3[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const angle = THREE.MathUtils.degToRad(fromDeg + ((toDeg - fromDeg) * index) / steps);
    points.push(
      new THREE.Vector3(0, Math.sin(angle) * ORBIT_RADIUS, Math.cos(angle) * ORBIT_RADIUS),
    );
  }
  return new THREE.CatmullRomCurve3(points);
};

export interface CameraStage {
  scene: import('three').Scene;
  /** Everything the camera-view preview must not show. */
  guides: Object3D[];
  update: (state: CameraStageState, viewCamera: import('three').PerspectiveCamera | null) => void;
  setPalette: (palette: CameraStagePalette) => void;
  setLabels: (labels: CameraStageLabels) => void;
  dispose: () => void;
}

export const createCameraStage = async (
  THREE: Three,
  options: {
    aspect: number;
    palette: CameraStagePalette;
    labels: CameraStageLabels;
    fontFamily: string;
  },
): Promise<CameraStage> => {
  let palette = options.palette;
  let labels = options.labels;
  const textures: Texture[] = [];
  const scene = new THREE.Scene();
  const target = new THREE.Vector3(0, STAGE_TARGET_Y, 0);

  // Lights: soft sky fill, a shadow-casting key and a cool rim from behind.
  const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.4);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(6, 14, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -9;
  key.shadow.camera.right = 9;
  key.shadow.camera.top = 9;
  key.shadow.camera.bottom = -9;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 40;
  key.shadow.radius = 6;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.55);
  fill.position.set(-10, 6, 4);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xdbeafe, 1.1);
  rim.position.set(-4, 8, -12);
  scene.add(rim);

  // Floor: tone pool + contact shadows (both shown in the preview) and marks (guides only).
  const makeCanvasTexture = (paint: (canvas: HTMLCanvasElement) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    paint(canvas);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    textures.push(texture);
    return { canvas, texture };
  };
  const floorGeometry = new THREE.PlaneGeometry(FLOOR_RADIUS * 2, FLOOR_RADIUS * 2);
  floorGeometry.rotateX(-Math.PI / 2);
  const floorPaint = makeCanvasTexture((canvas) => paintFloor(canvas, palette));
  const floor = new THREE.Mesh(
    floorGeometry,
    new THREE.MeshBasicMaterial({
      map: floorPaint.texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  floor.renderOrder = -2;
  scene.add(floor);

  const shadowMaterial = new THREE.ShadowMaterial({ opacity: 0.2, depthWrite: false });
  const shadowCatcher = new THREE.Mesh(floorGeometry.clone(), shadowMaterial);
  shadowCatcher.position.y = 0.001;
  shadowCatcher.receiveShadow = true;
  shadowCatcher.renderOrder = -1;
  scene.add(shadowCatcher);

  const fontFamily = options.fontFamily || 'system-ui, sans-serif';
  const marksPaint = makeCanvasTexture((canvas) => paintMarks(canvas, palette, labels, fontFamily));
  const marks = new THREE.Mesh(
    floorGeometry.clone(),
    new THREE.MeshBasicMaterial({
      map: marksPaint.texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  marks.position.y = 0.002;
  marks.renderOrder = -1;
  scene.add(marks);

  // Subject.
  const clay = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0 });
  const pedestalMaterial = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1 });
  const visor = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.1 });
  const mannequin = buildMannequin(THREE, clay, pedestalMaterial, visor);
  mannequin.scale.setScalar(1.25);
  scene.add(mannequin);

  // Camera rig.
  const bodyMaterial = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.35 });
  const lensMaterial = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.6 });
  const ringMaterial = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.2 });
  const glassMaterial = new THREE.MeshStandardMaterial({
    color: 0x0b1222,
    roughness: 0.05,
    metalness: 0.9,
    emissive: 0x1e3a8a,
    emissiveIntensity: 0.35,
  });
  const tallyMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
  const rig = await buildCameraRig(
    THREE,
    bodyMaterial,
    lensMaterial,
    ringMaterial,
    glassMaterial,
    tallyMaterial,
  );
  rig.scale.setScalar(0.85);
  scene.add(rig);

  const guideMaterial = (opacity: number) =>
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      toneMapped: false,
      depthWrite: false,
    });
  const lineMaterial = (opacity: number) =>
    new THREE.LineDashedMaterial({
      transparent: true,
      opacity,
      dashSize: 0.28,
      gapSize: 0.2,
      toneMapped: false,
    });

  // Orbit: base ring, the swept arc from the front, and the handle under the camera.
  const orbitBaseMaterial = guideMaterial(0.35);
  const orbitRing = new THREE.Mesh(
    new THREE.RingGeometry(ORBIT_RADIUS - 0.035, ORBIT_RADIUS + 0.035, 192),
    orbitBaseMaterial,
  );
  orbitRing.rotation.x = -Math.PI / 2;
  orbitRing.position.y = 0.01;
  scene.add(orbitRing);

  const orbitSweepMaterial = guideMaterial(0.95);
  // Built once: 1° per segment from the front toward positive azimuth; the draw range shows the
  // swept part and a mirrored X covers negative azimuth.
  const orbitSweep = new THREE.Mesh(
    new THREE.RingGeometry(
      ORBIT_RADIUS - 0.07,
      ORBIT_RADIUS + 0.07,
      360,
      1,
      -Math.PI / 2,
      Math.PI * 2,
    ),
    orbitSweepMaterial,
  );
  orbitSweep.rotation.x = -Math.PI / 2;
  orbitSweep.position.y = 0.012;
  scene.add(orbitSweep);

  const orbitHandleMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
  const orbitHandle = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 16), orbitHandleMaterial);
  scene.add(orbitHandle);
  const orbitHaloMaterial = guideMaterial(0.22);
  const orbitHalo = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.5, 48), orbitHaloMaterial);
  orbitHalo.rotation.x = -Math.PI / 2;
  scene.add(orbitHalo);

  // Height: the vertical arc in the camera's plane, its swept part, handle and drop line.
  const elevationGroup = new THREE.Group();
  elevationGroup.position.y = STAGE_TARGET_Y;
  scene.add(elevationGroup);
  const elevationBaseMaterial = guideMaterial(0.2);
  elevationGroup.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(elevationArc(THREE, -ELEVATION_LIMIT, ELEVATION_LIMIT), 96, 0.022, 8),
      elevationBaseMaterial,
    ),
  );
  const elevationSweepMaterial = guideMaterial(0.95);
  // Built once from 0° to the limit, 1° per segment; negative elevation mirrors Y.
  const elevationSweep = new THREE.Mesh(
    new THREE.TubeGeometry(elevationArc(THREE, 0, ELEVATION_LIMIT), ELEVATION_LIMIT, 0.05, 8),
    elevationSweepMaterial,
  );
  elevationGroup.add(elevationSweep);
  const elevationHandleMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
  const elevationHandle = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 32, 16),
    elevationHandleMaterial,
  );
  elevationGroup.add(elevationHandle);

  const dropMaterial = lineMaterial(0.75);
  const drop = new THREE.Line(new THREE.BufferGeometry(), dropMaterial);
  scene.add(drop);
  const footMaterial = guideMaterial(0.55);
  const foot = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.2, 32), footMaterial);
  foot.rotation.x = -Math.PI / 2;
  scene.add(foot);

  // Zoom: dashed line of sight and the frame the preview shows, at the subject.
  const sightMaterial = lineMaterial(0.8);
  const sight = new THREE.Line(new THREE.BufferGeometry(), sightMaterial);
  scene.add(sight);

  const frustumGroup = new THREE.Group();
  scene.add(frustumGroup);
  const frustumLinesMaterial = new THREE.LineBasicMaterial({
    transparent: true,
    opacity: 0.85,
    toneMapped: false,
  });
  // A short view cone in front of the lens, shaped by the lens and the output aspect ratio.
  const coneStart = 1.1;
  const coneLength = 1.9;
  const coneHalfH = coneLength * Math.tan(THREE.MathUtils.degToRad(STAGE_VIEW_FOV / 2));
  const coneHalfW = coneHalfH * options.aspect;
  const coneEnd = coneStart + coneLength;
  const corners = [
    [-coneHalfW, -coneHalfH],
    [coneHalfW, -coneHalfH],
    [coneHalfW, coneHalfH],
    [-coneHalfW, coneHalfH],
  ];
  const conePoints = corners.flatMap(([x, y], index) => {
    const [nx, ny] = corners[(index + 1) % 4];
    return [
      new THREE.Vector3(0, 0, coneStart),
      new THREE.Vector3(x, y, coneEnd),
      new THREE.Vector3(x, y, coneEnd),
      new THREE.Vector3(nx, ny, coneEnd),
    ];
  });
  frustumGroup.add(
    new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(conePoints),
      frustumLinesMaterial,
    ),
  );
  const frameFillMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const frameFill = new THREE.Mesh(
    new THREE.PlaneGeometry(coneHalfW * 2, coneHalfH * 2),
    frameFillMaterial,
  );
  frameFill.position.z = coneEnd;
  frustumGroup.add(frameFill);

  const guides: Object3D[] = [
    marks,
    rig,
    orbitRing,
    orbitSweep,
    orbitHandle,
    orbitHalo,
    elevationGroup,
    drop,
    foot,
    sight,
    frustumGroup,
  ];

  const setPalette = (next: CameraStagePalette) => {
    palette = next;
    const panel = next.panel;
    clay.color.copy(mixColor(THREE, panel, next.ink, next.dark ? 0.52 : 0.17));
    pedestalMaterial.color.copy(mixColor(THREE, panel, next.ink, next.dark ? 0.3 : 0.32));
    visor.color.setStyle(next.accent);
    visor.emissive.setStyle(next.accent);
    visor.emissiveIntensity = next.dark ? 0.35 : 0.15;
    bodyMaterial.color.copy(mixColor(THREE, panel, next.ink, next.dark ? 0.24 : 0.86));
    lensMaterial.color.copy(mixColor(THREE, panel, next.ink, next.dark ? 0.12 : 0.95));
    ringMaterial.color.setStyle(next.accent);
    tallyMaterial.color.setStyle(next.height);
    hemi.color.set(0xffffff);
    hemi.groundColor.copy(mixColor(THREE, panel, next.ink, 0.3));
    hemi.intensity = next.dark ? 1.1 : 1.5;
    key.intensity = next.dark ? 1.9 : 2.3;
    shadowMaterial.opacity = next.dark ? 0.42 : 0.2;
    for (const material of [
      orbitBaseMaterial,
      orbitSweepMaterial,
      orbitHandleMaterial,
      orbitHaloMaterial,
    ]) {
      material.color.setStyle(next.orbit);
    }
    for (const material of [
      elevationBaseMaterial,
      elevationSweepMaterial,
      elevationHandleMaterial,
      dropMaterial,
      footMaterial,
    ]) {
      material.color.setStyle(next.height);
    }
    sightMaterial.color.setStyle(next.zoom);
    frustumLinesMaterial.color.setStyle(next.zoom);
    frameFillMaterial.color.setStyle(next.zoom);
    paintFloor(floorPaint.canvas, next);
    floorPaint.texture.needsUpdate = true;
    paintMarks(marksPaint.canvas, next, labels, fontFamily);
    marksPaint.texture.needsUpdate = true;
  };

  const setLabels = (next: CameraStageLabels) => {
    labels = next;
    paintMarks(marksPaint.canvas, palette, labels, fontFamily);
    marksPaint.texture.needsUpdate = true;
  };

  const cameraPosition = new THREE.Vector3();

  const update: CameraStage['update'] = (state, viewCamera) => {
    const theta = THREE.MathUtils.degToRad(state.azimuth);
    const pitch = THREE.MathUtils.degToRad(state.elevation);
    const reach = stageViewDistance(state.distance);
    cameraPosition.set(
      reach * Math.cos(pitch) * Math.sin(theta),
      STAGE_TARGET_Y + reach * Math.sin(pitch),
      reach * Math.cos(pitch) * Math.cos(theta),
    );

    rig.position.copy(cameraPosition);
    rig.lookAt(target);
    frustumGroup.position.copy(cameraPosition);
    frustumGroup.lookAt(target);
    if (viewCamera) {
      viewCamera.position.copy(cameraPosition);
      viewCamera.lookAt(target);
    }

    orbitHandle.position.set(ORBIT_RADIUS * Math.sin(theta), 0.2, ORBIT_RADIUS * Math.cos(theta));
    orbitHalo.position.set(ORBIT_RADIUS * Math.sin(theta), 0.014, ORBIT_RADIUS * Math.cos(theta));
    // Six indices per ring segment (one segment per degree).
    orbitSweep.scale.x = state.azimuth < 0 ? -1 : 1;
    orbitSweep.geometry.setDrawRange(0, 6 * Math.round(Math.abs(state.azimuth)));

    elevationGroup.rotation.y = theta;
    elevationHandle.position.set(0, Math.sin(pitch) * ORBIT_RADIUS, Math.cos(pitch) * ORBIT_RADIUS);
    // Six indices per radial segment per tube segment (8 radial, one segment per degree).
    elevationSweep.scale.y = state.elevation < 0 ? -1 : 1;
    elevationSweep.geometry.setDrawRange(0, 48 * Math.round(Math.abs(state.elevation)));

    drop.geometry.setFromPoints([
      cameraPosition.clone(),
      new THREE.Vector3(cameraPosition.x, 0.01, cameraPosition.z),
    ]);
    drop.computeLineDistances();
    foot.position.set(cameraPosition.x, 0.015, cameraPosition.z);

    sight.geometry.setFromPoints([cameraPosition.clone(), target.clone()]);
    sight.computeLineDistances();
  };

  setPalette(palette);

  const dispose = () => {
    scene.traverse((object) => {
      const mesh = object as Mesh;
      mesh.geometry?.dispose?.();
      const material = mesh.material as Material | Material[] | undefined;
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
      else material?.dispose?.();
    });
    textures.forEach((texture) => texture.dispose());
  };

  return { scene, guides, update, setPalette, setLabels, dispose };
};
