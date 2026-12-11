// English texts for the Layers workflow. es.ts must have every key.
export const layersEn = {
  'layers.editor': 'Layers',
  'layers.step.elements': 'Elements',
  'layers.step.elementsHint':
    'Name each thing to lift onto its own layer. The top of the list is in front. The background is always made.',
  'layers.step.shape': 'Shape',
  'layers.step.shapeHint':
    'Optional. With depth you can point at an element on the image, and Studio orders the layers by distance.',
  'layers.step.output': 'Output',
  'layers.source.none': 'Attach one image in the composer.',
  'layers.element.placeholder': 'e.g. the woman',
  'layers.element.name': 'Element {index}',
  'layers.element.add': 'Add element',
  'layers.element.remove': 'Remove',
  'layers.element.up': 'Move forward',
  'layers.element.down': 'Move back',
  'layers.element.pick': 'Point at it on the image',
  'layers.element.picking': 'Click the element on the image',
  'layers.element.picked': 'Marked on the image',
  'layers.element.redo': 'Redraw this layer · 1 call',
  'layers.element.show': 'Show or hide this layer',
  'layers.background': 'Background',
  'layers.order.depth': 'Order by depth',
  'layers.order.depthHint': 'Puts the nearest marked element on top.',
  'layers.pick.needDepth': 'Estimate depth to point at elements.',
  'layers.provider.google': 'Nano Banana 3',
  'layers.provider.googleHint':
    'Recommended: transparent element layers and masked background repair.',
  'layers.provider.googleSet': 'Use Nano Banana 3',
  'layers.provider.chatgpt': 'ChatGPT',
  'layers.provider.experimental': 'Experimental',
  'layers.provider.chatgptHint':
    'ChatGPT can shift an element or ignore the mask. Check the stack against the original.',
  'layers.provider.dryRun': 'Dry run · no provider call, no transparency',
  'layers.provider.unsupported': 'Choose Google, ChatGPT or Dry run to make layers.',
  'layers.action': {
    one: 'Make layers · {count} call',
    other: 'Make layers · {count} calls',
  },
  'layers.action.hint': {
    one: 'Spends {count} image call on {provider}: the background and one per element. Picking, the stack and export are local and free.',
    other:
      'Spends {count} image calls on {provider}: the background and one per element. Picking, the stack and export are local and free.',
  },
  'layers.cancel': 'Stop',
  'layers.running': 'Drawing {layer} · {done} of {total}…',
  'layers.done': 'Layers ready. Each one is also in your Library.',
  'layers.export.zip': 'Download layers (ZIP)',
  'layers.export.hint': 'One PNG per layer, the stack and layers.json with the order.',
  'layers.view.stack': 'Stack',
  'layers.view.layers': 'Layers',
  'layers.view.original': 'Original',
  'layers.view.empty': 'Attach an image to split it into layers.',
  'layers.view.notMade': 'Not made yet',
  'layers.error': 'Layers: {message}',
} as const;

export type LayersMessages = typeof layersEn;
