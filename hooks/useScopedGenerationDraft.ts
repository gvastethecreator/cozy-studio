import { useCallback, useMemo } from 'react';
import type { AspectRatio, ImageGenerationConfig } from '../types';
import { DEFAULT_GENERATION_CONFIG, RATIO_MAP } from '../constants';
import useIndexedDBStorage from './useIndexedDBStorage';
import { useDraftInputRegistration } from './useDraftInputRegistration';
import { projectStyleCompositionDraft } from '../components/recipes/styleCompositionDraft';
import { getRecipeBehavior, getRecipeComposerLayout } from '../lib/recipeModules';

const EMPTY_DRAFTS: Record<string, ImageGenerationConfig> = {};
const recoverDrafts = (
  saved: Record<string, ImageGenerationConfig> | undefined,
  edited: Record<string, ImageGenerationConfig>,
) => ({ ...saved, ...edited });

function withWorkspaceAttachments(
  current: ImageGenerationConfig,
  next: ImageGenerationConfig,
  recipe: string | null | undefined = next.recipeId,
): ImageGenerationConfig {
  const previousSource = current.attachments[0];
  const source = next.attachments[0];
  if (
    !getRecipeComposerLayout(recipe).aspectFromSource ||
    !source?.width ||
    !source.height ||
    (source.id === previousSource?.id && previousSource.width && previousSource.height)
  )
    return next;
  const target = Math.log(source.width / source.height);
  const distance = (ratio: AspectRatio) => Math.abs(Math.log(RATIO_MAP[ratio]) - target);
  const aspectRatio = (Object.keys(RATIO_MAP) as AspectRatio[]).reduce((best, ratio) =>
    distance(ratio) < distance(best) ? ratio : best,
  );
  return { ...next, aspectRatio };
}

function getWorkspaceScope(scope: string) {
  return scope.slice(0, scope.lastIndexOf(':'));
}

function getScopeRecipe(scope: string) {
  return scope.slice(scope.lastIndexOf(':') + 1);
}

/** The recipe whose aspect rule applies: the scope's workflow when it sets the aspect, else the draft's. */
function getAspectRecipe(scope: string, draftRecipe: ImageGenerationConfig['recipeId']) {
  const scopeRecipe = getScopeRecipe(scope);
  return getRecipeComposerLayout(scopeRecipe).aspectFromSource ? scopeRecipe : draftRecipe;
}

function collectWorkspaceAttachments(
  drafts: Record<string, ImageGenerationConfig>,
  workspace: string,
  active: ImageGenerationConfig,
) {
  const attachments = [
    ...active.attachments,
    ...Object.entries(drafts)
      .filter(([key]) => key.startsWith(`${workspace}:`))
      .flatMap(([, draft]) => draft.attachments),
  ];
  const unique = attachments.filter(
    (attachment, index) => attachments.findIndex((item) => item.id === attachment.id) === index,
  );
  // Keep the array when its contents did not change. A new one on every draft change restarts the
  // effects that read the references, and one that also writes to the draft never stops.
  return unique.length === active.attachments.length &&
    unique.every((attachment, index) => attachment === active.attachments[index])
    ? active.attachments
    : unique;
}

function shareWorkspaceAttachments(
  drafts: Record<string, ImageGenerationConfig>,
  workspace: string,
  attachments: ImageGenerationConfig['attachments'],
) {
  return Object.fromEntries(
    Object.entries(drafts).map(([key, draft]) => [
      key,
      key.startsWith(`${workspace}:`)
        ? withWorkspaceAttachments(draft, { ...draft, attachments })
        : draft,
    ]),
  );
}

export function useScopedGenerationDraft(
  scope: string,
  prepare: (config: ImageGenerationConfig) => ImageGenerationConfig,
  /** The workflow view to open, such as the one an alias names. */
  draftView?: string,
) {
  const prepareDrafts = useCallback(
    (drafts: Record<string, ImageGenerationConfig>) =>
      Object.fromEntries(Object.entries(drafts).map(([key, value]) => [key, prepare(value)])),
    [prepare],
  );
  const stage = useDraftInputRegistration();
  const [drafts, setDrafts, draftsReady, draftPersistence] = useIndexedDBStorage(
    'generation-drafts',
    EMPTY_DRAFTS,
    {
      stage,
      prepareForPersist: prepareDrafts,
      recoverAfterRead: recoverDrafts,
    },
  );
  const workspace = useMemo(() => getWorkspaceScope(scope), [scope]);
  const scopeDraft = getRecipeBehavior(getScopeRecipe(scope))?.draft;
  const config = useMemo(() => {
    const active = drafts[scope] ?? DEFAULT_GENERATION_CONFIG;
    const shared = withWorkspaceAttachments(
      active,
      {
        ...active,
        attachments: collectWorkspaceAttachments(drafts, workspace, active),
      },
      getAspectRecipe(scope, active.recipeId),
    );
    if (scopeDraft) return scopeDraft.activate(shared, draftView);
    return scope.endsWith(':studio') ? projectStyleCompositionDraft(shared) : shared;
  }, [drafts, scope, workspace, scopeDraft, draftView]);
  const setConfig = useCallback(
    (
      update: ImageGenerationConfig | ((current: ImageGenerationConfig) => ImageGenerationConfig),
    ) => {
      if (!draftsReady) return;
      setDrafts((current) => {
        const active = current[scope] ?? DEFAULT_GENERATION_CONFIG;
        const sharedAttachments = collectWorkspaceAttachments(current, workspace, active);
        const shared = withWorkspaceAttachments(
          active,
          { ...active, attachments: sharedAttachments },
          getAspectRecipe(scope, active.recipeId),
        );
        const currentView = scopeDraft ? scopeDraft.activate(shared, draftView) : shared;
        let updated = typeof update === 'function' ? update(currentView) : update;
        updated = withWorkspaceAttachments(
          currentView,
          updated,
          getAspectRecipe(scope, updated.recipeId),
        );
        const updatedDraft = getRecipeBehavior(updated.recipeId)?.draft;
        if (updatedDraft) updated = updatedDraft.commit(updated);
        if (scope.endsWith(':studio')) updated = projectStyleCompositionDraft(updated);
        return {
          ...shareWorkspaceAttachments(current, workspace, updated.attachments),
          [scope]: updated,
        };
      });
    },
    [scope, setDrafts, draftsReady, workspace, scopeDraft, draftView],
  );
  const setRecipeDraft = useCallback(
    (recipeId: ImageGenerationConfig['recipeId'], value: ImageGenerationConfig) => {
      if (!draftsReady) return;
      setDrafts((current) => {
        const key = `${workspace}:${recipeId === 'styles' ? 'studio' : (recipeId ?? 'studio')}`;
        const restored =
          getRecipeBehavior(recipeId)?.draft?.restore(
            current[key] ?? DEFAULT_GENERATION_CONFIG,
            value,
          ) ?? value;
        return {
          ...shareWorkspaceAttachments(current, workspace, restored.attachments),
          [key]: restored,
        };
      });
    },
    [workspace, setDrafts, draftsReady],
  );
  return [
    config,
    setConfig,
    setRecipeDraft,
    draftsReady,
    { error: draftPersistence.error, retry: draftPersistence.retry },
  ] as const;
}
