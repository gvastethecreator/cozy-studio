import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import React, { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import {
  IconChevronDown as NavArrowDown,
  IconClockFilled as ClockIcon,
  IconPhotoFilled as MediaImage,
  IconSearchFilled as SearchIcon,
  IconPlus as Plus,
} from '@tabler/icons-react';

import type { RecipeAliasId } from '../../lib/recipeAliases';
import {
  createRecipeDiscoveryProjection,
  extensionDiscoveryEntries,
  groupRecipeDiscoveryEntries,
  isExtensionDiscoveryEntry,
  type WorkflowDiscoveryEntry,
} from '../../lib/recipeDiscoveryProjection';
import { useCodeExtensions } from '../../lib/codeExtensionState';
import { codeExtensionUrl } from '../../services/studio-api/codeExtensions';
import { workflowCardTitle } from '../../lib/workflowCardMeta';
import { useT } from '../../lib/i18n';
import { preloadRecipeComponent } from '../../lib/recipeRouteModules';
import { buildRecipeIntentPreloadPlan } from '../../lib/routePreloadBudget';
import { preloadStudioViewportSurface } from '../../lib/studioViewportRouteSurfaces';
import type { RecipeId } from '../../types';

const RECENT_WORKFLOWS_STORAGE_KEY = 'cozy:recent-workflows';
const MAX_RECENT_WORKFLOWS = 3;

function readRecentWorkflowIds(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_WORKFLOWS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string').slice(0, MAX_RECENT_WORKFLOWS)
      : [];
  } catch {
    return [];
  }
}

