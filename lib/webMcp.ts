import { currentCodeExtensions, extensionActions, runExtensionAction } from './codeExtensionState';
// WebMCP page tools (https://webmachinelearning.github.io/webmcp/): browser agents in the user's
// open Studio page get the same Studio tools as the stdio bridge, through the same gateway, plus a
// few page tools that change only what the user sees. Loaded on demand where the browser has
// document.modelContext; see hooks/useStudioWebMcp.ts.
import { z } from 'zod';

import {
  canCallStudioMcpTool,
  hasStudioMcpAccess,
  studioMcpTools,
  type StudioMcpToolName,
} from '../packages/shared/src/studioMcp';
import { CATALOG_COLORS, type CatalogColorName } from '../packages/shared/src/catalogColors';
import type { StudioMcpAccess } from '../packages/shared/src/studioSettings';
import { isRecord } from '../packages/shared/src/types';
import { seedFromString } from '../packages/shared/src/wildcards/rng';
import { parseWildcardListId, serializeToken } from '../packages/shared/src/wildcards/syntax';
import type { WildcardMode } from '../packages/shared/src/wildcards/types';
import { insertIntoCreatePrompt } from '../components/prompt/promptInsertBridge';
import {
  currentWildcardLists,
  findWildcardList,
  refreshWildcardLists,
} from '../hooks/useWildcardLists';
import { callStudioMcpTool, listPageExtensionTools } from '../services/studio-api/mcp';
import { RECENT_STYLES_CHANGED } from '../services/studio-api/workspaces';
import { t } from './i18n';
import { JOINED_SETTINGS_SECTIONS, SETTINGS_SECTIONS } from './settingsSchema';

export interface ModelContextTool {
  name: string;
  description: string;
  inputSchema: object;
  execute: (input: Record<string, unknown> | undefined, client?: unknown) => Promise<unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    untrustedContentHint?: boolean;
    consequentialHint?: boolean;
  };
}

export interface ModelContextLike {
  registerTool: (tool: ModelContextTool, options?: { signal?: AbortSignal }) => unknown;
}

export type StudioPageView = 'create' | 'library' | 'trash' | 'styles' | 'jobs' | 'settings';

export interface StudioPageConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  details: string[];
  note?: string;
  review?: { preview: string; full: string };
}

/** What the open page can show and do. The shell supplies the current values on every call. */
export interface StudioWebMcpPage {
  readState: () => Record<string, unknown> & {
    activeRecipeId: string | null;
    activeRecipeAliasId: string | null;
  };
  navigate: (view: StudioPageView, settingsSection?: string) => void;
  /** Returns an error message, or null when the Library now shows the request. */
  showLibrary: (input: {
    workspaceId?: string;
    q?: string;
    collectionId?: string | null;
    origin?: 'outputs' | 'input' | 'all';
    favorites?: boolean;
    unorganized?: boolean;
    models?: boolean;
    color?: CatalogColorName | null;
  }) => string | null;
  /** False, and no change, when an image is not loaded in the visible Library or Trash. */
  selectImages: (mode: 'replace' | 'add' | 'clear', imageIds: string[]) => boolean;
  /** False when the image is not loaded in the visible Library. */
  openImage: (imageId: string) => boolean;
  confirm: (request: StudioPageConfirmation) => Promise<boolean>;
}

const PAGE_NOTE = " This runs in the user's open Studio page.";

