// Workflow modules (ADR 0011): every workflow except Create (`default`, including styles) is an
// optional built-in module. A module is Studio code shipped with the app. Turning one off hides its
// workflows, loads none of its code, rejects its new jobs and closes its API routes. Its existing
// jobs and images stay in the Studio Library. Most modules start on; a `defaultOff` module starts
// off once per installation, unless the server finds the user's data for it (see
// applyWorkflowModuleDefaults in apps/local-server/src/studioSettingsStore.ts).

export interface WorkflowModule {
  id: string;
  title: string;
  description: string;
  /** Recipe ids whose jobs and screens belong to the module. */
  recipeIds: readonly string[];
  /** Navigation workflow ids, including recipe aliases, that open the module. */
  workflows: readonly string[];
  /** Backend route prefixes that only the module uses. */
  apiPrefixes: readonly string[];
  /** Studio MCP tool name prefixes that only the module uses; hidden and refused while off. */
  mcpToolPrefixes?: readonly string[];
  /** Starts off on a new installation. */
  defaultOff?: boolean;
}

export const WORKFLOW_MODULES = [
  {
    id: 'remaster',
    title: 'Remaster',
    description: 'Restore or reinterpret a reference image with controlled fidelity.',
    recipeIds: ['remaster'],
    workflows: ['remaster'],
    apiPrefixes: [],
  },
  {
    id: 'visual-perception',
    title: 'Visual Perception',
    description:
      'Promptable 2D segmentation, metric depth, camera-space 3D normals, and G-buffer sheets.',
    recipeIds: ['visual-perception'],
    workflows: ['visual-perception'],
    apiPrefixes: [],
  },
  {
    id: 'parallax',
    title: 'Parallax 2.5D',
    description:
      'Split an image into depth layers cut from its own pixels, fill the hidden background and preview the motion.',
    recipeIds: ['parallax'],
    workflows: ['parallax'],
    apiPrefixes: [],
  },
  {
    id: 'relight',
    title: 'Relight',
    description:
      'Place one key light, preview it locally and relight the image without changing its subject or framing.',
    recipeIds: ['relight'],
    workflows: ['relight'],
    apiPrefixes: [],
  },
  {
    id: 'layers',
    title: 'Layers',
    description:
      'Split an image into a clean background and each element redrawn whole on its own transparent layer.',
    recipeIds: ['layers'],
    workflows: ['layers'],
    apiPrefixes: [],
  },
  {
    id: 'new-view',
    title: 'New view',
    description:
      'Move the camera around the same image (orbit, tilt, framing) with a local preview, then render the new view.',
    recipeIds: ['new-view'],
    workflows: ['new-view'],
    apiPrefixes: [],
  },
  {
    id: 'character-lab',
    title: 'Character Lab',
    description: 'Character poses, sprites, scenes, variants and transforms.',
    recipeIds: ['character-lab'],
    workflows: [
      'character-lab',
      'character-poses',
      'character-sprites',
      'character-scenes',
      'character-variants',
      'character-transforms',
    ],
    apiPrefixes: [],
    defaultOff: true,
  },
  {
    id: 'character-sheet',
    title: 'Character Sheet',
    description: 'Character reference sheets with layout, shot and style controls.',
    recipeIds: ['character'],
    workflows: ['character'],
    apiPrefixes: [],
  },
  {
    id: 'camera',
    title: 'Camera View',
    description: 'Compose a subject from a described orbit, pitch, zoom and framing.',
    recipeIds: ['camera'],
    workflows: ['camera'],
    apiPrefixes: [],
  },
  {
    id: 'cinematic',
    title: 'Cinematic Storyboard',
    description: 'Storyboard grids with shot, lens, tone and continuity controls.',
    recipeIds: ['cinematic'],
    workflows: ['cinematic'],
    apiPrefixes: [],
    defaultOff: true,
  },
  {
    id: 'timeline',
    title: 'Timeline Frame',
    description: 'Neighboring storyboard frames with motion and continuity controls.',
    recipeIds: ['timeline'],
    workflows: ['timeline'],
    apiPrefixes: [],
  },
  {
    id: 'animation-sequence',
    title: 'Animation Sequence',
    description: 'Frame-by-frame image animations with correction flow and GIF export.',
    recipeIds: ['animation-sequence'],
    workflows: ['animation-sequence'],
    apiPrefixes: ['/api/animation-sequence'],
    defaultOff: true,
  },
  {
    id: 'spritesheet',
    title: 'Sprite Sheet',
    description: 'One sprite-sheet image from text and references.',
    recipeIds: ['spritesheet'],
    workflows: ['spritesheet'],
    apiPrefixes: [],
  },
  {
    id: 'sprite-atlas',
    title: 'Sprite Atlas',
    description: 'Runtime-ready sprite atlases with row prompts, layout guides, extraction and QA.',
    recipeIds: ['sprite-atlas'],
    workflows: ['sprite-atlas'],
    apiPrefixes: ['/api/sprite-atlas'],
    defaultOff: true,
  },
  {
    // Its tab and Library entry points are not navigation workflows; the UI asks
    // components/prompt-wizard/module.ts.
    id: 'prompt-wizard',
    title: 'Prompt Wizard',
    description: 'Analyze an image into prompts, pieces and a reusable Cozy style.',
    recipeIds: [],
    workflows: [],
    apiPrefixes: ['/api/prompt-wizard'],
    mcpToolPrefixes: ['wizard_'],
    defaultOff: true,
  },
] as const satisfies readonly WorkflowModule[];

