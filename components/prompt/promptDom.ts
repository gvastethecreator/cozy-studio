// The prompt editor's DOM model (ADR 0021). The prompt string is the truth: the DOM shows it as text
// nodes and chip spans, and serializes back to the same string. Offsets count a chip as its token's
// length, so a string offset is stable across renders.
import { parsePrompt } from '../../packages/shared/src/wildcards/syntax';
import type { WildcardToken } from '../../packages/shared/src/wildcards/types';

export type ChipState = 'known' | 'unknown' | 'pending';

/** The editor and the menu use the same id for the active descendant. */
export function wildcardOptionId(menuId: string, index: number) {
  return `${menuId}-option-${index}`;
}

export interface ChipView {
  label: string;
  ariaLabel: string;
  tooltip: string;
  state: ChipState;
}

export type DescribeChip = (token: WildcardToken) => ChipView;

const TRAILING_BREAK = 'data-trailing-break';

function isChip(node: Node): node is HTMLElement {
  return node instanceof HTMLElement && node.hasAttribute('data-token');
}

function isTrailingBreak(node: Node) {
  return node instanceof HTMLElement && node.hasAttribute(TRAILING_BREAK);
}

export function createChip(token: WildcardToken, view: ChipView): HTMLSpanElement {
  const chip = document.createElement('span');
  chip.contentEditable = 'false';
  chip.tabIndex = 0;
  chip.className = 'prompt-chip';
  chip.dataset.slot = 'badge';
  chip.dataset.token = token.raw;
  chip.dataset.state = view.state;
  if (token.value !== null) chip.dataset.pinned = 'true';
  if (token.variable) chip.dataset.variable = 'true';
  chip.setAttribute('role', 'button');
  chip.setAttribute('aria-label', view.ariaLabel);
  chip.dataset.tooltip = view.tooltip;
  chip.textContent = view.label;
  return chip;
}

/** Replaces the editor's children with the prompt's text and chips. */
export function renderPrompt(root: HTMLElement, value: string, describe: DescribeChip) {
  const fragment = document.createDocumentFragment();
  for (const segment of parsePrompt(value)) {
    // An inline {a|b} choice is text the user edits; only tokens are chips.
    if (segment.type === 'token')
      fragment.append(createChip(segment.token, describe(segment.token)));
    else fragment.append(document.createTextNode(segment.raw));
  }
  // A final line break needs a placeholder node to show its empty line.
  if (value.endsWith('\n')) {
    const br = document.createElement('br');
    br.setAttribute(TRAILING_BREAK, '');
    fragment.append(br);
  }
  root.replaceChildren(fragment);
}

/** Updates chip looks in place (list index loaded or changed) without touching the text. */
export function refreshChips(root: HTMLElement, describe: DescribeChip) {
  for (const chip of root.querySelectorAll<HTMLElement>('[data-token]')) {
    const token = parsePrompt(chip.dataset.token ?? '').find((segment) => segment.type === 'token');
    if (token?.type !== 'token') continue;
    const view = describe(token.token);
    chip.dataset.state = view.state;
    chip.dataset.tooltip = view.tooltip;
    chip.setAttribute('aria-label', view.ariaLabel);
    if (chip.textContent !== view.label) chip.textContent = view.label;
  }
}

function nodeLength(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent?.length ?? 0;
  if (isChip(node)) return node.dataset.token?.length ?? 0;
  if (isTrailingBreak(node)) return 0;
  if (node.nodeName === 'BR') return 1;
  let length = 0;
  for (const child of node.childNodes) length += nodeLength(child);
  // A block the browser inserted (Enter in some engines) starts a new line.
  if (isBlock(node)) length += 1;
  return length;
}

function isBlock(node: Node) {
  return node.nodeName === 'DIV' || node.nodeName === 'P';
}

function serializeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/ /g, ' ');
  if (isChip(node)) return node.dataset.token ?? '';
  if (isTrailingBreak(node)) return '';
  if (node.nodeName === 'BR') return '\n';
  let text = '';
  for (const child of node.childNodes) text += serializeNode(child);
  return isBlock(node) ? `\n${text}` : text;
}

/** The prompt string the editor shows. */
export function serializePrompt(root: Node): string {
  let text = '';
  for (const child of root.childNodes) text += serializeNode(child);
  return text;
}

/** The string offset of a DOM position inside `root`. */
export function offsetFromDom(root: Node, node: Node, offset: number): number {
  if (node === root || !root.contains(node)) {
    let total = 0;
    const children = [...root.childNodes];
    const end = node === root ? Math.min(offset, children.length) : children.length;
    for (let index = 0; index < end; index += 1) total += nodeLength(children[index]!);
    return total;
  }
  let total = 0;
  const walk = (current: Node): boolean => {
    if (current === node) {
      if (current.nodeType === Node.TEXT_NODE) total += offset;
      else {
        if (isBlock(current)) total += 1;
        const children = [...current.childNodes];
        for (let index = 0; index < Math.min(offset, children.length); index += 1)
          total += nodeLength(children[index]!);
      }
      return true;
    }
    if (current.nodeType === Node.TEXT_NODE || isChip(current) || current.nodeName === 'BR') {
      total += nodeLength(current);
      return false;
    }
    if (isBlock(current)) total += 1;
    for (const child of current.childNodes) if (walk(child)) return true;
    return false;
  };
  for (const child of root.childNodes) if (walk(child)) break;
  return total;
}

/** A DOM position for a string offset; an offset inside a chip lands after it. */
export function domFromOffset(root: HTMLElement, offset: number): { node: Node; offset: number } {
  let remaining = Math.max(0, offset);
  const children = [...root.childNodes];
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index]!;
    const length = nodeLength(child);
    if (child.nodeType === Node.TEXT_NODE && remaining <= length)
      return { node: child, offset: remaining };
    if (remaining < length || (remaining === 0 && !isTrailingBreak(child)))
      return { node: root, offset: remaining === 0 ? index : index + 1 };
    remaining -= length;
  }
  const last = children.at(-1);
  const end = last && isTrailingBreak(last) ? children.length - 1 : children.length;
  return { node: root, offset: end };
}

/** The selection's start and end as string offsets, or null when it is outside the editor. */
export function readSelection(root: HTMLElement): { start: number; end: number } | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) && range.startContainer !== root) return null;
  const start = offsetFromDom(root, range.startContainer, range.startOffset);
  const end = offsetFromDom(root, range.endContainer, range.endOffset);
  return { start: Math.min(start, end), end: Math.max(start, end) };
}

export function placeCaret(root: HTMLElement, offset: number) {
  const selection = root.ownerDocument.getSelection();
  if (!selection) return;
  const position = domFromOffset(root, offset);
  const range = root.ownerDocument.createRange();
  range.setStart(position.node, position.offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** The caret's on-screen box, for anchoring the `@` menu. */
export function caretRect(root: HTMLElement): DOMRect | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0).cloneRange();
  range.collapse(true);
  const rects = range.getClientRects();
  const rect = rects[rects.length - 1] ?? range.getBoundingClientRect?.();
  if (rect && (rect.width || rect.height)) return rect;
  return root.getBoundingClientRect?.() ?? null;
}

/** The text a range covers, with chips as their tokens (copy and cut). */
export function serializeRange(range: Range): string {
  const holder = document.createElement('div');
  holder.append(range.cloneContents());
  return serializePrompt(holder);
}