/** Studio tools mirrored in the page. untrusted: results carry prompts or other user text. */
const MIRRORED_TOOLS: { name: StudioMcpToolName; untrusted?: boolean }[] = [
  { name: 'studio_status' },
  { name: 'studio_recent_styles', untrusted: true },
  { name: 'studio_clear_recent_styles' },
  { name: 'studio_workspaces' },
  { name: 'studio_export_workspace' },
  // Includes workspace similarity status and queries. Only the local Library manages the index.
  { name: 'studio_image', untrusted: true },
  { name: 'studio_catalog', untrusted: true },
  { name: 'studio_library_health', untrusted: true },
  { name: 'studio_find_duplicates', untrusted: true },
  { name: 'studio_suggest_groups', untrusted: true },
  { name: 'studio_plan_run', untrusted: true },
  { name: 'studio_run', untrusted: true },
  { name: 'studio_batch', untrusted: true },
  { name: 'studio_retry_batch', untrusted: true },
  { name: 'studio_organize_images', untrusted: true },
  { name: 'studio_undo_organize' },
  { name: 'studio_undo_move' },
  { name: 'studio_jobs', untrusted: true },
  { name: 'studio_job', untrusted: true },
  { name: 'studio_providers', untrusted: true },
  { name: 'studio_recipes', untrusted: true },
  { name: 'studio_plan_generation', untrusted: true },
  { name: 'studio_generate' },
  { name: 'studio_preview_rename', untrusted: true },
  { name: 'studio_rename_images', untrusted: true },
  { name: 'studio_undo_rename' },
  { name: 'studio_wildcards', untrusted: true },
  { name: 'studio_save_wildcards', untrusted: true },
  { name: 'studio_add_starter_wildcards' },
  { name: 'studio_helpers', untrusted: true },
];

const imageId = z.string().trim().min(1).max(200);

/** Page tools change only what the user sees, so they need Read only access. A run that returns
 * undefined answers with the page state once the change shows (see settled). */
export const PAGE_TOOLS = [
  {
    name: 'page_state',
    description:
      'Read what the user sees in Studio: the view, the active workspace, Library filters, selected image ids (up to 100) with the count, the image open in the viewer, activeRecipeId (the canonical id for studio_recipes, null without a selected workflow), activeRecipeAliasId (the navigation alias or null), whether Settings is open, and activeHelpers: the helper ids Create suggests for its prompt (pinned ones also in pinned); read them with studio_helpers.',
    schema: z.strictObject({}),
    run: (page: StudioWebMcpPage) => page.readState(),
  },
  {
    name: 'page_navigate',
    description:
      'Open a view in Studio: create, library, trash, styles, jobs, or settings with an optional settingsSection. For workflow review, open settings with settingsSection extensions. This only opens the view.',
    schema: z.strictObject({
      view: z.enum(['create', 'library', 'trash', 'styles', 'jobs', 'settings']),
      settingsSection: z
        // The names of sections that joined another one still open it.
        .enum([
          ...SETTINGS_SECTIONS.map(({ id }) => id),
          ...Object.keys(JOINED_SETTINGS_SECTIONS),
        ] as [string, ...string[]])
        .optional(),
    }),
    run: (page: StudioWebMcpPage, input: { view: StudioPageView; settingsSection?: string }) => {
      page.navigate(input.view, input.settingsSection);
    },
    settled: (state: Record<string, unknown>, input: { view: StudioPageView }) =>
      input.view === 'settings' ? state.settingsOpen === true : state.view === input.view,
  },
  {
    name: 'page_show_library',
    description:
      'Show a workspace in the Library with a literal search (text or #tag), a collection id, an origin (outputs, input or all), the favorites, unorganized and 3D models (models: images that keep a 3D model) filters, and a named color (null clears it). This closes the similar images panel. With an enabled Library search extension, use studio_catalog with ranked to read status or search by concept or example. Fields left out keep their value, except that another workspaceId resets the origin to outputs and the collection to none.',
    schema: z.strictObject({
      workspaceId: z.string().trim().min(1).max(200).optional(),
      q: z.string().max(2000).optional(),
      collectionId: z.string().trim().min(1).max(200).nullable().optional(),
      origin: z.enum(['outputs', 'input', 'all']).optional(),
      favorites: z.boolean().optional(),
      unorganized: z.boolean().optional(),
      models: z.boolean().optional(),
      color: z.enum(CATALOG_COLORS).nullable().optional(),
    }),
    run: (page: StudioWebMcpPage, input: Parameters<StudioWebMcpPage['showLibrary']>[0]) => {
      const error = page.showLibrary(input);
      return error ? { error } : undefined;
    },
    settled: (
      state: Record<string, unknown>,
      input: Parameters<StudioWebMcpPage['showLibrary']>[0],
    ) => {
      const library = state.library as Record<string, unknown> | undefined;
      return (
        state.view === 'library' &&
        !!library &&
        !library.pending &&
        !library.ranked &&
        Object.entries(input).every(([key, value]) =>
          key === 'workspaceId'
            ? (state.activeWorkspace as { id?: string })?.id === value
            : library[key] === value,
        )
      );
    },
  },
  {
    name: 'page_select_images',
    description:
      'Select images loaded in the visible Library or Trash: replace the selection, add to it, or clear it (up to 100 ids). One id that the view does not show changes nothing. The user still chooses what to do with the selection.',
    schema: z.strictObject({
      mode: z.enum(['replace', 'add', 'clear']),
      imageIds: z.array(imageId).max(100).default([]),
    }),
    run: (
      page: StudioWebMcpPage,
      input: { mode: 'replace' | 'add' | 'clear'; imageIds: string[] },
    ) =>
      page.selectImages(input.mode, input.imageIds)
        ? undefined
        : {
            error:
              'Some images are not loaded in the visible Library. Show their workspace or search for them first.',
          },
  },
  {
    name: 'page_open_image',
    description: 'Open one image of the visible Library in the image viewer.',
    schema: z.strictObject({ imageId }),
    run: (page: StudioWebMcpPage, input: { imageId: string }) =>
      page.openImage(input.imageId)
        ? undefined
        : { error: 'That image is not loaded in the visible Library. Show its workspace first.' },
  },
  {
    name: 'page_insert_wildcard',
    description:
      'Insert a wildcard chip at the caret of the Create prompt: list is an id from studio_wildcards (source:path or path), value pins one entry. The list must exist: an unknown list answers an error and inserts nothing. The user still edits and generates. Needs the Create view open.',
    schema: z.strictObject({
      list: z.string().trim().min(1).max(300),
      value: z.string().max(300).optional(),
    }),
    run: async (_page: StudioWebMcpPage, input: { list: string; value?: string }) => {
      const ref = parseWildcardListId(input.list);
      if (!ref || ref.path.includes('*')) return { error: 'That is not a wildcard list id.' };
      // A chip for a list that does not exist would only fail at Generate: say so now.
      await refreshWildcardLists();
      if (!findWildcardList(currentWildcardLists(), ref))
        return {
          error: `Unknown wildcard list: ${input.list}. Read the ids with studio_wildcards, or add the list to the Wildcards folder.`,
        };
      const token = serializeToken({ ...ref, value: input.value ?? null });
      return insertIntoCreatePrompt(token)
        ? undefined
        : { error: 'No Create prompt is open. Open the create view first.' };
    },
  },
] as const;