function recordRecentWorkflowId(id: string): string[] {
  const next = [id, ...readRecentWorkflowIds().filter((item) => item !== id)].slice(
    0,
    MAX_RECENT_WORKFLOWS,
  );
  try {
    window.localStorage.setItem(RECENT_WORKFLOWS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* Storage quota or private mode is non-fatal. */
  }
  return next;
}

const loadWorkflowCards = () => import('../recipes/RecipeDiscoveryList');
const RecipeDiscoveryList = lazy(() =>
  loadWorkflowCards().then((module) => ({ default: module.RecipeDiscoveryList })),
);

const WorkflowIcon = lazy(() => import('./WorkflowIcon'));
const loadWorkflowOffer = () => import('../extensions/WorkflowOfferDialog');
const WorkflowOfferDialog = lazy(loadWorkflowOffer);

export interface CreateWorkflowPickerProps {
  onSelectRecipe: (id: RecipeId, aliasId?: RecipeAliasId | null) => void;
  onPreviewRecipe?: (id: RecipeId) => void;
  onSelectDefault?: () => void;
  selectedLabel?: string;
  explicitCreate?: boolean;
  selectedId?: string | null;
}

function preloadRecipeIntent(recipeId: RecipeId) {
  const plan = buildRecipeIntentPreloadPlan(recipeId);
  for (const surface of plan.surfaces) {
    void preloadStudioViewportSurface(surface);
  }
  for (const id of plan.recipeIds) {
    void preloadRecipeComponent(id);
  }
}

export const CreateWorkflowPicker: React.FC<CreateWorkflowPickerProps> = ({
  onSelectRecipe,
  onPreviewRecipe,
  onSelectDefault,
  selectedLabel = 'Default',
  explicitCreate = false,
  selectedId,
}) => {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>(() => readRecentWorkflowIds());
  const rootRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const codeExtensions = useCodeExtensions();
  const { language, t } = useT();
  const displayLabel = selectedLabel === 'Default' ? t('create.workflow.default') : selectedLabel;
  const entries = useMemo<WorkflowDiscoveryEntry[]>(
    () => [
      ...createRecipeDiscoveryProjection().entries,
      ...extensionDiscoveryEntries(codeExtensions, language, codeExtensionUrl),
    ],
    [codeExtensions, language],
  );
  const categories = useMemo(() => groupRecipeDiscoveryEntries(entries), [entries]);
  const recentEntries = useMemo(
    () =>
      recentIds
        .map((id) => entries.find((entry) => entry.id === id))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry)),
    [recentIds, entries],
  );
  const activeId =
    selectedId ??
    entries.find((entry) =>
      [entry.title, workflowCardTitle(entry)].some(
        (title) => title.toLowerCase() === selectedLabel.toLowerCase(),
      ),
    )?.id;
  const active = entries.find((entry) => entry.id === activeId);
  const activeExtension = active && isExtensionDiscoveryEntry(active) ? active : null;

  const handlePreviewRecipe = useCallback(
    (recipeId: RecipeId) => {
      preloadRecipeIntent(recipeId);
      onPreviewRecipe?.(recipeId);
    },
    [onPreviewRecipe],
  );

  const closeAndFocus = () => {
    setActiveCategoryId(null);
    setOpen(false);
    setSearchQuery('');
  };

  const handleJumpCategory = (categoryId: string | null) => {
    setActiveCategoryId(categoryId);
    setSearchQuery('');
    if (!categoryId) {
      if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
      return;
    }
    requestAnimationFrame(() => {
      const target = listScrollRef.current?.querySelector<HTMLElement>(
        `[data-workflow-category="${categoryId}"] [role="option"]`,
      );
      target?.scrollIntoView({ block: 'start', behavior: 'auto' });
    });
  };

  return (
    <section className="create-workflow-block is-header" aria-label={t('create.workflow.name')}>
      <div ref={rootRef} className="create-workflow-row">
        <Popover
          open={open}
          onOpenChange={(nextOpen) => {
            setOpen(nextOpen);
            if (!nextOpen) {
              setSearchQuery('');
              setActiveCategoryId(null);
            }
          }}
        >
          <PopoverTrigger
            render={<Button variant="secondary" />}
            type="button"
            data-workflow-accent={
              active && !isExtensionDiscoveryEntry(active) ? active.accentColor : 'purple'
            }
            data-workflow-icon={activeId ?? 'default'}
            aria-label={
              explicitCreate
                ? t('create.workflow.create')
                : t('create.workflow.value', { title: displayLabel })
            }
            aria-haspopup="dialog"
            aria-expanded={Boolean(open)}
            aria-controls="create-workflow-list"
            onPointerEnter={() => void loadWorkflowCards()}
            onFocus={() => void loadWorkflowCards()}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setOpen(true);
              }
            }}
            className="create-workflow-quiet-select"
          >
            <Suspense fallback={<MediaImage width={16} height={16} aria-hidden="true" />}>
              <WorkflowIcon id={activeId ?? 'default'} icon={activeExtension?.icon} />
            </Suspense>
            {explicitCreate ? (
              <span>{t('create.workflow.create')}</span>
            ) : (
              <>
                <span className="text-[color:var(--wb-muted)]">{t('create.workflow.name')}</span>
                <span id="create-workflow-value">{displayLabel}</span>
              </>
            )}
            <NavArrowDown
              width={14}
              height={14}
              className={`create-workflow-chevron${open ? ' is-open' : ''}`}
              aria-hidden="true"
            />
          </PopoverTrigger>

          <PopoverContent
            side="bottom"
            align="center"
            sideOffset={8}
            initialFocus="none"
            aria-label={t('create.workflow.choose')}
            className="custom-scrollbar w-[min(880px,calc(100vw-32px))] max-w-none max-h-[min(640px,calc(100dvh-5rem),var(--available-height,100dvh))] gap-0 overflow-hidden p-0"
          >
            <WorkflowPickerPopoverBody
              onAdd={() => {
                closeAndFocus();
                setAdding(true);
              }}
              searchInputRef={searchInputRef}
              listScrollRef={listScrollRef}
              searchQuery={searchQuery}
              onSearchQueryChange={(next) => {
                setSearchQuery(next);
                setActiveCategoryId(null);
              }}
              recentEntries={recentEntries}
              categories={categories}
              activeCategoryId={activeCategoryId}
              onJumpCategory={handleJumpCategory}
              entries={entries}
              selectedId={selectedLabel === 'Default' ? 'default' : activeId}
              onSelectDefault={() => {
                setRecentIds(recordRecentWorkflowId('default'));
                closeAndFocus();
                onSelectDefault?.();
              }}
              onSelectRecipe={(id, aliasId) => {
                const targetId = aliasId ?? id;
                if (targetId) setRecentIds(recordRecentWorkflowId(targetId));
                closeAndFocus();
                onSelectRecipe(id, aliasId);
              }}
              onSelectRecent={(entry) => {
                setRecentIds(recordRecentWorkflowId(entry.id));
                closeAndFocus();
                onSelectRecipe(entry.targetRecipeId, entry.routeAliasId);
              }}
              onPreviewRecipe={handlePreviewRecipe}
              onCloseAndFocus={closeAndFocus}
            />
          </PopoverContent>
        </Popover>
        {adding && (
          <Suspense fallback={null}>
            <WorkflowOfferDialog
              onClose={() => {
                setAdding(false);
                rootRef.current
                  ?.querySelector<HTMLButtonElement>('[data-workflow-icon]')
                  ?.focus({ preventScroll: true });
              }}
            />
          </Suspense>
        )}
      </div>
    </section>
  );
};

function handleWorkflowListboxKeyDown(
  event: React.KeyboardEvent<HTMLDivElement>,
  searchQuery: string,
  searchInputRef: React.RefObject<HTMLInputElement | null>,
  closeAndFocus: () => void,
) {
  const options = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=option]'),
  );
  if (options.length === 0) return;
  const index = options.indexOf(document.activeElement as HTMLButtonElement);
  const last = options.length - 1;
  let next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? last
        : event.key === 'ArrowDown' || event.key === 'ArrowRight'
          ? (index + 1) % options.length
          : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
            ? (index - 1 + options.length) % options.length
            : null;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const current = options[index]?.getBoundingClientRect();
    if (current?.height) {
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const rows = options
        .map((option, optionIndex) => ({
          index: optionIndex,
          rect: option.getBoundingClientRect(),
        }))
        .filter(({ rect }) => direction * (rect.top - current.top) > 1);
      rows.sort(
        (a, b) =>
          direction * (a.rect.top - b.rect.top) ||
          Math.abs(a.rect.left - current.left) - Math.abs(b.rect.left - current.left),
      );
      next = rows[0]?.index ?? index;
    }
  }
  if (event.key === '/' && !searchQuery) {
    event.preventDefault();
    searchInputRef.current?.focus();
    return;
  }
  if (next !== null) {
    event.preventDefault();
    options[next]?.focus();
  }
  if (event.key === 'Tab' && !event.shiftKey) closeAndFocus();
}

