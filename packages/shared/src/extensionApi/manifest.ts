import type { ExtensionAsset } from '../extensions';
import { isRecord } from '../types';

// Code extensions (ADR 0016): the `code` block of an `extension.json` with kind `code`, and its
// parser. The manifest is read without starting a process, so tools, permissions and the rail
// item are all declared here.

/** Studio's Extension API version. A minor version only adds; a major version may remove. */
export const STUDIO_EXTENSION_API_VERSION = '1.2.0' as const;

/** The closed permission list of Extension API v1. The host refuses every call it does not grant. */
export const CODE_EXTENSION_PERMISSIONS = [
  'storage',
  'catalog.read',
  'catalog.organize',
  'jobs.read',
  'jobs.submit',
  'runtime',
] as const;
export type CodeExtensionPermission = (typeof CODE_EXTENSION_PERMISSIONS)[number];

/** Agent access a tool needs, matching Studio's `mcpAccess` levels. */
export const CODE_EXTENSION_TOOL_ACCESS = ['read', 'organize', 'write'] as const;
export type CodeExtensionToolAccess = (typeof CODE_EXTENSION_TOOL_ACCESS)[number];

/** Tool prefixes that belong to Studio and its built-in modules. */
export const RESERVED_MCP_TOOL_PREFIXES = ['studio_', 'wizard_', 'page_'] as const;

/** Generic rail icons Studio draws for extensions; an unknown key falls back to `puzzle`. */
export const CODE_EXTENSION_RAIL_ICONS = [
  'puzzle',
  'tags',
  'sparkles',
  'wand',
  'photo',
  'folders',
  'flask',
  'layout',
] as const;
export type CodeExtensionRailIcon = (typeof CODE_EXTENSION_RAIL_ICONS)[number];

export interface CodeExtensionTool {
  name: string;
  access: CodeExtensionToolAccess;
  description: string;
  /** Relative path of the tool's JSON Schema for its arguments. */
  input: string;
}

export interface CodeExtensionRail {
  icon: string;
  /** Key of the label under `ext.<id>.*`; the shell shows `labels` or the title before code loads. */
  labelKey?: string;
  labels?: Partial<Record<'en' | 'es', string>>;
}

export interface CodeExtensionContributions {
  rail?: CodeExtensionRail;
  settingsPanel?: boolean;
  libraryActions?: string[];
  /**
   * API 1.2.0: one of the extension's own tools with `read` access that proposes image names.
   * Studio's rename dialog calls it with `{imageIds}` (at most 4) and reads
   * `{names: [{imageId, name}]}`.
   */
  imageNames?: string;
}

export interface CodeExtensionUi {
  entry: string;
  /** `module` in API v1; `iframe` is reserved for a sandboxed mode. */
  mode: 'module';
}

export interface CodeExtensionRuntime {
  kind: 'llama-server';
  catalog: string;
  downloadsOnInstall: false;
}

export interface CodeExtensionBlock {
  /** Semver range against `STUDIO_EXTENSION_API_VERSION`. */
  studioApi: string;
  /** Server entry. Optional: an extension may contribute UI only and run no process. */
  server?: string;
  ui?: CodeExtensionUi;
  /** Process model. Only `own` (one child per extension) in API v1. */
  host?: 'own';
  permissions: CodeExtensionPermission[];
  mcpToolPrefix?: string;
  tools?: CodeExtensionTool[];
  contributes?: CodeExtensionContributions;
  runtime?: CodeExtensionRuntime;
}

export interface CodeExtensionManifest {
  schemaVersion: 1;
  /** `publisher.name`, lowercase. */
  id: string;
  kind: 'code';
  version: string;
  /** Compatible Studio app versions, as a semver range. */
  studio: string;
  title: string;
  description?: string;
  code: CodeExtensionBlock;
  assets?: ExtensionAsset[];
}

export type CodeExtensionManifestParseResult =
  | { ok: true; manifest: CodeExtensionManifest }
  | { ok: false; issues: string[] };

const ID_PATTERN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]*[a-z0-9]$/;
const TOOL_PREFIX_PATTERN = /^[a-z][a-z0-9]*_$/;
const LIBRARY_ACTION_PATTERN = /^[a-z][a-z0-9-]*$/;

export function isSafeExtensionPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.startsWith('/') &&
    !/[\\:\0]/.test(value) &&
    !value.split('/').some((part) => part === '..' || part === '.' || part === '')
  );
}

/** The publisher part of an extension id (`publisher.name`). */
export function extensionPublisher(id: string) {
  return id.split('.')[0] ?? id;
}

function parseTools(code: Record<string, unknown>, issues: string[]) {
  const { mcpToolPrefix, tools } = code;
  if (mcpToolPrefix !== undefined) {
    if (typeof mcpToolPrefix !== 'string' || !TOOL_PREFIX_PATTERN.test(mcpToolPrefix))
      issues.push('code.mcpToolPrefix must look like name_');
    else if (RESERVED_MCP_TOOL_PREFIXES.some((prefix) => prefix === mcpToolPrefix))
      issues.push(`code.mcpToolPrefix ${mcpToolPrefix} is reserved by Studio`);
  }
  if (tools === undefined) return;
  if (!Array.isArray(tools)) {
    issues.push('code.tools must be an array');
    return;
  }
  if (tools.length > 0 && typeof mcpToolPrefix !== 'string')
    issues.push('code.tools needs code.mcpToolPrefix');
  const names = new Set<string>();
  tools.forEach((tool, index) => {
    if (
      !isRecord(tool) ||
      typeof tool.name !== 'string' ||
      !TOOL_NAME_PATTERN.test(tool.name) ||
      !CODE_EXTENSION_TOOL_ACCESS.includes(tool.access as CodeExtensionToolAccess) ||
      typeof tool.description !== 'string' ||
      tool.description.trim() === '' ||
      !isSafeExtensionPath(tool.input) ||
      !tool.input.endsWith('.json')
    ) {
      issues.push(`code.tools[${index}] needs name, access, description and a .json input path`);
      return;
    }
    if (typeof mcpToolPrefix === 'string' && !tool.name.startsWith(mcpToolPrefix))
      issues.push(`code.tools[${index}].name must start with ${mcpToolPrefix}`);
    if (names.has(tool.name)) issues.push(`code.tools[${index}].name is a duplicate`);
    names.add(tool.name);
  });
}