function afterRender() {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function')
      requestAnimationFrame(() => setTimeout(resolve, 0));
    else setTimeout(resolve, 0);
  });
}

/** The page state after the shell renders the change; up to about a second for a route change. */
async function settledState(
  readPage: () => StudioWebMcpPage,
  settled?: (state: Record<string, unknown>) => boolean,
) {
  await afterRender();
  let state = readPage().readState();
  for (let frame = 0; settled && !settled(state) && frame < 60; frame += 1) {
    await afterRender();
    state = readPage().readState();
  }
  if (settled && !settled(state))
    return { pending: true, message: 'Check page_state again after the view finishes loading.' };
  return state;
}

function invalid(error: z.ZodError) {
  return {
    error: 'Invalid tool arguments',
    issues: error.issues.map(({ path, message }) => ({ path: path.join('.'), message })),
  };
}

interface GenerationPlan {
  outputBackground?: 'transparent' | 'opaque' | 'auto';
  ready?: boolean;
  providerId?: string;
  providerApprovalId?: string;
  model?: string;
  jobCount?: number;
  workspace?: { name?: string; willCreate?: boolean };
  creditEstimate?: { credits?: number } | null;
  costEstimate?: { total: number; currency: string } | null;
  wildcards?: { seed: number; mode: WildcardMode; confirmJobs?: number };
  providerPrompt?: string;
  promptChars?: number;
}

