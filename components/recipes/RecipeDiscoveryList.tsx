import React from 'react';
import { IconArrowRight as ArrowRight } from '@tabler/icons-react';
import { resolveWorkflowAlias, type RecipeAliasId } from '../../lib/recipeAliases';

import { RECIPE_CARD_IMAGES } from '../../lib/recipeCardCatalog';
import { isPreferredWorkflow } from '../../packages/shared/src/workflowCatalog';
import { WorkflowCardArt, WorkflowCardDescription } from '../create/WorkflowCardArt';
import { useT } from '../../lib/i18n';
import {
  useWorkflowCards,
  workflowCardDescription,
  workflowCardTitle,
} from '../../lib/workflowCardMeta';
import {
  groupRecipeDiscoveryEntries,
  isExtensionDiscoveryEntry,
  type WorkflowDiscoveryEntry,
} from '../../lib/recipeDiscoveryProjection';
import type { RecipeId } from '../../types';
import WorkflowIcon from '../create/WorkflowIcon';

export interface RecipeDiscoveryListProps {
  entries?: WorkflowDiscoveryEntry[];
  density?: 'page' | 'compact';
  selectedId?: string;
  searchQuery?: string;
  onSelectRecipe: (id: RecipeId, aliasId?: RecipeAliasId | null) => void;
  onPreviewRecipe: (id: RecipeId) => void;
  onSelectDefault?: () => void;
}

