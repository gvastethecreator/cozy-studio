// Camera angles in words, shared by Camera View and New view. Azimuth and elevation are in
// degrees; distance is a zoom where 100 is a medium shot and higher is closer.

export interface CameraDirectorInstructions {
  hPos: string;
  vPos: string;
  framing: string;
}

/**
 * Positive azimuth orbits the camera to the viewer's right, so the subject's left side turns
 * toward it. Wording stays subject-neutral: it works for people, creatures, objects, and scenes.
 */
interface CameraSide {
  camera: "viewer's right" | "viewer's left";
  subject: 'left' | 'right';
}

interface CameraOrbitZone {
  id: 'front' | 'threeQuarter' | 'side' | 'rearThreeQuarter' | 'back';
  maxAbsAzimuth: number;
  position: (side: CameraSide) => string;
  geometry: (side: CameraSide) => string;
}

// One table per axis drives both the position label and the geometry hint, so they never disagree.
const CAMERA_ORBIT_ZONES: readonly CameraOrbitZone[] = [
  {
    id: 'front',
    maxAbsAzimuth: 22,
    position: () => 'FRONT VIEW (camera faces the front of the subject)',
    geometry: () => 'Front view: show the front of the subject straight on, centered in the frame.',
  },
  {
    id: 'threeQuarter',
    maxAbsAzimuth: 67,
    position: (side) =>
      `3/4 FRONT VIEW (camera to the ${side.camera} of the subject; the subject's ${side.subject} side turns toward the camera)`,
    geometry: (side) =>
      `Three-quarter front view: show the front and the subject's ${side.subject} side together; the far side turns away.`,
  },
  {
    id: 'side',
    maxAbsAzimuth: 112,
    position: (side) =>
      `SIDE VIEW (camera to the ${side.camera} of the subject; the subject's ${side.subject} side faces the camera)`,
    geometry: (side) =>
      `Side view: show the subject's ${side.subject} side as a clear silhouette; the front and back are seen edge-on.`,
  },
  {
    id: 'rearThreeQuarter',
    maxAbsAzimuth: 157,
    position: (side) =>
      `3/4 REAR VIEW (camera behind the subject, to the ${side.camera}; the subject's back and ${side.subject} side face the camera)`,
    geometry: (side) =>
      `Three-quarter rear view: show the back and the subject's ${side.subject} side; the front turns away from the camera.`,
  },
  {
    id: 'back',
    maxAbsAzimuth: Infinity,
    position: () =>
      'REAR VIEW (camera behind the subject; the back of the subject faces the camera)',
    geometry: () =>
      'Rear view: show the back of the subject; the front faces away from the camera.',
  },
];

const CAMERA_PITCH_ZONES = [
  {
    id: 'overhead',
    minElevation: 61,
    position: "OVERHEAD / BIRD'S-EYE VIEW (camera looks almost straight down)",
    geometry:
      'Overhead view: show mostly the top surfaces of the subject and the ground around it; vertical sides are strongly foreshortened.',
  },
  {
    id: 'high',
    minElevation: 21,
    position: 'HIGH ANGLE (camera above the subject, looking down)',
    geometry: 'High view: show the top surfaces of the subject; vertical lines converge downward.',
  },
  {
    id: 'level',
    minElevation: -20,
    position: 'EYE LEVEL (camera level with the subject)',
    geometry:
      'Eye-level view: keep the horizon level; show neither the top nor the underside of the subject.',
  },
  {
    id: 'low',
    minElevation: -60,
    position: 'LOW ANGLE (camera below the subject, looking up)',
    geometry:
      'Low view: show the underside surfaces of the subject; vertical lines converge upward.',
  },
  {
    id: 'ground',
    minElevation: -Infinity,
    position: "WORM'S-EYE VIEW (camera near the ground, looking steeply up)",
    geometry:
      "Worm's-eye view: the subject towers over the camera; show its underside with strong upward foreshortening.",
  },
] as const;

// The camera "distance" control is a zoom: a higher value moves the camera closer.
const CAMERA_ZOOM_ZONES = [
  {
    id: 'detail',
    minZoom: 171,
    framing: 'EXTREME CLOSE-UP (zoomed far in; one detail of the subject fills the frame)',
  },
  {
    id: 'close',
    minZoom: 131,
    framing: 'CLOSE-UP (zoomed in; the subject fills the frame)',
  },
  {
    id: 'medium',
    minZoom: 50,
    framing: 'MEDIUM SHOT (balanced framing; the subject and some surroundings are in frame)',
  },
  {
    id: 'wide',
    minZoom: -Infinity,
    framing: 'WIDE SHOT (zoomed out; the subject is small and the surroundings are visible)',
  },
] as const;

function getCameraOrbit(azimuth: number) {
  const side: CameraSide =
    azimuth > 0
      ? { camera: "viewer's right", subject: 'left' }
      : { camera: "viewer's left", subject: 'right' };
  const zone = CAMERA_ORBIT_ZONES.find((item) => Math.abs(azimuth) <= item.maxAbsAzimuth);
  if (!zone) throw new Error('Invalid camera azimuth.');
  return { position: zone.position(side), geometry: zone.geometry(side) };
}

function getCameraPitch(elevation: number) {
  const zone = CAMERA_PITCH_ZONES.find((item) => elevation >= item.minElevation);
  if (!zone) throw new Error('Invalid camera elevation.');
  return zone;
}

export function getCameraDirectorInstructions(
  azimuth: number,
  elevation: number,
  distance: number,
): CameraDirectorInstructions {
  const zoom = CAMERA_ZOOM_ZONES.find((item) => distance >= item.minZoom);
  if (!zoom) throw new Error('Invalid camera distance.');
  return {
    hPos: getCameraOrbit(azimuth).position,
    vPos: getCameraPitch(elevation).position,
    framing: zoom.framing,
  };
}

export function getCameraGeometryConstraints(azimuth: number, elevation: number) {
  return `${getCameraPitch(elevation).geometry} ${getCameraOrbit(azimuth).geometry}`;
}

/** The zone of each axis, the same ones that pick the words of the prompt. */
export function getCameraZones(azimuth: number, elevation: number, distance: number) {
  const orbit = CAMERA_ORBIT_ZONES.find((item) => Math.abs(azimuth) <= item.maxAbsAzimuth);
  const zoom = CAMERA_ZOOM_ZONES.find((item) => distance >= item.minZoom);
  if (!orbit || !zoom) throw new Error('Invalid camera position.');
  return { orbit: orbit.id, height: getCameraPitch(elevation).id, framing: zoom.id };
}