export type WorkflowModuleId = (typeof WORKFLOW_MODULES)[number]['id'];

const MODULES: readonly (WorkflowModule & { id: WorkflowModuleId })[] = WORKFLOW_MODULES;
const MODULE_BY_ID = new Map<string, WorkflowModule>(MODULES.map((module) => [module.id, module]));

/** Modules that start off on a new installation. */
export const DEFAULT_OFF_WORKFLOW_MODULES: readonly WorkflowModuleId[] = MODULES.filter(
  (module) => module.defaultOff,
).map((module) => module.id);

/** The module that owns a Studio MCP tool, or null for core tools. */
export function findWorkflowModuleForMcpTool(toolName: string) {
  return (
    MODULES.find((module) =>
      module.mcpToolPrefixes?.some((prefix) => toolName.startsWith(prefix)),
    ) ?? null
  );
}

export function isWorkflowModuleId(value: unknown): value is WorkflowModuleId {
  return typeof value === 'string' && MODULE_BY_ID.has(value);
}

/** The module that owns a recipe, or null for core recipes such as `styles`. */
export function findWorkflowModuleForRecipe(recipeId: string | null | undefined) {
  if (!recipeId) return null;
  return (
    WORKFLOW_MODULES.find((module) => (module.recipeIds as readonly string[]).includes(recipeId)) ??
    null
  );
}

/** The module behind a navigation workflow id, or null for `default` and `styles`. */
export function findWorkflowModuleForWorkflow(workflowId: string | null | undefined) {
  if (!workflowId) return null;
  return (
    WORKFLOW_MODULES.find((module) =>
      (module.workflows as readonly string[]).includes(workflowId),
    ) ?? null
  );
}

export function findWorkflowModuleForApiPath(pathname: string) {
  return (
    WORKFLOW_MODULES.find((module) =>
      module.apiPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)),
    ) ?? null
  );
}

/** Keeps known module ids once each, in catalog order. */
export function normalizeDisabledWorkflowModules(value: unknown): WorkflowModuleId[] {
  if (!Array.isArray(value)) return [];
  const requested = new Set(value.filter(isWorkflowModuleId));
  return WORKFLOW_MODULES.map((module) => module.id).filter((id) => requested.has(id));
}