export const RecipeDiscoveryList: React.FC<RecipeDiscoveryListProps> = ({
  entries,
  density = 'page',
  selectedId,
  searchQuery = '',
  onSelectRecipe,
  onPreviewRecipe,
  onSelectDefault,
}) => {
  const { t } = useT();
  const cards = useWorkflowCards(entries);
  const isCompact = density === 'compact';
  const listRef = React.useRef<HTMLDivElement>(null);
  const didInitialFocusRef = React.useRef(false);
  React.useEffect(() => {
    if (!isCompact || didInitialFocusRef.current) return;
    didInitialFocusRef.current = true;
    listRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
  }, [isCompact, selectedId]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const baseGroups = groupRecipeDiscoveryEntries(cards, Boolean(onSelectDefault));
  const showDefault =
    Boolean(onSelectDefault) &&
    (!normalizedQuery ||
      'default'.includes(normalizedQuery) ||
      t('create.workflow.default').toLowerCase().includes(normalizedQuery) ||
      workflowCardDescription('default').toLowerCase().includes(normalizedQuery));

  const groups = normalizedQuery
    ? baseGroups
        .map((group) => ({
          ...group,
          entries: group.entries.filter((recipe) => {
            return (
              recipe.id.toLowerCase().includes(normalizedQuery) ||
              resolveWorkflowAlias(recipe.routeAliasId)?.hashSegments.some((segment) =>
                segment.toLowerCase().includes(normalizedQuery),
              ) ||
              recipe.title.toLowerCase().includes(normalizedQuery) ||
              workflowCardTitle(recipe).toLowerCase().includes(normalizedQuery) ||
              t(`create.workflow.group.${group.id}`).toLowerCase().includes(normalizedQuery) ||
              desc.toLowerCase().includes(normalizedQuery) ||
              (group.label ?? '').toLowerCase().includes(normalizedQuery)
            );
          }),
        }))
        .filter((group) => group.entries.length > 0 || (group.id === 'create' && showDefault))
    : baseGroups;

  if (groups.length === 0) {
    return (
      <div ref={listRef} className="py-8 text-center text-xs text-[color:var(--wb-muted)]">
        {t('create.workflow.noMatch', { query: searchQuery.trim() })}
      </div>
    );
  }

  return (
    <div ref={listRef} className={isCompact ? 'create-workflow-options' : 'grid gap-2'}>
      {groups.map((group) => (
        <div
          key={group.id}
          data-workflow-category={group.id}
          className={isCompact ? 'create-workflow-card-group' : 'grid min-w-0 gap-2'}
          role={group.label ? 'group' : undefined}
          aria-label={t(`create.workflow.group.${group.id}`)}
        >
          {group.label && (
            <div
              className={
                isCompact
                  ? 'create-popover-title'
                  : 'mt-4 mb-2 text-xs font-semibold text-[color:var(--wb-muted)]'
              }
            >
              {t(`create.workflow.group.${group.id}`)}
            </div>
          )}
          {group.id === 'create' && showDefault && (
            <button
              type="button"
              role={isCompact ? 'option' : undefined}
              aria-label={t('create.workflow.default')}
              aria-selected={isCompact ? !selectedId || selectedId === 'default' : undefined}
              tabIndex={isCompact ? -1 : undefined}
              data-tooltip={isCompact ? workflowCardDescription('default') : undefined}
              className={isCompact ? 'create-workflow-option' : 'studio-control text-left'}
              onClick={onSelectDefault}
            >
              {isCompact && <WorkflowCardArt id="default" />}
              <span className="create-workflow-option-text">
                <strong>{t('create.workflow.default')}</strong>
                {!isCompact && (
                  <small className="block">
                    <WorkflowCardDescription id="default" />
                  </small>
                )}
              </span>
            </button>
          )}
          {group.entries.map((recipe) => {
            const extension = isExtensionDiscoveryEntry(recipe) ? recipe : null;
            const builtIn = isExtensionDiscoveryEntry(recipe) ? null : recipe;
            const image = builtIn
              ? RECIPE_CARD_IMAGES[builtIn.cardImageKey]
              : extension?.cardUrl
                ? { src: extension.cardUrl, srcSet: undefined }
                : null;
            const cardId = builtIn && isPreferredWorkflow(builtIn.id) ? builtIn.id : null;
            // Extension titles come as written in their manifest.
            const title = workflowCardTitle(recipe);
            const description = cardId ? workflowCardDescription(cardId) : recipe.description;
            const preview = builtIn ? () => onPreviewRecipe(builtIn.targetRecipeId) : undefined;
            return (
              <button
                key={recipe.id}
                type="button"
                role={isCompact ? 'option' : undefined}
                aria-selected={isCompact ? recipe.id === selectedId : undefined}
                tabIndex={isCompact ? -1 : undefined}
                aria-label={t('create.workflow.openItem', { title: title.toLowerCase() })}
                data-tooltip-title={title}
                data-tooltip={isCompact ? description : undefined}
                onClick={() => onSelectRecipe(recipe.targetRecipeId, recipe.routeAliasId)}
                onFocus={preview}
                onPointerEnter={preview}
                className={
                  isCompact
                    ? 'create-workflow-option'
                    : 'flex min-w-0 items-center gap-3 rounded-xl bg-white/[0.035] p-2 text-left transition-colors hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-accent-400'
                }
              >
                {isCompact && cardId ? (
                  <WorkflowCardArt id={cardId} />
                ) : extension && !image ? (
                  <span
                    className={
                      isCompact
                        ? 'create-workflow-card-art is-icon'
                        : 'grid size-12 shrink-0 place-items-center rounded-lg bg-[color:var(--wb-panel)]'
                    }
                    aria-hidden="true"
                  >
                    <WorkflowIcon id={extension.id} icon={extension.icon} />
                  </span>
                ) : isCompact && extension?.cardUrl ? (
                  <img
                    className="create-workflow-card-art"
                    src={extension.cardUrl}
                    width={640}
                    height={480}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  image && (
                    <img
                      src={image.src}
                      srcSet={image.srcSet}
                      sizes="48px"
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-12 shrink-0 rounded-lg object-cover"
                    />
                  )
                )}
                <span className={isCompact ? 'create-workflow-option-text' : 'min-w-0 flex-1'}>
                  <strong>{title}</strong>
                  {!isCompact && (
                    <small className="mt-0.5 block text-xs text-[color:var(--wb-muted)]">
                      {description}
                    </small>
                  )}
                </span>
                {!isCompact && (
                  <ArrowRight
                    width={16}
                    height={16}
                    className="shrink-0 text-[color:var(--wb-muted)]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
};
