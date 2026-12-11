// Layers workflow contract. One image becomes a stack of whole layers that the image model redraws:
// a clean background with the chosen elements removed, and each element redrawn complete on its
// own transparent layer, including the parts other things hid. One image edit per layer. Picking
// an element on the image (from the shared local depth model) and the stack preview are local.

export const LAYERS_RECIPE_ID = 'layers' as const;

/** Element layers one run can make, on top of the background. */
export const LAYERS_MAX_ELEMENTS = 3;
export const LAYERS_NAME_MAX_LENGTH = 80;

export type LayerRole = 'background' | 'element';

/** Trimmed, single-line element names; empty ones are dropped. */
export function normalizeLayerNames(names: readonly unknown[]) {
  return names
    .map((name) =>
      typeof name === 'string'
        ? name.replace(/\s+/g, ' ').trim().slice(0, LAYERS_NAME_MAX_LENGTH)
        : '',
    )
    .filter(Boolean)
    .slice(0, LAYERS_MAX_ELEMENTS);
}

/** Image-model calls one run spends: the background plus one per element. */
export function countLayerCalls(elements: number) {
  const count = Math.min(LAYERS_MAX_ELEMENTS, Math.max(0, Math.round(elements) || 0));
  return count + 1;
}

function listWords(names: readonly string[]) {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The clean background plate: the scene with every element layer removed. With `masked`, a mask
 * marks where the elements stood, so the model only repaints there.
 */
export function buildLayerBackgroundPrompt(input: { remove: readonly string[]; masked?: boolean }) {
  const remove = normalizeLayerNames(input.remove);
  const what = remove.length ? listWords(remove) : 'the main subjects';
  return [
    `Remove ${what} from this image and redraw the empty scene that was behind them.`,
    input.masked
      ? 'Repaint only the masked area; it covers where they stood.'
      : 'Repaint only where they stood.',
    'Continue the surfaces, perspective, light and grain so nothing shows that anything was there.',
    'Leave no people, animals, objects, shadows or reflections of the removed elements in their place.',
    'Keep the framing, camera and everything else exactly as it is.',
  ].join(' ');
}

/**
 * One element redrawn whole on a transparent layer, aligned with the source. `inFront` names the
 * other element layers in front of it, whose hidden parts it must complete. With `hint`, a second
 * image highlights the element.
 */
export function buildLayerElementPrompt(input: {
  element: string;
  inFront?: readonly string[];
  hint?: boolean;
}) {
  const [element = 'the main subject'] = normalizeLayerNames([input.element]);
  const inFront = normalizeLayerNames(input.inFront ?? []);
  return [
    `Redraw only ${element} from this image as its own complete layer on a fully transparent background.`,
    input.hint
      ? 'The second image highlights it; use that only to know which element is meant.'
      : null,
    'Keep its exact position, scale, pose, colors, lighting and style so it lines up with the original pixel for pixel.',
    inFront.length
      ? `Complete the parts of it that ${listWords(inFront)} hide, as they would look.`
      : 'Complete any parts of it that other things hide, as they would look.',
    'Stop at the canvas edges. Nothing else on the layer: no ground, cast shadow, background or other objects.',
  ]
    .filter(Boolean)
    .join(' ');
}
