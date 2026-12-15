// i18n guard (docs/TOOLING.md): fixed interface text must go through `t()`, and the English and
// Spanish dictionaries must hold the same keys and `{variables}`. It reads the interface code with
// the Babel parser (TypeScript 7 has no JS parser API) and looks at four kinds of text:
//   1. JSX text with letters;
//   2. string and template values of attributes people read or hear (TEXT_PROPS);
//   3. text given to toasts (`addToast`) and confirm dialogs (`requestConfirmation`);
//   4. the same text inside conditions, `||`, `??` and template strings with words.
// It also refuses CSS and DOM selectors that find a control by a fixed `aria-label`: they match
// only in English. Use a `data-*` attribute.
// It does not look at object properties, plain variables, or text a function builds. See the
// "What it does not see" part of the TOOLING.md section.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';

const ROOT = process.cwd();

/** Directories and files that give text to the interface. Tests, generated files and `.d.ts` are skipped. */
const SCAN = [
  'components',
  'hooks',
  'lib',
  'contexts',
  'services',
  'utils',
  'packages/prompt-wizard/components',
  'packages/prompt-wizard/App.tsx',
];
const SKIPPED_FILE = /(?:\.test\.|\.generated\.|\.d\.ts$|\/i18n\/)/;

/** Our own components name their text props like `familyLabel` or `emptyTitle`. */
const TEXT_PROP_SUFFIX = /(?:Label|Title|Caption|Hint|Description|Message)$/;

/** Attributes whose value a person reads or hears. Our own components use the same names. */
const TEXT_PROPS = new Set([
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'title',
  'placeholder',
  'alt',
  'label',
  'description',
  'data-tooltip',
  'tooltip',
  'hint',
  'caption',
  'subtitle',
  'heading',
  'emptyLabel',
  'confirmLabel',
  'cancelLabel',
  'ariaLabel',
]);
/** Calls whose first argument is a toast message. */
const TOAST_CALLS = new Set(['addToast', 'addToastToStore']);
/** Object keys of a confirm request that are text. `details` is an array of text. */
const CONFIRM_KEYS = new Set(['title', 'description', 'confirmLabel', 'cancelLabel', 'note']);
/** Elements whose text is code, not words. */
const CODE_ELEMENTS = new Set(['code', 'kbd', 'pre', 'style', 'script', 'samp']);

/**
 * Words that stay English in every language. Each group has its reason. Compared in lower case.
 * This is the only allowed list; whole files are never skipped.
 */
const ALLOWED_WORDS: Array<{ reason: string; words: string[] }> = [
  {
    reason: 'product and provider names',
    words: [
      'cozy',
      'studio',
      'chatgpt',
      'openai',
      'codex',
      'claude',
      'anthropic',
      'comfyui',
      'comfy',
      'gemini',
      'grok',
      'xai',
      'midjourney',
      'ollama',
      'llama',
      'github',
      'hugging',
      'face',
      'prompt',
      'wizard',
      'windows',
      'macos',
      'linux',
      'chrome',
      'safari',
      'firefox',
      'discord',
      'ko-fi',
      'patreon',
      'mcp',
      'webmcp',
      'acp',
    ],
  },
  {
    reason: 'units and technical formats',
    words: [
      'px',
      'kb',
      'mb',
      'gb',
      'tb',
      'ms',
      'fps',
      'dpi',
      'png',
      'jpg',
      'jpeg',
      'webp',
      'avif',
      'gif',
      'svg',
      'mp4',
      'webm',
      'json',
      'yaml',
      'csv',
      'pdf',
      'html',
      'css',
      'url',
      'uri',
      'api',
      'http',
      'https',
      'cpu',
      'gpu',
      'vram',
      'rgb',
      'rgba',
      'hex',
      'hsl',
      'oklch',
      'uuid',
      'id',
      'ui',
      'ai',
      'sha',
      'cfg',
      'lora',
      'vae',
      'seed',
    ],
  },
  { reason: 'the prefix of a Google API key shown as a hint', words: ['aiza'] },
  { reason: 'a color format hint', words: ['rrggbb'] },
  {
    reason: 'keyboard keys (not Delete, Home, End or Space, which are also button labels)',
    words: ['ctrl', 'cmd', 'shift', 'alt', 'esc', 'tab', 'del', 'backspace', 'pgup', 'pgdn'],
  },
];
const ALLOWED = new Set(ALLOWED_WORDS.flatMap((group) => group.words));

