import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import React, { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import {
  IconChevronDown as NavArrowDown,
  IconPhotoFilled as MediaImage,
} from '@tabler/icons-react';

import type { RecipeAliasId } from '../../lib/recipeAliases';
import { createRecipeDiscoveryProjection } from '../../lib/recipeDiscoveryProjection';
import { preloadRecipeComponent } from '../../lib/recipeRouteModules';
import { buildRecipeIntentPreloadPlan } from '../../lib/routePreloadBudget';
import { preloadStudioViewportSurface } from '../../lib/studioViewportRouteSurfaces';
import type { RecipeId } from '../../types';
import Tooltip from '../StudioTooltip';

const loadWorkflowCards = () => import('../recipes/RecipeDiscoveryList');
const RecipeDiscoveryList = lazy(() =>
  loadWorkflowCards().then((module) => ({ default: module.RecipeDiscoveryList })),
);

const WorkflowIcon = lazy(() => import('./WorkflowIcon'));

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
  const rootRef = useRef<HTMLDivElement>(null);
  const recipeDiscovery = useMemo(() => createRecipeDiscoveryProjection(), []);
  const activeId =
    selectedId ??
    recipeDiscovery.entries.find(
      (entry) => entry.title.toLowerCase() === selectedLabel.toLowerCase(),
    )?.id;
  const active = recipeDiscovery.entries.find((entry) => entry.id === activeId);

  const handlePreviewRecipe = useCallback(
    (recipeId: RecipeId) => {
      preloadRecipeIntent(recipeId);
      onPreviewRecipe?.(recipeId);
    },
    [onPreviewRecipe],
  );

  const closeAndFocus = () => setOpen(false);

  return (
    <section className="create-workflow-block is-header" aria-label="Workflow">
      <div ref={rootRef} className="create-workflow-row">
        <Dialog open={open} onOpenChange={setOpen}>
          <Tooltip
            content={explicitCreate ? 'Create with workflow…' : 'Workflow'}
            position="bottom"
          >
            <DialogTrigger
              render={<Button variant="secondary" />}
              type="button"
              data-workflow-accent={active?.accentColor ?? 'purple'}
              data-workflow-icon={activeId ?? 'default'}
              aria-label={explicitCreate ? 'Create with workflow…' : `Workflow: ${selectedLabel}`}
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
              className="create-workflow-quiet-select "
            >
              <Suspense fallback={<MediaImage width={16} height={16} aria-hidden="true" />}>
                <WorkflowIcon id={activeId ?? 'default'} />
              </Suspense>
              {explicitCreate ? (
                <span>Create with workflow…</span>
              ) : (
                <>
                  <span className="text-[color:var(--wb-muted)]">Workflow</span>
                  <span id="create-workflow-value">{selectedLabel}</span>
                </>
              )}
              <NavArrowDown
                width={14}
                height={14}
                className={`create-workflow-chevron${open ? ' is-open' : ''}`}
                aria-hidden="true"
              />
            </DialogTrigger>
          </Tooltip>
          <DialogContent
            showCloseButton={false}
            initialFocus="none"
            aria-label="Choose a workflow"
            className="top-[max(3rem,calc(var(--control-height)+var(--space-4)))] bottom-auto mt-0 max-h-[calc(100dvh-5rem)] w-[min(940px,calc(100vw-2rem))] max-w-none sm:max-w-none gap-0 p-[18px] overflow-y-auto custom-scrollbar"
          >
            <div
              id="create-workflow-list"
              role="listbox"
              aria-label="Workflows"
              className="create-workflow-options-shell"
              onKeyDown={(event) => {
                const options = Array.from(
                  event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=option]'),
                );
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
                if (next !== null) {
                  event.preventDefault();
                  options[next]?.focus();
                }
                if (event.key === 'Tab') closeAndFocus();
              }}
            >
              <div className="create-workflow-popover-heading">
                <strong>Choose a workflow</strong>
                <span>A starting point for your next idea.</span>
              </div>
              <Suspense fallback={<p className="create-popover-note">Loading workflows…</p>}>
                <RecipeDiscoveryList
                  entries={recipeDiscovery.entries}
                  selectedId={selectedLabel === 'Default' ? 'default' : activeId}
                  onSelectDefault={() => {
                    closeAndFocus();
                    onSelectDefault?.();
                  }}
                  density="compact"
                  onSelectRecipe={(id, aliasId) => {
                    closeAndFocus();
                    onSelectRecipe(id, aliasId);
                  }}
                  onPreviewRecipe={handlePreviewRecipe}
                />
              </Suspense>
              <div className="create-popover-note">
                Arrow keys to explore · Enter to select · Esc to close
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </section>
  );
};