function parseContributes(value: unknown, issues: string[]) {
  if (value === undefined) return;
  if (!isRecord(value)) {
    issues.push('code.contributes must be an object');
    return;
  }
  // Unknown contribution keys belong to a newer API; the studioApi range blocks such extensions.
  const { rail, settingsPanel, libraryActions } = value;
  if (rail !== undefined) {
    if (!isRecord(rail) || typeof rail.icon !== 'string' || !/^[a-z][a-z0-9-]*$/.test(rail.icon))
      issues.push('code.contributes.rail needs an icon key');
    else if (rail.labelKey !== undefined && typeof rail.labelKey !== 'string')
      issues.push('code.contributes.rail.labelKey must be a string');
    else if (
      rail.labels !== undefined &&
      !(
        isRecord(rail.labels) &&
        Object.entries(rail.labels).every(
          ([language, label]) => ['en', 'es'].includes(language) && typeof label === 'string',
        )
      )
    )
      issues.push('code.contributes.rail.labels maps en and es to strings');
  }
  if (settingsPanel !== undefined && typeof settingsPanel !== 'boolean')
    issues.push('code.contributes.settingsPanel must be a boolean');
  if (
    libraryActions !== undefined &&
    !(
      Array.isArray(libraryActions) &&
      libraryActions.every(
        (action) => typeof action === 'string' && LIBRARY_ACTION_PATTERN.test(action),
      )
    )
  )
    issues.push('code.contributes.libraryActions must be a list of action ids');
}

function parseCodeBlock(code: unknown, issues: string[]) {
  if (!isRecord(code)) {
    issues.push('code must be an object');
    return;
  }
  const { studioApi, server, ui, host, permissions, runtime } = code;
  if (typeof studioApi !== 'string' || studioApi.trim() === '')
    issues.push('code.studioApi range is required');
  if (server !== undefined && !(isSafeExtensionPath(server) && server.endsWith('.js')))
    issues.push('code.server must be a relative .js path');
  if (ui !== undefined) {
    if (!isRecord(ui) || !isSafeExtensionPath(ui.entry) || !ui.entry.endsWith('.js'))
      issues.push('code.ui needs a relative .js entry');
    else if (ui.mode === 'iframe') issues.push('code.ui.mode iframe is reserved for a later API');
    else if (ui.mode !== 'module') issues.push('code.ui.mode must be module');
  }
  if (server === undefined && ui === undefined) issues.push('code needs a server or a ui entry');
  if (host !== undefined && host !== 'own') issues.push('code.host must be own in API v1');
  if (
    !Array.isArray(permissions) ||
    !permissions.every((permission) =>
      CODE_EXTENSION_PERMISSIONS.includes(permission as CodeExtensionPermission),
    )
  )
    issues.push(`code.permissions must be a subset of ${CODE_EXTENSION_PERMISSIONS.join(', ')}`);
  else if (new Set(permissions).size !== permissions.length)
    issues.push('code.permissions has duplicates');
  if (runtime !== undefined) {
    if (
      !isRecord(runtime) ||
      runtime.kind !== 'llama-server' ||
      !isSafeExtensionPath(runtime.catalog) ||
      runtime.downloadsOnInstall !== false
    )
      issues.push(
        'code.runtime needs kind llama-server, a catalog path and downloadsOnInstall false',
      );
    else if (!Array.isArray(permissions) || !permissions.includes('runtime'))
      issues.push('code.runtime needs the runtime permission');
  }
  parseTools(code, issues);
  parseContributes(code.contributes, issues);
  const imageNames = isRecord(code.contributes) ? code.contributes.imageNames : undefined;
  if (imageNames !== undefined) {
    const tool = Array.isArray(code.tools)
      ? (code.tools as unknown[]).find((item) => isRecord(item) && item.name === imageNames)
      : undefined;
    if (!isRecord(tool) || tool.access !== 'read')
      issues.push('code.contributes.imageNames must name one of its tools with read access');
  }
}

/** Validates an `extension.json` of kind `code` (ADR 0016 → Manifest). */
export function parseCodeExtensionManifest(value: unknown): CodeExtensionManifestParseResult {
  if (!isRecord(value)) return { ok: false, issues: ['extension.json must be an object'] };
  const issues: string[] = [];
  const { schemaVersion, id, kind, version, studio, title, description, code, assets } = value;
  if (schemaVersion !== 1) issues.push('unsupported schemaVersion');
  if (typeof id !== 'string' || !ID_PATTERN.test(id))
    issues.push('id must be a lowercase publisher.name');
  if (kind !== 'code') issues.push('kind must be code');
  if (typeof version !== 'string' || !SEMVER_PATTERN.test(version))
    issues.push('version must be semver');
  if (typeof studio !== 'string' || studio.trim() === '') issues.push('studio range is required');
  if (typeof title !== 'string' || title.trim() === '') issues.push('title is required');
  if (description !== undefined && typeof description !== 'string')
    issues.push('description must be a string');
  if (assets !== undefined && !Array.isArray(assets)) issues.push('assets must be an array');
  parseCodeBlock(code, issues);
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, manifest: value as unknown as CodeExtensionManifest };
}