async function reviewedAgentAction(
  name:
    | 'studio_run'
    | 'studio_retry_batch'
    | 'studio_organize_images'
    | 'studio_undo_organize'
    | 'studio_undo_move',
  input: Record<string, unknown>,
  page: StudioWebMcpPage,
  signal?: AbortSignal,
) {
  const parsed = studioMcpTools[name].schema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const args = parsed.data as Record<string, unknown>;
  const details: string[] = [];
  let review: StudioPageConfirmation['review'];
  let title = t('agentConfirm.filing'),
    confirmLabel = t('agentConfirm.apply');
  if (name === 'studio_run') {
    if (args.action !== 'continue' && args.action !== 'retry')
      return callStudioMcpTool(name, args, signal);
    const { workspaceId, recipeId, runId, selection } = args;
    const plan = (await callStudioMcpTool(
      'studio_plan_run',
      { workspaceId, recipeId, runId, selection },
      signal,
    )) as GenerationPlan & {
      planId: string;
      currentStep: string;
      prompt?: string;
      blocker?: { code?: string };
    };
    if (
      plan.planId !== args.planId ||
      plan.currentStep !== args.stepId ||
      (!plan.ready && plan.blocker?.code !== 'chatgpt_credits_confirmation_required')
    )
      return plan;
    title = t('agentConfirm.generateTitle');
    confirmLabel = t('agentConfirm.generate');
    details.push(
      String(recipeId) + ' · ' + String(runId) + ' · ' + plan.currentStep,
      t('agentConfirm.workspace', { workspace: String(workspaceId) }),
      t('agentConfirm.provider', { provider: plan.providerId ?? '—', model: plan.model ?? '—' }),
      t('agentConfirm.images', { count: plan.jobCount ?? '—' }),
    );
    if (plan.creditEstimate?.credits != null)
      details.push(t('agentConfirm.credits', { credits: String(plan.creditEstimate.credits) }));
    if (plan.prompt)
      review = {
        preview: t('agentConfirm.prompt', {
          prompt: plan.prompt.length > 280 ? plan.prompt.slice(0, 280) + '…' : plan.prompt,
        }),
        full: t('agentConfirm.prompt', { prompt: plan.prompt }),
      };
    args.confirmed = true;
  } else if (name === 'studio_retry_batch') {
    const batch = (await callStudioMcpTool('studio_batch', { batchId: args.batchId }, signal)) as {
      retryable?: { jobId: string; attempt: number }[];
      jobs?: { id: string; providerId: string }[];
    };
    if (!batch.retryable?.length) return batch;
    args.expectedAttempts = batch.retryable;
    title = t('inspector.header.retryBatch');
    confirmLabel = title;
    details.push(
      String(args.batchId),
      t('agentConfirm.images', { count: batch.retryable.length }),
      ...batch.retryable.map(
        (item) =>
          (batch.jobs?.find((job) => job.id === item.jobId)?.providerId ?? '') + ' · ' + item.jobId,
      ),
    );
  } else if (name === 'studio_undo_move') {
    title = t('library.move.undoPrevious', { count: (args.moves as unknown[]).length });
    confirmLabel = t('library.batch.undo');
    details.push(...(args.moves as { id: string }[]).map((item) => item.id));
  } else details.push(JSON.stringify(args));
  if (args.confirmCreditSpend) details.push(t('agentConfirm.creditSpend'));
  if (
    signal?.aborted ||
    !(await page.confirm({
      title,
      description:
        name === 'studio_run' || name === 'studio_retry_batch'
          ? t('agentConfirm.generateBody')
          : t('agentConfirm.checkFiling'),
      confirmLabel,
      details,
      review,
    })) ||
    signal?.aborted
  )
    return { cancelled: true };
  return callStudioMcpTool(name, args, signal);
}

