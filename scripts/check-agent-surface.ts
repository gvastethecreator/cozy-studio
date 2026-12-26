// Agent surface guard (AGENTS.md > Code): every API route and editable setting has an agent
// decision in docs/mcp/agent-surface.json, and the agent docs name only tools that exist.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { studioMcpSettingsPatch, studioMcpTools } from '../packages/shared/src/studioMcp';
import { createDefaultEditableStudioSettings } from '../packages/shared/src/studioSettings';

const SURFACE_FILE = 'docs/mcp/agent-surface.json';
const MCP_DOC = 'docs/mcp/contract.md';
const DECISION =
  /^(tool:[a-z_]+(?:,\s*[a-z_]+)*(?:,\s*agent-http)?|agent-http|(?:ui|user|internal|pending):\s*(.*))$/;
const MIN_REASON = 12;
const SKIPPED_SETTINGS = new Set(['schemaVersion', 'updatedAt']);
const TOOL_TOKEN = /\b(?:studio|wizard|organizer|page)_[a-z][a-z_]*[a-z]\b/g;
// Words with a tool prefix that are not tools.
const NOT_TOOLS = new Set(['studio_mcp']);
// Tools the official Cozy Organizer code extension adds while it is enabled (ADR 0016). Its
// manifest lives in cozy-extensions, so the docs name them without a studioMcpTools entry.
const EXTENSION_TOOLS = [
  'organizer_propose_plan',
  'organizer_suggest_plan',
  'organizer_get_plan',
  'organizer_apply_plan',
  'organizer_undo_run',
  'organizer_get_settings',
  'organizer_update_settings',
];

// Checkouts with autocrlf have CRLF files; every scan below expects LF.
const readText = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

type Surface = { routes: Record<string, string>; settings: Record<string, string> };

