// Spanish texts for the Camera View workflow. Same keys as en.ts (typecheck fails if one is
// missing).
import type { CameraMessages } from './en';

export const cameraEs: Record<keyof CameraMessages, string> = {
  'camera.stage': 'Cámara alrededor del sujeto',
  'camera.loading': 'Abriendo la vista 3D',
  'camera.error': 'La vista 3D no se abrió',
  'camera.errorHint': 'Los controles de abajo siguen moviendo la cámara.',
  'camera.side': 'Desde dónde mira la cámara',
  'camera.side.front': 'Frente',
  'camera.side.frontRight': 'Frente derecha',
  'camera.side.right': 'Derecha',
  'camera.side.backRight': 'Detrás derecha',
  'camera.side.back': 'Detrás',
  'camera.side.backLeft': 'Detrás izquierda',
  'camera.side.left': 'Izquierda',
  'camera.side.frontLeft': 'Frente izquierda',
  'camera.height': 'Altura de la cámara',
  'camera.height.ground': 'Desde el suelo',
  'camera.height.low': 'Desde abajo',
  'camera.height.level': 'A la altura de los ojos',
  'camera.height.high': 'Desde arriba',
  'camera.height.overhead': 'En vertical hacia abajo',
  'camera.framing': 'Qué tan cerca',
  'camera.framing.wide': 'Plano general',
  'camera.framing.medium': 'Plano medio',
  'camera.framing.close': 'Primer plano',
  'camera.framing.detail': 'Primerísimo plano',
  'camera.group.position': 'Posición exacta',
  'camera.group.words': 'Lo que lee el modelo',
  'camera.orbit.hint': 'El giro alrededor del sujeto. 0 es el frente y 180 es la espalda.',
  'camera.height.hint':
    'El ángulo de la cámara. Por encima de 0 mira hacia abajo; por debajo, hacia arriba.',
  'camera.zoom.hint': 'Un valor mayor acerca la cámara. 100 % es un plano medio.',
  'camera.words.hint':
    'Studio escribe estas palabras a partir de la posición. Van con tu prompt, en inglés.',
};