/** studio_generate in the page: plan, ask the user in Studio, and send only after they confirm. */
async function generateWithConfirmation(
  input: Record<string, unknown> | undefined,
  page: StudioWebMcpPage,
  signal?: AbortSignal,
  canReplan = true,
): Promise<unknown> {
  const parsed = studioMcpTools.studio_generate.schema.safeParse(input ?? {});
  if (!parsed.success) return invalid(parsed.error);
  const { requestId, expectedProviderApprovalId, imageSize, aspectRatio, ...rest } = parsed.data;
  // Keep omitted controls absent. Studio selects the extension's own defaults.
  const planInput = {
    ...rest,
    ...(input?.imageSize !== undefined && { imageSize }),
    ...(input?.aspectRatio !== undefined && { aspectRatio }),
  };
  const plan = (await callStudioMcpTool(
    'studio_plan_generation',
    {
      ...planInput,
      wildcards: {
        ...planInput.wildcards,
        seed: planInput.wildcards?.seed ?? seedFromString(requestId),
      },
    },
    signal,
  )) as GenerationPlan;
  if (plan.ready !== true) return plan;
  if (expectedProviderApprovalId && expectedProviderApprovalId !== plan.providerApprovalId)
    return { ready: false, code: 'provider_approval_changed' };
  const prompt = plan.providerPrompt || planInput.prompt;
  const { promptChars } = plan;
  const truncated = promptChars !== undefined && promptChars > prompt.length;
  const confirmed = await page.confirm({
    title: t('agentConfirm.generateTitle'),
    description: t('agentConfirm.generateBody'),
    confirmLabel: t('agentConfirm.generate'),
    details: [
      t('agentConfirm.provider', { provider: plan.providerId ?? '—', model: plan.model ?? '—' }),
      t('agentConfirm.images', { count: plan.jobCount ?? '—' }),
      ...(plan.outputBackground ? [t(`extensions.run.background.${plan.outputBackground}`)] : []),
      t(plan.workspace?.willCreate ? 'agentConfirm.newWorkspace' : 'agentConfirm.workspace', {
        workspace: plan.workspace?.name ?? '',
      }),
      ...(plan.providerId === 'dry_run'
        ? []
        : plan.providerId === 'chatgpt' && plan.creditEstimate?.credits != null
          ? [t('agentConfirm.credits', { credits: String(plan.creditEstimate.credits) })]
          : plan.costEstimate
            ? [
                t('agentConfirm.cost', {
                  total: String(plan.costEstimate.total),
                  currency: plan.costEstimate.currency,
                }),
                ...(plan.providerId === 'neon'
                  ? [t(plan.costEstimate.total === 0 ? 'neon.free' : 'neon.cost')]
                  : []),
              ]
            : [
                plan.providerId === 'neon'
                  ? t(plan.model === 'gpt-image-2' ? 'neon.variable' : 'neon.unknown')
                  : t('agentConfirm.noCost'),
              ]),
    ],
    note: prompt.length <= 280 ? t('agentConfirm.prompt', { prompt }) : undefined,
    review:
      prompt.length > 280
        ? {
            preview: t('agentConfirm.prompt', { prompt: prompt.slice(0, 280) + '…' }),
            full: truncated
              ? t('agentConfirm.truncatedPlan', {
                  original: planInput.prompt,
                  preview: prompt,
                  shown: prompt.length,
                  total: promptChars,
                })
              : t('agentConfirm.prompt', { prompt }),
          }
        : undefined,
  });
  if (!confirmed)
    return { cancelled: true, reason: 'The user declined in Studio. Nothing was sent.' };
  const approved = {
    ...planInput,
    requestId,
    ...(plan.providerApprovalId && { expectedProviderApprovalId: plan.providerApprovalId }),
    ...(plan.outputBackground && { outputBackground: plan.outputBackground }),
    ...(plan.providerId === 'chatgpt' && plan.model && { model: plan.model }),
    ...(plan.wildcards && {
      wildcards: {
        mode: plan.wildcards.mode,
        seed: plan.wildcards.seed,
        ...(plan.wildcards.mode === 'everyCombination' && { confirmJobs: plan.jobCount }),
      },
    }),
  };
  const result = await callStudioMcpTool('studio_generate', approved, signal);
  if (
    canReplan &&
    plan.wildcards?.mode === 'everyCombination' &&
    isRecord(result) &&
    (result.code === 'wildcard_unconfirmed' || result.code === 'wildcard_combinations')
  )
    return generateWithConfirmation(approved, page, signal, false);
  return result;
}

async function saveWildcardWithConfirmation(
  input: Record<string, unknown> | undefined,
  page: StudioWebMcpPage,
  signal?: AbortSignal,
) {
  const parsed = studioMcpTools.studio_save_wildcards.schema.safeParse(input ?? {});
  if (!parsed.success) return invalid(parsed.error);
  const { collection, path, text, revision } = parsed.data;
  const preview = text.slice(0, 480);
  const confirmed = await page.confirm({
    title: t(revision ? 'wildcards.manage.confirmEdit' : 'wildcards.manage.confirmCreate'),
    description: t('wildcards.manage.agent'),
    confirmLabel: t(revision ? 'wildcards.manage.save' : 'wildcards.manage.create'),
    details: [
      `${collection} · ${path}`,
      ...(revision ? [t('wildcards.manage.backup')] : []),
      ...(preview.length < text.length
        ? [
            t('wildcards.manage.preview', {
              shown: String(preview.length),
              total: String(text.length),
            }),
          ]
        : []),
    ],
    note: preview,
  });
  if (!confirmed || signal?.aborted) return { cancelled: true };
  const result = await callStudioMcpTool('studio_save_wildcards', parsed.data, signal);
  if (isRecord(result) && typeof result.id === 'string') await refreshWildcardLists(true);
  return result;
}