type Finding = { file: string; line: number; text: string };
const findings: Finding[] = [];

function listFiles(entry: string, wanted = /\.tsx?$/): string[] {
  const full = path.join(ROOT, entry);
  if (!existsSync(full)) return [];
  if (statSync(full).isFile()) return [entry];
  const out: string[] = [];
  for (const item of readdirSync(full, { withFileTypes: true })) {
    const rel = `${entry}/${item.name}`;
    if (item.isDirectory()) out.push(...listFiles(rel, wanted));
    else if (wanted.test(item.name) && !SKIPPED_FILE.test(`/${rel}`)) out.push(rel);
  }
  return out;
}

/** True when `text` holds words a person reads that are not allowed. `${…}` holes are gone first. */
function hasFixedWords(text: string): boolean {
  const cleaned = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\w./\\-]+\.[a-z0-9]{2,5}\b/gi, ' ') // file names
    .replace(/#[0-9a-f]{3,8}\b/gi, ' ');
  if (/^\s*[{[][\s\S]*[}\]]\s*$/.test(text) && /"\s*:/.test(text)) return false; // a JSON example
  for (const raw of cleaned.split(/\s+/)) {
    const word = raw.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
    if (!word || !/\p{L}{2,}/u.test(word)) continue;
    if (/[_/\\]/.test(raw) || /[a-z][A-Z]|[\p{L}]\d|\d[\p{L}]/u.test(word)) continue; // identifier, path, 4K, h264
    if (
      /^[\p{L}]+-[\p{L}-]+$/u.test(word) &&
      !/\s/.test(raw) &&
      raw === raw.toLowerCase() &&
      text.trim() === raw
    )
      continue; // lone kebab-case token: a class or an id
    const parts = word.split(/[-'’]/).filter(Boolean);
    if (parts.every((part) => ALLOWED.has(part.toLowerCase()) || part.length < 2)) continue;
    return true;
  }
  return false;
}

type Node = { type: string; loc?: { start: { line: number } }; [key: string]: any };
type Part = { node: Node; text: string };

/** The fixed text parts of an expression a person would read, with the node that holds each. */
function textParts(node: Node | null | undefined, out: Part[] = []): Part[] {
  if (!node) return out;
  switch (node.type) {
    case 'StringLiteral':
      out.push({ node, text: node.value });
      break;
    case 'TemplateLiteral':
      out.push({
        node,
        text: node.quasis.map((quasi: Node) => quasi.value.cooked ?? '').join(' '),
      });
      // `${cond ? 'a' : 'b'}` and nested templates hold text too
      for (const expression of node.expressions as Node[]) textParts(expression, out);
      break;
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'ParenthesizedExpression':
      textParts(node.expression, out);
      break;
    case 'ConditionalExpression':
      textParts(node.consequent, out);
      textParts(node.alternate, out);
      break;
    case 'LogicalExpression':
      // `a && 'text'` shows the right side; `a || 'text'` and `a ?? 'text'` show both.
      textParts(node.right, out);
      if (node.operator !== '&&') textParts(node.left, out);
      break;
    case 'BinaryExpression':
      if (node.operator === '+') {
        textParts(node.left, out); // 'Saved ' + name
        textParts(node.right, out);
      }
      break;
  }
  return out;
}

/** `addToast(…)`, `actions.addToast(…)` and `addToastRef.current(…)` all name `addToast`. */
function calleeName(callee: Node): string {
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return '';
  const property = callee.property?.name ?? '';
  return property === 'current' && callee.object.type === 'Identifier'
    ? callee.object.name.replace(/Ref$/, '')
    : property;
}

const attrName = (attr: Node) => (attr.name.type === 'JSXIdentifier' ? attr.name.name : '');
const tagName = (el: Node) =>
  el.openingElement.name.type === 'JSXIdentifier' ? el.openingElement.name.name : '';
const keyName = (prop: Node) =>
  prop.type === 'ObjectProperty' ? (prop.key.name ?? prop.key.value ?? '') : '';

const LABEL_SELECTOR = /\[aria-label[\^$*~|]?=\\?['"]?\p{L}/u;

/** A selector such as `[aria-label='Close']` stops matching as soon as the language changes. */
function checkSelectors(file: string, source: string, problems: string[]) {
  source.split('\n').forEach((line, index) => {
    if (LABEL_SELECTOR.test(line))
      problems.push(
        `${file}:${index + 1}  finds a control by its English label. Use a data-* attribute.`,
      );
  });
}

function scan(file: string, problems: string[]) {
  const source = readFileSync(path.join(ROOT, file), 'utf8');
  checkSelectors(file, source, problems);
  // Plain .ts files only matter when they call a toast or a confirm dialog; skip the parse for the rest.
  if (!file.endsWith('x') && !/addToast|requestConfirmation/.test(source)) return;
  const ast = parse(source, {
    sourceType: 'module',
    attachComment: false,
    plugins: file.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'],
  }) as unknown as Node;

  const report = (node: Node, text: string) =>
    findings.push({
      file,
      line: node.loc?.start.line ?? 0,
      text: text.replace(/\s+/g, ' ').trim(),
    });
  const check = (expr: Node | null | undefined) => {
    for (const part of textParts(expr)) if (hasFixedWords(part.text)) report(part.node, part.text);
  };

  const ancestors: Node[] = [];
  const visit = (node: Node | null) => {
    if (!node || typeof node.type !== 'string') return;
    const parent = ancestors[ancestors.length - 1];
    const inCode = () =>
      ancestors.some((a) => a.type === 'JSXElement' && CODE_ELEMENTS.has(tagName(a)));
    if (node.type === 'JSXText') {
      const text = String(node.value).replace(/&\w+;/g, ' ');
      if (text.trim() && hasFixedWords(text) && !inCode()) report(node, text);
    } else if (
      node.type === 'JSXExpressionContainer' &&
      (parent?.type === 'JSXElement' || parent?.type === 'JSXFragment')
    ) {
      if (!inCode()) check(node.expression);
    } else if (
      node.type === 'JSXAttribute' &&
      (TEXT_PROPS.has(attrName(node)) || TEXT_PROP_SUFFIX.test(attrName(node))) &&
      node.value
    ) {
      check(node.value.type === 'JSXExpressionContainer' ? node.value.expression : node.value);
    } else if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') {
      const callee = calleeName(node.callee);
      const first = node.arguments[0] as Node | undefined;
      if (TOAST_CALLS.has(callee)) check(first);
      if (callee === 'requestConfirmation' && first?.type === 'ObjectExpression') {
        for (const prop of first.properties as Node[]) {
          const key = keyName(prop);
          if (CONFIRM_KEYS.has(key)) check(prop.value);
          else if (key === 'details' && prop.value.type === 'ArrayExpression') {
            for (const item of prop.value.elements as Node[]) check(item);
          }
        }
      }
    }
    ancestors.push(node);
    for (const key in node) {
      if (key === 'loc' || key === 'leadingComments' || key === 'trailingComments') continue;
      const value = node[key];
      if (Array.isArray(value)) for (const child of value) visit(child);
      else if (value && typeof value === 'object') visit(value as Node);
    }
    ancestors.pop();
  };
  visit(ast);
}

// --- Dictionary parity: same keys and the same {variables} in English and Spanish. ---

function stringValue(node: Node): string | null {
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0)
    return node.quasis[0].value.cooked;
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const left = stringValue(node.left);
    const right = stringValue(node.right);
    return left !== null && right !== null ? left + right : null;
  }
  return null;
}

/** key -> all text of the entry (plural forms joined). */
function readDictionary(file: string): Map<string, string> {
  const ast = parse(readFileSync(path.join(ROOT, file), 'utf8'), {
    sourceType: 'module',
    plugins: ['typescript'],
  }) as unknown as Node;
  const entries = new Map<string, string>();
  let found = false;
  const visit = (node: Node | null) => {
    if (!node || typeof node.type !== 'string' || found) return;
    if (node.type === 'ObjectExpression' && node.properties.length > 2) {
      found = true;
      for (const prop of node.properties as Node[]) {
        if (prop.type !== 'ObjectProperty') continue;
        const key = String(prop.key.value ?? prop.key.name);
        entries.set(
          key,
          prop.value.type === 'ObjectExpression'
            ? prop.value.properties.map((p: Node) => stringValue(p.value) ?? '').join(' ')
            : (stringValue(prop.value) ?? ''),
        );
      }
      return;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach((child) => visit(child));
      else if (value && typeof value === 'object') visit(value as Node);
    }
  };
  visit(ast);
  return entries;
}

const variablesOf = (text: string) =>
  [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(', ');

function checkParity(enFile: string, esFile: string, problems: string[]) {
  const en = readDictionary(enFile);
  const es = readDictionary(esFile);
  for (const [key, text] of en) {
    const other = es.get(key);
    if (other === undefined) problems.push(`${esFile}: missing key ${key}`);
    else if (variablesOf(text) !== variablesOf(other))
      problems.push(
        `${esFile}: ${key} uses {${variablesOf(other)}} but English uses {${variablesOf(text)}}`,
      );
  }
  for (const key of es.keys())
    if (!en.has(key)) problems.push(`${esFile}: ${key} is not in ${enFile}`);
}

function main() {
  const started = performance.now();
  const files = SCAN.flatMap((entry) => listFiles(entry));
  const problems: string[] = [];
  for (const file of files) {
    try {
      scan(file, problems);
    } catch (error) {
      console.error(`${file}: cannot parse (${(error as Error).message.split('\n')[0]})`);
      process.exit(1);
    }
  }

  for (const file of listFiles('styles', /\.css$/))
    checkSelectors(file, readFileSync(path.join(ROOT, file), 'utf8'), problems);
  checkParity('lib/i18n/en.ts', 'lib/i18n/es.ts', problems);
  const wizardDir = 'packages/prompt-wizard/i18n';
  for (const name of existsSync(path.join(ROOT, wizardDir))
    ? readdirSync(path.join(ROOT, wizardDir))
    : []) {
    const match = /^(.+)\.en\.ts$/.exec(name);
    if (match && existsSync(path.join(ROOT, wizardDir, `${match[1]}.es.ts`)))
      checkParity(`${wizardDir}/${name}`, `${wizardDir}/${match[1]}.es.ts`, problems);
  }

  if (process.argv.includes('--count')) {
    const per = new Map<string, number>();
    for (const f of findings) {
      const area = f.file
        .split('/')
        .slice(0, f.file.startsWith('packages') ? 4 : 2)
        .join('/');
      per.set(area, (per.get(area) ?? 0) + 1);
    }
    for (const [area, n] of [...per].sort((a, b) => b[1] - a[1]))
      console.log(`${String(n).padStart(4)}  ${area}`);
  }
  for (const f of findings) {
    console.error(
      `${f.file}:${f.line}  "${f.text.slice(0, 90)}"\n    Move it to lib/i18n/{en,es}.ts (Prompt Wizard: packages/prompt-wizard/i18n/<area>.{en,es}.ts) and use t('key').`,
    );
  }
  for (const problem of problems) console.error(problem);
  const ms = Math.round(performance.now() - started);
  console.log(
    `i18n check: ${files.length} files, ${findings.length} fixed texts, ${problems.length} dictionary or selector problems, ${ms} ms`,
  );
  if (findings.length + problems.length > 0) process.exit(1);
}

main();
