// English texts for the New view workflow. es.ts must have every key.
export const newViewEn = {
  'newView.editor': 'New view',
  'newView.step.camera': 'Camera',
  'newView.step.shape': 'Shape',
  'newView.step.shapeHint':
    'Optional. With depth, the preview turns the shapes in the image and the camera guide can travel to the model. Without it, the image turns like a flat card.',
  'newView.step.output': 'Output',
  'newView.source.none': 'Attach one image in the composer.',
  'newView.preset.label': 'Preset',
  'newView.preset.left': 'Left',
  'newView.preset.right': 'Right',
  'newView.preset.side': 'Side',
  'newView.preset.high': 'High',
  'newView.preset.low': 'Low',
  'newView.preset.top-down': 'Top-down',
  'newView.preset.back': 'Back',
  'newView.preset.custom': 'Custom',
  'newView.pad.label': 'Camera position',
  'newView.pad.hint':
    'Drag sideways to orbit and up or down to tilt. The center is the original camera. You can also drag on the image; arrow keys move it.',
  'newView.pad.value': 'Orbit {azimuth}°, tilt {elevation}°',
  'newView.reset': 'Reset',
  'newView.framing.label': 'Framing',
  'newView.framing.wider': 'Wider',
  'newView.framing.same': 'Same',
  'newView.framing.closer': 'Closer',
  'newView.variants': 'Variants',
  'newView.variants.hint': 'Each variant is one image call.',
  'newView.guide': 'Camera guide',
  'newView.guide.hint':
    'Sends the local preview as a second image, so the model follows its angle. It adds no calls.',
  'newView.guide.needDepth': 'Estimate depth first: the guide needs the shapes.',
  'newView.guide.tooFar': 'The guide works up to 60° of orbit and 45° of tilt.',
  'newView.provider.google': 'Nano Banana 3',
  'newView.provider.googleHint': 'Recommended: it keeps the subject and scene most consistent.',
  'newView.provider.googleSet': 'Use Nano Banana 3',
  'newView.provider.chatgpt': 'ChatGPT',
  'newView.provider.experimental': 'Experimental',
  'newView.provider.chatgptHint':
    'ChatGPT often redraws the subject or ignores large camera moves. Compare with the original before you keep it.',
  'newView.provider.dryRun': 'Dry run · no provider call',
  'newView.provider.unsupported': 'Choose Google, ChatGPT or Dry run for a new view.',
  'newView.action': {
    one: 'New view · {count} call',
    other: 'New view · {count} calls',
  },
  'newView.action.hint': {
    one: 'Spends {count} image call on {provider}. The preview is local and free.',
    other: 'Spends {count} image calls on {provider}. The preview is local and free.',
  },
  'newView.view.preview': 'Preview',
  'newView.view.original': 'Original',
  'newView.view.depth': 'Depth',
  'newView.view.empty': 'Attach an image to move the camera.',
  'newView.view.flat': 'Flat preview',
  'newView.view.flatHint':
    'Without depth the image turns like a flat card. Estimate depth to turn the shapes.',
  'newView.view.tooFar': 'No preview past 60° · 45°',
  'newView.view.tooFarHint':
    'A local warp shows mostly gaps past these angles. The model can still go further.',
  'newView.queued': 'Sent. The results open in Results and stay in your Library.',
  'newView.error': 'New view: {message}',
} as const;

export type NewViewMessages = typeof newViewEn;
