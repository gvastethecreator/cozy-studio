// Groups images by how their prompts start. Pure and deterministic: input is newest first, and the
// limits below were measured on real Libraries, so do not retune them without a new measurement.
const START = 120;
const MIN_GROUP = 3;
const SPLIT_ABOVE = 20;
const SPLIT_WORDS = 3;
const SPLIT_KEEP = 0.5;
const NAME_WORDS = 5;
const NAME_LENGTH = 60;

/** The three texts Studio writes itself when a job has no prompt of its own. */
const BUILT_IN_PROMPTS = new Set([
  'create a balanced composition using the selected styles.',
  'generate a high-quality image.',
  'generate from the provided reference image.',
]);
const SMALL_WORDS = new Set(
  'the a an and for with from that this in on of to by at el la los las un una unos unas de del en con para por que y o donde'.split(
    ' ',
  ),
);

export interface PromptStartGroup {
  name: string;
  /** Positions in the input array, ascending. */
  indices: number[];
}

const clean = (value: string) => value.normalize('NFC').replace(/\s+/g, ' ').trim();

function sharedLength(a: string, b: string, max = Infinity) {
  const end = Math.min(a.length, b.length, max);
  let at = 0;
  while (at < end && a[at] === b[at]) at++;
  return at;
}

function partition(indices: readonly number[], key: (index: number) => string) {
  const parts = new Map<string, number[]>();
  for (const index of indices) {
    const part = parts.get(key(index));
    if (part) part.push(index);
    else parts.set(key(index), [index]);
  }
  return [...parts.values()];
}

/** Splits a big group where its prompts first differ, by the next few words. */
function split(text: readonly string[], indices: number[]): number[][] {
  if (indices.length <= SPLIT_ABOVE) return [indices];
  const first = text[indices[0]];
  let at = first.length;
  for (const index of indices) at = sharedLength(first, text[index], at);
  // One identical prompt: text cannot split it.
  if (indices.every((index) => text[index].length === at)) return [indices];
  while (at > 0 && first[at - 1] !== ' ') at--;
  const parts = partition(indices, (index) =>
    text[index].slice(at).split(' ', SPLIT_WORDS).join(' '),
  );
  const kept = parts.filter((part) => part.length >= MIN_GROUP);
  if (parts.length < 2 || kept.flat().length < SPLIT_KEEP * indices.length) return [indices];
  return kept.flatMap((part) => split(text, part));
}

/**
 * Groups of 3 or more prompts that start alike, biggest first, each image at most once. A group
 * is named by the first words after the opening that at least 3 neighbouring groups share, and
 * groups that get the same name are merged.
 */
export function groupPromptStarts(prompts: readonly (string | null)[]): PromptStartGroup[] {
  const raw = prompts.map((prompt) => clean(prompt ?? ''));
  const text = raw.map((prompt) => prompt.toLowerCase());
  const usable = text.flatMap((prompt, index) =>
    prompt && !BUILT_IN_PROMPTS.has(prompt) ? [index] : [],
  );
  const groups = partition(usable, (index) => text[index].slice(0, START))
    .filter((part) => part.length >= MIN_GROUP)
    .flatMap((part) => split(text, part));

  const order = groups
    .map((indices, group) => ({ group, start: text[indices[0]] }))
    .sort((a, b) => (a.start < b.start ? -1 : 1));
  const names: string[] = [];
  order.forEach(({ group, start }, position) => {
    const near = [-3, -2, -1, 1, 2, 3]
      .map((step) =>
        order[position + step] ? sharedLength(start, order[position + step].start) : 0,
      )
      .sort((a, b) => b - a);
    let at = near[2] < 12 ? 0 : near[2];
    const source = raw[groups[group][0]];
    while (at > 0 && source[at - 1] !== ' ') at--;
    const phrase =
      source
        .slice(at)
        .split(/[:.;,()]/)
        .map((part) => part.trim())
        .find((part) => part.length >= 3) ?? source;
    const words = phrase.split(' ').slice(0, NAME_WORDS);
    while (words.length > 1 && SMALL_WORDS.has(words[0].toLowerCase())) words.shift();
    while (words.length > 1 && SMALL_WORDS.has(words[words.length - 1].toLowerCase())) words.pop();
    const name = words.join(' ').slice(0, NAME_LENGTH);
    names[group] = name[0].toUpperCase() + name.slice(1);
  });

  return partition(
    groups.map((_, group) => group),
    (group) => names[group].toLowerCase(),
  )
    .map((same) => ({
      name: names[same[0]],
      indices: same.flatMap((group) => groups[group]).sort((a, b) => a - b),
    }))
    .sort((a, b) => b.indices.length - a.indices.length || a.indices[0] - b.indices[0]);
}

/** The first word of a file name that is not a number or a hash, in lower case; empty if none. */
export function fileNameWord(name: string | null) {
  return (
    (name ?? '')
      .toLowerCase()
      .replace(/\.(png|jpe?g|webp)$/, '')
      .split(/[-_ ]+/)
      .find((part) => part && !/^\d+$|^[0-9a-f]{8,}$/.test(part)) ?? ''
  );
}

/**
 * Groups of 3 or more imported references that start with the same word of the file name, ignoring
 * numbers and hashes. A reference's prompt is its file name. Biggest first, each image at most once.
 */
export function groupFileNames(names: readonly (string | null)[]): PromptStartGroup[] {
  const words = names.map(fileNameWord);
  const usable = words.flatMap((value, index) => (value ? [index] : []));
  return partition(usable, (index) => words[index])
    .filter((part) => part.length >= MIN_GROUP)
    .map((indices) => ({
      name: words[indices[0]][0].toUpperCase() + words[indices[0]].slice(1),
      indices,
    }))
    .sort((a, b) => b.indices.length - a.indices.length || a.indices[0] - b.indices[0]);
}
