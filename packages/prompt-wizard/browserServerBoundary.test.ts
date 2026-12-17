import { readFile, stat } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { parse } from '@babel/parser';
import { describe, expect, it } from 'vitest';

const sourceExtensions = ['.ts', '.tsx', '.js', '.jsx'] as const;
const builtins = new Set(builtinModules.map((specifier) => specifier.replace(/^node:/, '')));

const resolveSource = async (from: string, specifier: string) => {
  const base = path.resolve(path.dirname(from), specifier);
  const candidates = [
    base,
    ...sourceExtensions.map((extension) => `${base}${extension}`),
    ...sourceExtensions.map((extension) => path.join(base, `index${extension}`)),
  ];
  for (const candidate of candidates) {
    try {
      if (
        (await stat(candidate)).isFile() &&
        sourceExtensions.includes(path.extname(candidate) as (typeof sourceExtensions)[number])
      ) {
        return candidate;
      }
    } catch {
      // Try the next deterministic source candidate.
    }
  }
  return undefined;
};

const collectModuleSpecifiers = (sourcePath: string, source: string) => {
  const ast = parse(source, {
    sourceType: 'module',
    sourceFilename: sourcePath,
    plugins: sourcePath.endsWith('x')
      ? ['jsx', 'typescript', 'decorators-legacy']
      : ['typescript', 'decorators-legacy'],
  });
  const specifiers: string[] = [];
  const unsupported: string[] = [];
  const literalValue = (node: unknown): string | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const candidate = node as { type?: unknown; value?: unknown };
    return candidate.type === 'StringLiteral' && typeof candidate.value === 'string'
      ? candidate.value
      : undefined;
  };
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    const record = node as Record<string, unknown>;
    const type = record.type;
    if (
      type === 'ImportDeclaration' ||
      type === 'ExportNamedDeclaration' ||
      type === 'ExportAllDeclaration'
    ) {
      const value = literalValue(record.source);
      if (value) specifiers.push(value);
    } else if (type === 'ImportExpression') {
      const value = literalValue(record.source);
      if (value) specifiers.push(value);
      else unsupported.push('dynamic import must use a static string literal');
    } else if (type === 'CallExpression') {
      const callee = record.callee as Record<string, unknown> | undefined;
      const args = Array.isArray(record.arguments) ? record.arguments : [];
      if (callee?.type === 'Import') {
        const value = literalValue(args[0]);
        if (value) specifiers.push(value);
        else unsupported.push('dynamic import must use a static string literal');
      } else if (callee?.type === 'Identifier' && callee.name === 'require') {
        const value = literalValue(args[0]);
        if (value) specifiers.push(value);
        else unsupported.push('require must use a static string literal');
      }
    }
    for (const [key, child] of Object.entries(record)) {
      if (['loc', 'start', 'end', 'extra'].includes(key)) continue;
      walk(child);
    }
  };
  walk(ast.program);
  return { specifiers, unsupported };
};

describe('browser/server module boundary', () => {
  it('keeps the Prompt Wizard browser graph away from Node built-ins, Codex and server modules', async () => {
    const repository = process.cwd();
    const serverRoot = path.join(repository, 'packages', 'prompt-wizard', 'server');
    const pending = [path.join(repository, 'packages', 'prompt-wizard', 'index.tsx')];
    const visited = new Set<string>();
    const forbidden: string[] = [];

    while (pending.length > 0) {
      const sourcePath = pending.pop();
      if (!sourcePath || visited.has(sourcePath)) continue;
      visited.add(sourcePath);
      const source = await readFile(sourcePath, 'utf8');
      const discovered = collectModuleSpecifiers(sourcePath, source);
      forbidden.push(
        ...discovered.unsupported.map(
          (message) => `${path.relative(repository, sourcePath)} -> ${message}`,
        ),
      );
      for (const specifier of discovered.specifiers) {
        const bare = specifier.replace(/^node:/, '').split('/')[0];
        if (
          specifier.startsWith('node:') ||
          builtins.has(bare) ||
          specifier.startsWith('@openai/codex')
        ) {
          forbidden.push(`${path.relative(repository, sourcePath)} -> ${specifier}`);
          continue;
        }
        // Styles and ?raw assets are bundler inputs, not code.
        const projectAuthored =
          specifier.startsWith('.') && !/\.(?:css|svg|png|json)(?:\?.*)?$|\?raw$/.test(specifier);
        if (!projectAuthored) continue;
        const resolved = await resolveSource(sourcePath, specifier);
        if (!resolved) {
          forbidden.push(`${path.relative(repository, sourcePath)} -> unresolved ${specifier}`);
          continue;
        }
        const relativeToRepository = path.relative(repository, resolved);
        if (
          relativeToRepository.startsWith(`..${path.sep}`) ||
          !path.relative(serverRoot, resolved).startsWith('..') ||
          !path.relative(path.join(repository, 'apps'), resolved).startsWith('..')
        ) {
          forbidden.push(`${path.relative(repository, sourcePath)} -> ${relativeToRepository}`);
          continue;
        }
        pending.push(resolved);
      }
    }

    expect(visited.size).toBeGreaterThan(50);
    expect(forbidden).toEqual([]);
  }, 20_000);
});
