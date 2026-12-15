import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = path.resolve(__dirname, 'check-i18n.ts');
const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

/** Runs the check inside a scratch copy of the tree, so the real files are never touched. */
function runCheck(files: Record<string, string>) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'cozy-studio-i18n-'));
  temporaryDirectories.push(cwd);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
    writeFileSync(path.join(cwd, name), text);
  }
  const result = spawnSync('bun', ['run', SCRIPT], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const DICTIONARY = (extra: string) =>
  `export const en = {\n  'a.one': 'One',\n  'a.two': 'Two {name}',\n  'a.three': 'Three',\n${extra}};\n`;

describe('i18n check', () => {
  it('fails on each kind of fixed text and on dictionaries that differ', () => {
    const { status, output } = runCheck({
      'components/Bad.tsx': `export const Bad = () => (
  <section aria-label="Panel heading" emptyTitle="Nothing here">
    <p>Plain words in JSX</p>
    <input placeholder="Type here" />
    <b>{ok ? 'Conditional words' : t('a.one')}</b>
    <i>{\`Template with \${count} words\`}</i>
  </section>
);
export function save(addToast: (text: string) => void) {
  addToast('Saved your changes');
  requestConfirmation({ title: 'Delete it?', confirmLabel: 'Delete' });
}
`,
      'styles/bad.css': `.bar button[aria-label^='Close'] { width: 2rem; }\n`,
      'lib/i18n/en.ts': DICTIONARY("  'a.four': 'Four',\n"),
      'lib/i18n/es.ts': DICTIONARY('').replace('{name}', '{nombre}'),
    });
    expect(status).toBe(1);
    for (const text of [
      'Panel heading',
      'Nothing here',
      'Plain words in JSX',
      'Type here',
      'Conditional words',
      'Template with',
      'Saved your changes',
      'Delete it?',
      'missing key a.four',
      'a.two uses {nombre}',
      'styles/bad.css:1',
    ]) {
      expect(output).toContain(text);
    }
  });

  it('passes text that goes through t() and allowed words', () => {
    const { status, output } = runCheck({
      'components/Good.tsx': `export const Good = () => (
  <section aria-label={t('a.one')}>
    <p>{t('a.two', { name: 'x' })}</p>
    <code>Any words in code</code>
    <span>ChatGPT · 4 MB</span>
  </section>
);
`,
      'lib/i18n/en.ts': DICTIONARY(''),
      'lib/i18n/es.ts': DICTIONARY(''),
    });
    expect(output).toContain('0 fixed texts');
    expect(status).toBe(0);
  });
});