const RENAME_PAGE_NOTE =
  ' In the page, leave out planToken: Studio previews the rename and the user confirms it in Studio.';

/** studio_rename_images in the page: preview, ask the user in Studio, then rename that plan. */
async function renameWithConfirmation(
  input: Record<string, unknown> | undefined,
  page: StudioWebMcpPage,
  signal?: AbortSignal,
) {
  const { planToken: _planToken, ...rest } = input ?? {};
  const parsed = studioMcpTools.studio_preview_rename.schema.safeParse(rest);
  if (!parsed.success) return invalid(parsed.error);
  const preview = (await callStudioMcpTool('studio_preview_rename', parsed.data, signal)) as {
    rows?: { from: string; to: string | null; status: string }[];
    renameCount?: number;
    skippedCount?: number;
    planToken?: string;
  };
  if (!preview.planToken || !preview.renameCount) return preview;
  const renames = (preview.rows ?? [])
    .filter((row) => row.status === 'rename')
    .map((row) => `${row.from} → ${row.to}`);
  const confirmed = await page.confirm({
    title: t('agentConfirm.renameTitle', { count: preview.renameCount }),
    description: t('agentConfirm.renameBody'),
    confirmLabel: t('agentConfirm.rename'),
    review:
      renames.length > 3
        ? {
            preview: renames.slice(0, 3).join('\n'),
            full: renames.join('\n'),
          }
        : undefined,
    details: [
      ...(renames.length <= 3 ? renames : []),
      ...(preview.skippedCount ? [t('agentConfirm.skipped', { count: preview.skippedCount })] : []),
    ],
  });
  if (!confirmed)
    return { cancelled: true, reason: 'The user declined in Studio. Nothing was renamed.' };
  return callStudioMcpTool(
    'studio_rename_images',
    { ...parsed.data, planToken: preview.planToken },
    signal,
  );
}

/**
 * Registers the tools that Agent access allows. Aborting signal unregisters them. The gateway still
 * checks access on every call, so a registration that is out of date cannot do more.
 */
