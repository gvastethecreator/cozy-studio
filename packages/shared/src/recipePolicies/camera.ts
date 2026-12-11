import type { RecipePolicy } from './types';

/** Camera View composes from the prompt alone; attached images do not count as a source. */
export const cameraPolicy: RecipePolicy = {
  requirement: (_input, prompt) =>
    prompt ? null : { field: 'prompt', message: 'Describe the subject to frame.' },
};
