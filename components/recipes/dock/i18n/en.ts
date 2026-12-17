// English texts shared by every workflow that uses the dock. es.ts must have every key.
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
  'dock.empty.upload': 'Upload',
  'dock.empty.library': 'Library',
} as const;

export type DockMessages = typeof dockEn;
