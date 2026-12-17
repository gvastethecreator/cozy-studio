// English texts for the Timeline Frame workflow. es.ts must have every key.
export const timelineEn = {
  'timeline.empty': 'Add the first frame of the scene',
  'timeline.direction': 'New frame',
  'timeline.direction.backward': 'Before',
  'timeline.direction.backwardHint': 'What happened before this frame.',
  'timeline.direction.forward': 'After',
  'timeline.direction.forwardHint': 'What happens after this frame.',
  'timeline.interval.later': 'How much later',
  'timeline.interval.earlier': 'How much earlier',
  'timeline.new.after': 'After',
  'timeline.new.before': 'Before',
  'timeline.motion.hint': 'How much the pose and the place change between the two frames.',
  'timeline.camera.lockedHint': 'The same place, lens and framing.',
  'timeline.camera.dynamicHint': 'It may move a little to follow the action.',
  'timeline.onion.hint': 'The frame beside this one, faint, on top.',
  'timeline.onion.off': 'There is no frame on that side to compare yet.',
  'timeline.replace.hint': 'Use another picture. It starts a new sequence.',
  'timeline.group.light': 'Light',
  'timeline.group.sequence': 'Sequence',
  'timeline.light.hint': 'Auto keeps the light as it is, and lets it change over hours and years.',
  'timeline.follows': 'Follows',
  'timeline.follows.hint':
    'The frame in use gives the pose and the place. The first frame keeps the character and the style.',
  'timeline.follows.prompt': 'The prompt',
  'timeline.follows.frame': 'This frame',
  'timeline.follows.both': 'This frame and the first',
  'timeline.place': 'Place',
  'timeline.place.hint': 'The number of the new frame in the sequence. The first frame is 0.',
} as const;

export type TimelineMessages = typeof timelineEn;