export async function registerStudioWebMcp(
  modelContext: ModelContextLike,
  access: StudioMcpAccess,
  readPage: () => StudioWebMcpPage,
  signal: AbortSignal,
) {
  if (access === 'off') return [];
  const tools: ModelContextTool[] = [];
  for (const { name, untrusted } of MIRRORED_TOOLS) {
    if (!canCallStudioMcpTool(access, name)) continue;
    const tool = studioMcpTools[name];
    const renames = name === 'studio_rename_images';
    const savesList = name === 'studio_save_wildcards';
    tools.push({
      name,
      description:
        tool.description +
        PAGE_NOTE +
        (renames
          ? RENAME_PAGE_NOTE
          : savesList
            ? ' Studio asks the user to confirm before saving.'
            : ''),
      inputSchema: z.toJSONSchema(
        renames ? studioMcpTools.studio_preview_rename.schema : tool.schema,
        { io: 'input' },
      ),
      annotations: {
        readOnlyHint: tool.access === 'read',
        untrustedContentHint: untrusted === true,
        consequentialHint:
          tool.access === 'write' ||
          savesList ||
          name === 'studio_organize_images' ||
          name === 'studio_undo_organize',
      },
      execute: (input, client) => {
        const callSignal = (client as { signal?: AbortSignal } | undefined)?.signal;
        if (name === 'studio_clear_recent_styles') {
          const args = studioMcpTools.studio_clear_recent_styles.schema.parse(input);
          return readPage()
            .confirm({
              title: t('recentStyles.confirm', { workspace: args.workspaceId }),
              description: t('recentStyles.body'),
              confirmLabel: t('recentStyles.clear'),
              details: [],
            })
            .then(async (confirmed) => {
              if (!confirmed || callSignal?.aborted) return { cancelled: true };
              const result = await callStudioMcpTool(name, args, callSignal);
              window.dispatchEvent(new Event(RECENT_STYLES_CHANGED));
              return result;
            });
        }
        if (
          name === 'studio_run' ||
          name === 'studio_retry_batch' ||
          name === 'studio_organize_images' ||
          name === 'studio_undo_organize' ||
          (name === 'studio_undo_move' && !input?.previewImageIds)
        )
          return reviewedAgentAction(name, input ?? {}, readPage(), callSignal);
        if (name === 'studio_generate')
          return generateWithConfirmation(input, readPage(), callSignal);
        if (renames) return renameWithConfirmation(input, readPage(), callSignal);
        if (savesList) return saveWildcardWithConfirmation(input, readPage(), callSignal);
        if (name === 'studio_add_starter_wildcards')
          return callStudioMcpTool(name, input ?? {}, callSignal).then(async (result) => {
            await refreshWildcardLists(true);
            return result;
          });
        return callStudioMcpTool(name, input ?? {}, callSignal);
      },
    });
  }
  for (const pageTool of PAGE_TOOLS) {
    tools.push({
      name: pageTool.name,
      description: pageTool.description,
      inputSchema: z.toJSONSchema(pageTool.schema, { io: 'input' }),
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const parsed = pageTool.schema.safeParse(input ?? {});
        if (!parsed.success) return invalid(parsed.error);
        const result = await (pageTool.run as (page: StudioWebMcpPage, input: unknown) => unknown)(
          readPage(),
          parsed.data,
        );
        if (result !== undefined) return result;
        const settled = 'settled' in pageTool ? pageTool.settled : undefined;
        return settledState(
          readPage,
          settled &&
            ((state) =>
              (settled as (state: Record<string, unknown>, input: unknown) => boolean)(
                state,
                parsed.data,
              )),
        );
      },
    });
  }
  const actions = extensionActions(await currentCodeExtensions(), 'page');
  for (const { extension, action, label } of actions) {
    if (!extension.mcpToolPrefix) continue;
    const name = 'page_open_' + extension.mcpToolPrefix + action.id.replaceAll('-', '_');
    if (tools.some((tool) => tool.name === name)) continue;
    const schema = z.strictObject({
      imageIds: z.array(imageId).max(8).optional(),
      prompt: z.string().max(8000).optional(),
      ...(action.intents ? { intent: z.enum(action.intents).optional() } : {}),
    });
    tools.push({
      name,
      description:
        label + '. Opens a view with optional context. Nothing is sent or run.' + PAGE_NOTE,
      inputSchema: z.toJSONSchema(schema, { io: 'input' }),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input) => {
        const parsed = schema.safeParse(input ?? {});
        if (!parsed.success) return invalid(parsed.error);
        if (
          signal.aborted ||
          !runExtensionAction(extension.id, action.id, {
            ...parsed.data,
            intent: typeof parsed.data.intent === 'string' ? parsed.data.intent : undefined,
          })
        )
          return { error: 'This action is no longer available.' };
        return settledState(readPage);
      },
    });
  }
  const extensions = await listPageExtensionTools(signal).catch(() => []);
  if (signal.aborted) return [];
  for (const { name, description, inputSchema, access: required } of extensions) {
    if (!hasStudioMcpAccess(access, required) || tools.some((tool) => tool.name === name)) continue;
    tools.push({
      name,
      description: description + PAGE_NOTE,
      inputSchema,
      annotations: {
        readOnlyHint: required === 'read',
        untrustedContentHint: true,
        consequentialHint: required !== 'read',
      },
      execute: (input, client) =>
        callStudioMcpTool(
          name,
          input ?? {},
          (client as { signal?: AbortSignal } | undefined)?.signal,
        ),
    });
  }
  const failures: unknown[] = [];
  for (const tool of tools) {
    try {
      await modelContext.registerTool(tool, { signal });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0)
    // eslint-disable-next-line no-console -- Developer-facing diagnostic; the page works without WebMCP.
    console.debug('[webmcp] Some tools did not register.', failures[0]);
  return tools.map(({ name }) => name);
}
