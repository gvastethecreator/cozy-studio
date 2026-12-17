// English texts for the Remaster workflow. es.ts must have every key.
export const remasterEn = {
  'remaster.empty': 'Restore an old or damaged picture',
  'remaster.picture': 'The picture to remaster',
  'remaster.goal': 'What to do',
  'remaster.goal.restore': 'Restore',
  'remaster.goal.restoreHint': 'Repairs this same picture and keeps everything in it.',
  'remaster.goal.reinterpretHint': 'Makes the picture again with a new finish, light and color.',
  'remaster.style.archive': 'Archive',
  'remaster.style.realistic': 'Realistic',
  'remaster.style.cinematic': 'Cinema',
  'remaster.style.digital': 'Digital',
  'remaster.style.film': 'Film',
  'remaster.style.oil': 'Oil',
  'remaster.fidelity.hint':
    'How close the result stays to your picture. Below 50 it is made again instead of edited.',
  'remaster.fidelity.close': 'Faithful',
  'remaster.fidelity.moderate': 'Some changes',
  'remaster.fidelity.free': 'Free',
  'remaster.group.likeness': 'Likeness to the original',
  'remaster.group.look': 'Light and color',
  'remaster.group.detail': 'Detail',
  'remaster.lighting.hint': 'Keep the light of the picture, correct it or choose a new one.',
  'remaster.correction.hint': 'Keep faces and shapes as they are, or let Studio repair them.',
  'remaster.text.hint': 'What to do with letters and signs in the picture.',
  'remaster.color.hint': 'Keep the colors of the picture, correct them or make them stronger.',
  'remaster.detail.hint': 'Keep the detail of the picture, or sharpen it and add an effect.',
} as const;

export type RemasterMessages = typeof remasterEn;
