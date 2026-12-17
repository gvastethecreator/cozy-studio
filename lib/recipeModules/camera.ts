import { createModuleDirectives, directive, getNumber, getString } from './directiveHelpers';
import {
  getCameraDirectorInstructions,
  getCameraGeometryConstraints,
  type CameraDirectorInstructions,
} from '../../packages/shared/src/cameraAngles';
import { createRecipeModule } from './params';
import type { RecipeDefinition, RecipeParams } from './types';

export interface CameraRecipeInput {
  azimuth: number;
  elevation: number;
  distance: number;
}

export interface CameraRecipeParams extends CameraDirectorInstructions {
  [key: string]: unknown;
  azimuth: number;
  elevation: number;
  distance: number;
  geometryConstraints: string;
}

const module = createRecipeModule({
  id: 'camera',
  title: 'Camera View',
  // Composes a subject from the prompt. Re-angling an existing image is New view's job.
  description: 'Compose a subject from a described camera angle: orbit, pitch, zoom and framing.',
  defaultTask: 'image_generate',
  variation: 'none',
  composer: { dock: true },
  supportedTasks: ['image_generate'],
  requires: { features: ['multi_reference'] },
  parameters: [
    {
      id: 'azimuth',
      label: 'Azimuth',
      kind: 'number',
      control: 'slider',
      group: 'orbit',
      defaultValue: 0,
      min: -180,
      max: 180,
      step: 1,
    },
    {
      id: 'elevation',
      label: 'Elevation',
      kind: 'number',
      control: 'slider',
      group: 'orbit',
      defaultValue: 0,
      min: -85,
      max: 85,
      step: 1,
    },
    {
      id: 'distance',
      label: 'Distance',
      kind: 'number',
      control: 'slider',
      group: 'orbit',
      defaultValue: 100,
      min: 20,
      max: 200,
      step: 1,
    },
    {
      id: 'hPos',
      label: 'Horizontal Position',
      kind: 'string',
      control: 'text',
      group: 'derived',
    },
    { id: 'vPos', label: 'Vertical Position', kind: 'string', control: 'text', group: 'derived' },
    { id: 'framing', label: 'Framing', kind: 'string', control: 'text', group: 'derived' },
    {
      id: 'geometryConstraints',
      label: 'Geometry Constraints',
      kind: 'string',
      control: 'text',
      group: 'derived',
    },
  ],
});

export function createCameraRecipeParams(input: CameraRecipeInput): CameraRecipeParams {
  const azimuth = Math.round(input.azimuth);
  const elevation = Math.round(input.elevation);
  const distance = Math.round(input.distance);
  const director = getCameraDirectorInstructions(azimuth, elevation, distance);

  return {
    azimuth,
    elevation,
    distance,
    ...director,
    geometryConstraints: getCameraGeometryConstraints(azimuth, elevation),
  };
}

function buildCameraDirectives(params: RecipeParams) {
  const azimuth = Math.round(getNumber(params, 'azimuth', 0));
  const elevation = Math.round(getNumber(params, 'elevation', 0));
  const distance = Math.round(getNumber(params, 'distance', 100));
  const director = getCameraDirectorInstructions(azimuth, elevation, distance);
  const hPos = getString(params, 'hPos') || director.hPos;
  const vPos = getString(params, 'vPos') || director.vPos;
  const framing = getString(params, 'framing') || director.framing;
  const geometryConstraints =
    getString(params, 'geometryConstraints') || getCameraGeometryConstraints(azimuth, elevation);

  return createModuleDirectives(module, [
    {
      title: 'Objective',
      directives: [
        directive(
          'Goal',
          'Render the subject from the prompt as seen from the camera position below.',
        ),
        directive('Rules', 'One image from one camera. No split views, grids, labels, or text.'),
      ],
    },
    {
      title: 'Camera Transform',
      directives: [
        directive('Orbit', `${azimuth} degrees (${hPos})`),
        directive('Pitch', `${elevation} degrees (${vPos})`),
        directive('Zoom', `${distance}% (${framing}). 100% is a medium shot; higher is closer.`),
      ],
    },
    {
      title: 'Visual Guidance',
      directives: [directive('Geometry Constraints', geometryConstraints)],
    },
  ]);
}

export const cameraRecipe: RecipeDefinition = {
  module,
  // Camera View takes no images; requests drop them before they reach a provider.
  maxReferences: 0,
  referenceInstruction: () => 'Not used: compose the subject from the prompt.',
  directives: (params) => buildCameraDirectives(params),
};
