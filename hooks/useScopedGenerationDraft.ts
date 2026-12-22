import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { AspectRatio, ImageGenerationConfig } from '../types';
import { DEFAULT_GENERATION_CONFIG, RATIO_MAP } from '../constants';
import useIndexedDBStorage from './useIndexedDBStorage';
import { useDraftInputRegistration } from './useDraftInputRegistration';
import { t } from '../lib/i18n';
import { changeRecentStyles } from '../services/studio-api/workspaces';
import { workspaceStyleRefKey } from '../packages/shared/src/workspaceContracts';
import {
  projectStyleCompositionDraft,
  readSelectedStyleDraft,
} from '../components/recipes/styleCompositionDraft';
import { getRecipeDraft, getRecipeComposerLayout } from '../lib/recipeModules';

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

// A workflow can reject a gateway model, but opening it must not change the choice.
function workspaceDraft(
  drafts: Record<string, ImageGenerationConfig>,
  scope: string,
  workspace: string,
) {
  const active = drafts[scope] ?? DEFAULT_GENERATION_CONFIG;
  if (active.neonModel) return active;
  const model = Object.entries(drafts).find(
    ([key, value]) => key.startsWith(`${workspace}:`) && value.neonModel,
  )?.[1].neonModel;
  return model ? { ...active, neonModel: model } : active;
}
function shareWorkspaceAttachments(
  drafts: Record<string, ImageGenerationConfig>,
  workspace: string,
  attachments: ImageGenerationConfig['attachments'],
  neonModel?: string,
) {
  return Object.fromEntries(
    Object.entries(drafts).map(([key, draft]) => [
      key,
      key.startsWith(`${workspace}:`)
        ? withWorkspaceAttachments(draft, {
            ...draft,
            attachments,
            ...(neonModel && { neonModel }),
          })
        : draft,
    ]),
  );
}

export function useScopedGenerationDraft(
  scope: string,
  prepare: (config: ImageGenerationConfig) => ImageGenerationConfig,
  /** The workflow view to open, such as the one an alias names. */
  draftView?: string,
  notify?: (message: string) => void,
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
  // Compare committed drafts, not renders of the picker. Hydrating or switching workspaces
  // establishes a baseline without recording the existing selection.
  const studioDraft = drafts[`${workspace}:studio`];
  const previous = useRef<{ workspace: string; keys: Set<string> } | null>(null);
  useEffect(() => {
    if (!draftsReady) return;
    const styles = readSelectedStyleDraft(studioDraft?.recipeParams)
      .filter((slot) => slot.enabled !== false)
      .map((slot) => ({ packId: slot.packId, presetId: slot.preset.id }));
    const prior = previous.current;
    previous.current = { workspace, keys: new Set(styles.map(workspaceStyleRefKey)) };
    if (prior?.workspace !== workspace) return;
    const added = styles.filter((ref) => !prior.keys.has(workspaceStyleRefKey(ref)));
    if (added.length)
      void changeRecentStyles(workspace, added.reverse()).catch(() => {
        notify?.(t('recentStyles.saveError'));
      });
  }, [draftsReady, studioDraft, workspace, notify]);
  const scopeDraft = getRecipeDraft(getScopeRecipe(scope));
  const config = useMemo(() => {
    const active = workspaceDraft(drafts, scope, workspace);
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
        const active = workspaceDraft(current, scope, workspace);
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
        const updatedDraft = getRecipeDraft(updated.recipeId);
        if (updatedDraft) updated = updatedDraft.commit(updated);
        if (scope.endsWith(':studio')) updated = projectStyleCompositionDraft(updated);
        return {
          ...shareWorkspaceAttachments(current, workspace, updated.attachments, updated.neonModel),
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
          getRecipeDraft(recipeId)?.restore(current[key] ?? DEFAULT_GENERATION_CONFIG, value) ??
          value;
        return {
          ...shareWorkspaceAttachments(
            current,
            workspace,
            restored.attachments,
            restored.neonModel,
          ),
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