function WorkflowPickerPopoverBody({
  onAdd,
  searchInputRef,
  listScrollRef,
  searchQuery,
  onSearchQueryChange,
  recentEntries,
  categories,
  activeCategoryId,
  onJumpCategory,
  entries,
  selectedId,
  onSelectDefault,
  onSelectRecipe,
  onSelectRecent,
  onPreviewRecipe,
  onCloseAndFocus,
}: {
  onAdd: () => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  listScrollRef: React.RefObject<HTMLDivElement | null>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  recentEntries: WorkflowDiscoveryEntry[];
  categories: ReturnType<typeof groupRecipeDiscoveryEntries<WorkflowDiscoveryEntry>>;
  activeCategoryId: string | null;
  onJumpCategory: (categoryId: string | null) => void;
  entries: WorkflowDiscoveryEntry[];
  selectedId: string | undefined;
  onSelectDefault: () => void;
  onSelectRecipe: CreateWorkflowPickerProps['onSelectRecipe'];
  onSelectRecent: (entry: WorkflowDiscoveryEntry) => void;
  onPreviewRecipe: (recipeId: RecipeId) => void;
  onCloseAndFocus: () => void;
}) {
  const { t } = useT();
  return (
    <>
      <div className="flex flex-col gap-2 border-b border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-(--space-3)">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex min-w-[min(11rem,100%)] flex-1 items-center">
            <SearchIcon
              width={14}
              height={14}
              className="pointer-events-none absolute left-2.5 text-[color:var(--wb-muted)]"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(event) => onSearchQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  listScrollRef.current
                    ?.querySelector<HTMLButtonElement>('[role="option"]')
                    ?.focus();
                } else if (event.key === 'Escape' && searchQuery) {
                  event.preventDefault();
                  event.stopPropagation();
                  onSearchQueryChange('');
                }
              }}
              placeholder={t('create.workflow.search')}
              aria-label={t('create.workflow.search')}
              className="h-9 w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] pl-8 pr-2.5 text-sm text-[color:var(--wb-ink)] placeholder:text-[color:var(--wb-muted)]"
            />
          </label>

          <Button
            type="button"
            aria-haspopup="dialog"
            className="min-h-9"
            onFocus={() => void loadWorkflowOffer()}
            onPointerEnter={() => void loadWorkflowOffer()}
            onClick={onAdd}
          >
            <Plus width={15} height={15} aria-hidden="true" />
            {t('workflows.offer.title')}
          </Button>

          {recentEntries.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label={t('create.workflow.recent')}
            >
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[color:var(--wb-muted)]">
                <ClockIcon width={12} height={12} aria-hidden="true" />
                {t('create.workflow.recent')}
              </span>
              {recentEntries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectRecent(entry)}
                  className="create-workflow-recent"
                >
                  {workflowCardTitle(entry)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <nav
          aria-label={t('create.workflow.categories')}
          className="create-workflow-nav custom-scrollbar hidden w-44 shrink-0 flex-col gap-1 overflow-y-auto overscroll-contain border-r border-[color:var(--wb-line)] p-(--space-2) sm:flex"
        >
          {[{ id: null, label: t('create.workflow.all') }, ...categories].map((group) => (
            <button
              key={group.id ?? 'all'}
              type="button"
              aria-current={activeCategoryId === group.id ? 'true' : undefined}
              onClick={() => onJumpCategory(group.id)}
            >
              {group.id ? t(`create.workflow.group.${group.id}`) : group.label}
            </button>
          ))}
        </nav>

        <div
          ref={listScrollRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 custom-scrollbar"
        >
          <div
            id="create-workflow-list"
            role="listbox"
            aria-label={t('create.workflow.list')}
            className="create-workflow-options-shell"
            onKeyDown={(event) =>
              handleWorkflowListboxKeyDown(event, searchQuery, searchInputRef, onCloseAndFocus)
            }
          >
            <Suspense
              fallback={
                <p role="status" className="create-popover-note">
                  {t('create.workflow.loading')}
                </p>
              }
            >
              <RecipeDiscoveryList
                entries={entries}
                selectedId={selectedId}
                searchQuery={searchQuery}
                onSelectDefault={onSelectDefault}
                density="compact"
                onSelectRecipe={onSelectRecipe}
                onPreviewRecipe={onPreviewRecipe}
              />
            </Suspense>
          </div>
        </div>
      </div>
      <div className="create-popover-note mt-0 px-3.5 py-2">{t('create.workflow.keys')}</div>
    </>
  );
}
