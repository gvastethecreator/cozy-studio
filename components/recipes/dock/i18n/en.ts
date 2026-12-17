// English texts of the dock, with the texts of the small workflows that use it, so they load as one
// file. es.ts must have every key.
import { cameraEn } from '../../camera/i18n/en';
import { characterEn } from '../../character/i18n/en';
import { perceptionEn } from '../../perception/i18n/en';
import { remasterEn } from '../../remaster/i18n/en';
import { spritesheetEn } from '../../spritesheet/i18n/en';
import { timelineEn } from '../../timeline/i18n/en';

export const dockEn = {
  'dock.label': '{workflow} controls',
  'dock.view.label': 'Canvas view',
  'dock.view.results': 'Results',
  'dock.advanced.title': 'Settings',
  'dock.advanced.open': 'More settings',
  'dock.advanced.openChanged': 'More settings · changed',
  'dock.advanced.close': 'Close settings',
  'dock.advanced.reset': 'Reset all settings here',
  'dock.advanced.resetOff': 'Nothing to reset',
  'dock.auto': 'Auto',
  'dock.auto.on': 'Studio chooses this value. Change it to choose your own.',
  'dock.auto.back': 'Back to the automatic value',
  'dock.stepper.less': 'One less',
  'dock.stepper.more': 'One more',
  'dock.run.ready': 'Ready',
  'dock.run.running': 'Working',
  'dock.run.stop': 'Stop',
  'dock.run.stopHint': 'Stops what is left. Finished images stay.',
  'dock.run.stopping': 'Stopping',
  'dock.run.stopped': 'Stopped',
  'dock.run.done': 'Done',
  'dock.run.retry': 'Retry',
  'dock.run.review': 'Check it in Activity',
  'dock.run.failed': {
    one: '{count} image failed',
    other: '{count} images failed',
  },
  'dock.run.toReview': {
    one: '{count} image to check',
    other: '{count} images to check',
  },
  'dock.run.toReviewHint':
    'The provider may have made and charged it. Check it before you ask for it again.',
  'dock.run.openReview': 'Check',
  'dock.run.progress': '{done} of {total}',
  'dock.run.busy': 'Another image is being made',
  'dock.run.cost': {
    one: '{count} image with {provider}',
    other: '{count} images with {provider}',
  },
  'dock.empty.upload': 'Add a picture',
  'dock.empty.drop': 'Drop a picture here, or press to choose one',
  'dock.empty.library': 'Choose from the Library',
  'dock.picture.error': 'This picture did not open',
  ...remasterEn,
  ...cameraEn,
  ...characterEn,
  ...spritesheetEn,
  ...timelineEn,
  ...perceptionEn,
} as const;

export type DockMessages = typeof dockEn;