const ROUTE_CALL = /\b\w+\.(get|post|put|patch|delete|all)\(\s*(['"`])(\/[^'"`]*)\2/g;
const MOUNT_CALL = /\b\w+\.route\(\s*['"`]([^'"`]+)['"`]\s*,\s*(create\w+)\(/g;
const NAMED_IMPORT = /import\s*\{([^}]+)\}\s*from\s*'(\.[^']+)'/g;
const ACTION_LOOP = /for\s*\(\s*const\s+(\w+)\s+of\s+\[([^\]]+)\]\s*(?:as\s+const\s*)?\)\s*\{\s*$/;

function importPathOf(text: string, name: string) {
  for (const match of text.matchAll(NAMED_IMPORT)) {
    const names = match[1].split(',').map((part) =>
      part
        .trim()
        .split(/\s+as\s+/)
        .pop(),
    );
    if (names.includes(name)) return match[2];
  }
  return null;
}

function resolveModule(from: string, specifier: string) {
  const base = path.join(path.dirname(from), specifier);
  return existsSync(`${base}.ts`) ? `${base}.ts` : path.join(base, 'index.ts');
}

/** `/commands/${action}` inside `for (const action of ['a', 'b'])` becomes one route per value. */
function expandTemplate(text: string, index: number, routePath: string) {
  if (!routePath.includes('${')) return [routePath];
  const before = text.slice(0, index).split('\n').slice(-3).join('\n').trimEnd();
  const loop = before.match(ACTION_LOOP);
  const variable = routePath.match(/\$\{(\w+)\}/)?.[1];
  if (loop && loop[1] === variable) {
    const values = [...loop[2].matchAll(/'([^']+)'/g)].map((match) => match[1]);
    return values.map((value) => routePath.replace(`\${${variable}}`, value));
  }
  return [routePath.replace(/\$\{(\w+)\}/g, ':$1')];
}

/** Static scan of the Hono mounts in appFactory.ts and the Prompt Wizard module. */
export function scanRoutes(cwd: string) {
  const routes = new Set<string>();
  const seen = new Set<string>();
  const join = (prefix: string, routePath: string) =>
    (prefix + (routePath === '/' && prefix ? '' : routePath)).replace(/\/+/g, '/');
  const scan = (file: string, prefix: string) => {
    if (seen.has(`${file}|${prefix}`) || !existsSync(file)) return;
    seen.add(`${file}|${prefix}`);
    const text = readText(file);
    for (const match of text.matchAll(ROUTE_CALL)) {
      for (const routePath of expandTemplate(text, match.index, match[3]))
        routes.add(`${match[1].toUpperCase()} ${join(prefix, routePath)}`);
    }
    for (const match of text.matchAll(MOUNT_CALL)) {
      const specifier = importPathOf(text, match[2]);
      if (specifier) scan(resolveModule(file, specifier), join(prefix, match[1]));
    }
  };
  scan(path.join(cwd, 'apps/local-server/src/appFactory.ts'), '');
  scan(path.join(cwd, 'packages/prompt-wizard/server/routes.ts'), '/api/prompt-wizard');
  return [...routes].sort();
}

function pageToolNames(cwd: string) {
  const file = path.join(cwd, 'lib/webMcp.ts');
  if (!existsSync(file)) return [];
  return [...readText(file).matchAll(/\bname:\s*'(page_[a-z_]+)'/g)].map((match) => match[1]);
}

function markdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(full);
    return entry.name.endsWith('.md') ? [full] : [];
  });
}

/** Rows of the first Markdown table after `heading`, first column without backticks. */
function tableFirstColumn(markdown: string, heading: string) {
  const start = markdown.indexOf(`\n${heading}\n`);
  if (start < 0) return [];
  const rows: string[] = [];
  let inTable = false;
  for (const line of markdown.slice(start + heading.length + 2).split('\n')) {
    if (line.startsWith('|')) {
      inTable = true;
      rows.push(line.split('|')[1].trim());
    } else if (inTable || line.startsWith('#')) break;
  }
  return rows.slice(2);
}

function routeMatches(key: string, route: string) {
  const [keyMethod, keyPath] = key.split(' ');
  const [method, routePath] = route.split(' ');
  if (keyMethod !== '*' && keyMethod !== method) return false;
  return keyPath.endsWith('*') ? routePath.startsWith(keyPath.slice(0, -1)) : keyPath === routePath;
}

function specificity(key: string) {
  return (key.startsWith('*') ? 0 : 1) + key.replace(/\*$/, '').length * 2;
}

export function findAgentSurfaceProblems({ cwd }: { cwd: string }) {
  const problems: string[] = [];
  const surface = JSON.parse(readText(path.join(cwd, SURFACE_FILE))) as Surface;
  const tools = new Set([
    ...Object.keys(studioMcpTools),
    'studio_guide',
    ...EXTENSION_TOOLS,
    ...pageToolNames(cwd),
  ]);
  const routes = scanRoutes(cwd);
  const mcpDoc = readText(path.join(cwd, MCP_DOC));
  const agentHttpRows = new Set(
    tableFirstColumn(mcpDoc, '## Agent HTTP routes').map((cell) => cell.replaceAll('`', '')),
  );

  const checkDecision = (label: string, value: string) => {
    const match = value.match(DECISION);
    if (!match) {
      problems.push(
        `agent-surface: "${label}": "${value}" must be tool:<name>, agent-http, or ui:/user:/internal:/pending: with a reason.`,
      );
      return;
    }
    if (match[2] !== undefined && match[2].trim().length < MIN_REASON)
      problems.push(
        `agent-surface: "${label}": "${value}" needs a reason of at least ${MIN_REASON} characters.`,
      );
    if (value.startsWith('tool:'))
      for (const name of value
        .slice(5)
        .split(',')
        .map((part) => part.trim()))
        if (name !== 'agent-http' && !tools.has(name))
          problems.push(
            `agent-surface: ${label} names tool ${name}, which studioMcpTools does not define.`,
          );
  };

  // 1, 2: every route has a decision; every listed route still exists.
  const keys = Object.keys(surface.routes);
  for (const route of routes) {
    const covering = keys.filter((key) => routeMatches(key, route));
    if (covering.length === 0)
      problems.push(
        `agent-surface: new route ${route} has no agent decision. Add an MCP tool, or add it to ${SURFACE_FILE} with a reason (AGENTS.md > Code).`,
      );
  }
  for (const key of keys) {
    if (!routes.some((route) => routeMatches(key, route)))
      problems.push(
        `agent-surface: ${SURFACE_FILE} lists ${key}, which no longer exists. Remove it.`,
      );
    checkDecision(key, surface.routes[key]);
  }

  // 5: agent-http entries and the contract.md table agree.
  const agentHttp = routes.filter((route) => {
    const key = keys
      .filter((candidate) => routeMatches(candidate, route))
      .sort((a, b) => specificity(b) - specificity(a))[0];
    return key !== undefined && /(^|,\s*)agent-http$/.test(surface.routes[key]);
  });
  for (const route of agentHttp)
    if (!agentHttpRows.has(route))
      problems.push(
        `agent-surface: ${route} is agent-http but missing from ${MCP_DOC} > Agent HTTP routes.`,
      );
  for (const row of agentHttpRows)
    if (!agentHttp.includes(row))
      problems.push(
        `agent-surface: ${MCP_DOC} > Agent HTTP routes lists ${row}, which ${SURFACE_FILE} does not mark agent-http.`,
      );

  // 3: every editable setting is agent-settable or has a decision.
  const settings = Object.keys(createDefaultEditableStudioSettings()).filter(
    (key) => !SKIPPED_SETTINGS.has(key),
  );
  const patchShape =
    (studioMcpSettingsPatch as unknown as { shape?: object; in?: { shape?: object } }).shape ??
    (studioMcpSettingsPatch as unknown as { in?: { shape?: object } }).in?.shape ??
    {};
  const settable = new Set(Object.keys(patchShape));
  for (const key of settings)
    if (!settable.has(key) && !(key in surface.settings))
      problems.push(
        `agent-surface: new setting ${key} has no agent decision. Add it to studioMcpSettingsPatch, or to ${SURFACE_FILE} "settings" with a reason.`,
      );
  for (const [key, value] of Object.entries(surface.settings)) {
    if (!settings.includes(key))
      problems.push(
        `agent-surface: ${SURFACE_FILE} lists setting ${key}, which no longer exists. Remove it.`,
      );
    checkDecision(`setting ${key}`, value);
  }

  // 6: every tool has a row in the contract.md tool table.
  const toolRows = tableFirstColumn(mcpDoc, '## Tools').join(' ');
  for (const name of Object.keys(studioMcpTools))
    if (!toolRows.includes(`\`${name}\``))
      problems.push(`agent-surface: tool ${name} has no row in ${MCP_DOC} > Tools.`);

  // 7: the agent docs name only tools that exist.
  const docs = [
    MCP_DOC,
    'scripts/studio-mcp.ts',
    ...markdownFiles(path.join(cwd, 'skills/cozy-studio-mcp')),
    ...markdownFiles(path.join(cwd, 'skills/cozy-studio-setup')),
  ].map((file) => path.relative(cwd, path.resolve(cwd, file)).replaceAll('\\', '/'));
  const promptLines = (file: string) =>
    readText(path.join(cwd, file))
      .split('\n')
      .map((line, index) => ({ line, index }))
      .filter(({ index, line }, _, all) =>
        /settings\.maintenance\.prompt\.\w+\.text/.test(
          index > 0 ? `${all[index - 1].line}${line}` : line,
        ),
      );
  const scanned = [
    ...docs.map((file) => ({
      file,
      lines: readText(path.join(cwd, file))
        .split('\n')
        .map((line, index) => ({ line, index })),
    })),
    ...['lib/i18n/en.ts', 'lib/i18n/es.ts'].map((file) => ({ file, lines: promptLines(file) })),
  ];
  for (const { file, lines } of scanned)
    for (const { line, index } of lines)
      for (const [token] of line.matchAll(TOOL_TOKEN))
        if (!tools.has(token) && !NOT_TOOLS.has(token))
          problems.push(`agent-surface: ${file}:${index + 1} names ${token}, which is not a tool.`);

  return {
    problems,
    counts: { routes: routes.length, settings: settings.length, tools: tools.size },
  };
}

if (import.meta.main) {
  const { problems, counts } = findAgentSurfaceProblems({ cwd: process.cwd() });
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    console.error(`agent-surface: ${problems.length} problems. See AGENTS.md > Code.`);
    process.exit(1);
  }
  console.log(
    `agent-surface: ${counts.routes} routes, ${counts.settings} settings, ${counts.tools} tools checked.`,
  );
}
