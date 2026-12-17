import { Button } from '@/components/ui/button';
import React from 'react';
import {
  IconBriefcaseFilled as Briefcase,
  IconLayoutGridFilled as AllWorkspacesIcon,
  IconSunFilled as Sun,
  IconMoonFilled as Moon,
} from '@tabler/icons-react';
import Tooltip from './StudioTooltip';
import { TopToolbar } from './ui/TopToolbar';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from './ui/sheet';
import type { RecipeAliasId } from '../lib/recipeAliases';
import type { StudioUsageSummary } from '../lib/studioDiagnostics';
import type { RecipeId } from '../types';
import type { WorkspaceWithThumbs } from '../lib/workspaceCatalogProjection';
import { WorkspaceStrip } from './header/WorkspaceStrip';
import { OPEN_WORKSPACE_SWITCHER } from '../lib/workspaceLifecycle';
import type { StudioCommandCenterProjection } from '../lib/commandCenterProjection';
import { getRecipeShellTitle } from '../lib/recipeShellMetadata';
import type { GenerationProviderId, WorkspaceAccent } from '../packages/shared/src';
import { WorkspaceMark } from './workspaces/WorkspaceMark';
import { useTheme } from '../hooks/useTheme';
import { getLanguage, useT } from '../lib/i18n';
import { BetaBadge } from '@/components/ui/BetaBadge';
import {
  BETA_EXTENSION_IDS,
  extensionViewId,
  isExtensionView,
  useCodeExtensions,
} from '../lib/codeExtensionState';
import { CreateWorkflowPicker } from './create/CreateWorkflowPicker';
import type { AppPageView, StudioSectionView } from '../hooks/useHashRouter';
import * as promptWizardModule from './prompt-wizard/module';
import { toggleWizardChatPanel, useWizardChatPanel } from './prompt-wizard/chatPanelState';

export interface HeaderToolbarProps {
  isGenerating: boolean;
  workspaces: WorkspaceWithThumbs[];
  activeWorkspaceId: string;
  isAllWorkspaces?: boolean;
  onSelectAllWorkspaces?: () => void;
  onSwitchWorkspace: (id: string) => void;
  onAddWorkspace: () => void;
  onDeleteWorkspace: (id: string) => void;
  onRenameWorkspace: (id: string, name: string) => void;
  onUpdateWorkspaceAppearance?: (
    id: string,
    patch: { accent?: WorkspaceAccent | null; emoji?: string | null },
  ) => void;
  onReorderWorkspaces: (ids: readonly string[]) => Promise<void>;
  routeView: AppPageView;
  currentView: StudioSectionView;
  onViewChange: (view: StudioSectionView) => void;
  activeRecipe: RecipeId | null;
  activeRecipeAliasId?: RecipeAliasId | null;
  onCloseRecipe: () => void;
  onOpenDashboard: () => void;
  onOpenOnboarding: () => void;
  onOpenSupport: () => void;
  /** Opens Create's prompt and focuses it (the Compose action). */
  onOpenChat: () => void;
  onOpenTrash: () => void;
  isTrashOpen?: boolean;
  trashCount: number;
  onToggleDebug: () => void;
  usage: StudioUsageSummary;
  commandCenter: StudioCommandCenterProjection;
  isQueueOpen: boolean;
  onToggleQueue: () => void;
  onOpenSettings: () => void;
  onSelectProvider: (providerId: GenerationProviderId) => Promise<void>;
  isProviderSaving: boolean;
  onSelectRecipe: (id: RecipeId, aliasId?: RecipeAliasId | null) => void;
}

export interface WorkspaceSheetState {
  workspaceOpen: boolean;
  setWorkspaceOpen: (open: boolean) => void;
}

const HeaderToolbarFn: React.FC<HeaderToolbarProps & WorkspaceSheetState> = ({
  workspaceOpen,
  setWorkspaceOpen,
  workspaces,
  activeWorkspaceId,
  isAllWorkspaces = false,
  onSelectAllWorkspaces,
  onSwitchWorkspace,
  onAddWorkspace,
  onDeleteWorkspace,
  onRenameWorkspace,
  onUpdateWorkspaceAppearance,
  onReorderWorkspaces,
  routeView,
  currentView,
  isTrashOpen = false,
  activeRecipe,
  activeRecipeAliasId = null,
  onCloseRecipe,
  onSelectRecipe,
}) => {
  const { appearance, toggleAppearance } = useTheme();
  const { t } = useT();
  const codeExtensions = useCodeExtensions();
  const extensionFor = (view: StudioSectionView) => {
    if (!isExtensionView(view)) return null;
    return codeExtensions.find((item) => extensionViewId(item.id) === view) ?? null;
  };
  const extensionTitle = (view: StudioSectionView) => {
    const extension = extensionFor(view);
    return extension ? (extension.rail?.labels[getLanguage()] ?? extension.title) : null;
  };
  const betaInTitle =
    currentView === 'prompt-wizard' || BETA_EXTENSION_IDS.has(extensionFor(currentView)?.id ?? '');
  const activeRecipeData = activeRecipe
    ? { name: getRecipeShellTitle(activeRecipe, activeRecipeAliasId) }
    : null;
  const isRecipeView = routeView === 'recipe' && Boolean(activeRecipeData);

  return (
    <TopToolbar className="studio-toolbar-shell studio-bar w-full min-h-10 flex items-center px-3 py-1.5 z-40 shrink-0">
      <div className="studio-context-header relative z-50 flex w-full items-center gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="min-w-0 truncate text-base font-semibold">
            {currentView === 'studio'
              ? isTrashOpen
                ? t('nav.trash')
                : t('nav.library')
              : currentView === 'recipes'
                ? t('nav.create')
                : currentView === 'styles'
                  ? t('nav.styles')
                  : currentView === 'jobs'
                    ? t('nav.jobs')
                    : (extensionTitle(currentView) ?? t('nav.promptWizard'))}
          </h1>
          {betaInTitle ? <BetaBadge /> : null}
        </div>
        <div className="studio-toolbar-workflow flex min-w-0 justify-center">
          {currentView === 'studio' || currentView === 'recipes' ? (
            <CreateWorkflowPicker
              explicitCreate={currentView === 'studio'}
              selectedId={
                isRecipeView && activeRecipe !== 'styles'
                  ? (activeRecipeAliasId ?? activeRecipe)
                  : 'default'
              }
              selectedLabel={
                isRecipeView && activeRecipe !== 'styles' && activeRecipeData
                  ? activeRecipeData.name
                  : t('create.workflow.default')
              }
              onSelectRecipe={onSelectRecipe}
              onSelectDefault={() => {
                if (isRecipeView || currentView === 'studio') onCloseRecipe();
              }}
            />
          ) : null}
        </div>

        <div className="studio-toolbar-actions ml-auto flex shrink-0 items-center justify-end gap-1">
          {promptWizardModule.enabled() ? <WizardChatButton /> : null}
          <Tooltip
            content={
              appearance === 'light' ? t('nav.appearance.showDark') : t('nav.appearance.showLight')
            }
            position="bottom"
          >
            <Button
              variant="secondary"
              size="icon"
              type="button"
              onClick={toggleAppearance}
              aria-label={
                appearance === 'light'
                  ? t('nav.appearance.switchDark')
                  : t('nav.appearance.switchLight')
              }
              className="studio-command-surface  studio-hit-target flex size-8 items-center justify-center rounded"
            >
              {appearance === 'light' ? (
                <Moon width={15} height={15} />
              ) : (
                <Sun width={15} height={15} />
              )}
            </Button>
          </Tooltip>
          <WorkspaceMenu
            workspaceOpen={workspaceOpen}
            setWorkspaceOpen={setWorkspaceOpen}
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            isAllWorkspaces={isAllWorkspaces}
            onSelectAllWorkspaces={onSelectAllWorkspaces}
            onSwitchWorkspace={onSwitchWorkspace}
            onAddWorkspace={onAddWorkspace}
            onDeleteWorkspace={onDeleteWorkspace}
            onRenameWorkspace={onRenameWorkspace}
            onUpdateWorkspaceAppearance={onUpdateWorkspaceAppearance}
            onReorderWorkspaces={onReorderWorkspaces}
          />
        </div>
      </div>
    </TopToolbar>
  );
};

export const HeaderToolbar = React.memo(HeaderToolbarFn);

/** Opens the Wizard Chat dock. Shown only while the Prompt Wizard module is on. */
function WizardChatButton() {
  const { t } = useT();
  const { open } = useWizardChatPanel();
  return (
    <Tooltip content={t('nav.wizardChatHint')} position="bottom">
      <Button
        variant="secondary"
        size="icon"
        type="button"
        onClick={toggleWizardChatPanel}
        aria-label={t('nav.wizardChat')}
        aria-pressed={open}
        className="studio-command-surface studio-hit-target flex size-8 items-center justify-center rounded"
      >
        <promptWizardModule.WizardHatIcon width={16} height={16} filled={open} />
      </Button>
    </Tooltip>
  );
}

function WorkspaceMenu({
  workspaceOpen: isWorkspaceOpen,
  setWorkspaceOpen: setIsWorkspaceOpen,
  workspaces,
  activeWorkspaceId,
  isAllWorkspaces = false,
  onSelectAllWorkspaces,
  onSwitchWorkspace,
  onAddWorkspace,
  onDeleteWorkspace,
  onRenameWorkspace,
  onUpdateWorkspaceAppearance,
  onReorderWorkspaces,
}: Pick<
  HeaderToolbarProps,
  | 'workspaces'
  | 'activeWorkspaceId'
  | 'isAllWorkspaces'
  | 'onSelectAllWorkspaces'
  | 'onSwitchWorkspace'
  | 'onAddWorkspace'
  | 'onDeleteWorkspace'
  | 'onRenameWorkspace'
  | 'onUpdateWorkspaceAppearance'
  | 'onReorderWorkspaces'
> &
  WorkspaceSheetState) {
  const { t } = useT();
  const openerRef = React.useRef<HTMLElement | null>(null);
  const openWorkspace = React.useCallback(() => {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setIsWorkspaceOpen(true);
  }, [setIsWorkspaceOpen]);
  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  const workspaceLabel = isAllWorkspaces
    ? t('workspaces.all')
    : activeWorkspace?.name || t('settings.workspaces.defaultName');
  React.useEffect(() => {
    const open = () => openWorkspace();
    window.addEventListener(OPEN_WORKSPACE_SWITCHER, open);
    return () => window.removeEventListener(OPEN_WORKSPACE_SWITCHER, open);
  }, [openWorkspace]);
  return (
    <div className="relative">
      <Tooltip content={t('workspaces.title')} position="bottom">
        <Button
          variant="secondary"
          type="button"
          onClick={openWorkspace}
          aria-label={t('workspaces.openSwitcher', { name: workspaceLabel })}
          aria-haspopup="dialog"
          aria-expanded={isWorkspaceOpen}
          aria-controls="studio-workspace-sheet"
          className="studio-command-surface  studio-hit-target flex h-8 w-auto cursor-pointer items-center justify-center gap-1.5 rounded px-2 transition-[color,background-color,border-color,opacity,transform]"
        >
          {isAllWorkspaces ? (
            <AllWorkspacesIcon width={15} height={15} />
          ) : (
            <Briefcase width={15} height={15} />
          )}
          <span className="hidden text-xs text-[color:var(--wb-muted)] lg:inline">
            {t('workspaces.trigger')}
          </span>
          {!isAllWorkspaces ? (
            <WorkspaceMark
              accent={activeWorkspace?.accent}
              emoji={activeWorkspace?.emoji}
              size="xs"
              className="hidden lg:inline-flex"
            />
          ) : null}
          <span className="hidden max-w-28 truncate text-xs font-medium lg:inline">
            {workspaceLabel}
          </span>
        </Button>
      </Tooltip>
      <Sheet open={isWorkspaceOpen} onOpenChange={(open) => setIsWorkspaceOpen(open)} side="right">
        <SheetContent
          id="studio-workspace-sheet"
          className="studio-workspace-sheet"
          backdropBlur={false}
          motion={{ duration: 170, fastDuration: 130, ease: [0.16, 1, 0.3, 1] }}
          finalFocus={() => openerRef.current}
        >
          <SheetHeader>
            <SheetTitle>
              {t('workspaces.title')}
              <span className="workspace-sheet-count">{workspaces.length}</span>
            </SheetTitle>
            <SheetDescription className="sr-only">{t('workspaces.description')}</SheetDescription>
          </SheetHeader>
          <WorkspaceStrip
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            isAllWorkspaces={isAllWorkspaces}
            onSelectAllWorkspaces={
              onSelectAllWorkspaces
                ? () => {
                    onSelectAllWorkspaces();
                    setIsWorkspaceOpen(false);
                  }
                : undefined
            }
            onSwitchWorkspace={(id) => {
              onSwitchWorkspace(id);
              setIsWorkspaceOpen(false);
            }}
            onAddWorkspace={() => {
              onAddWorkspace();
              setIsWorkspaceOpen(false);
            }}
            onDeleteWorkspace={onDeleteWorkspace}
            onRenameWorkspace={onRenameWorkspace}
            onUpdateWorkspaceAppearance={onUpdateWorkspaceAppearance}
            onReorderWorkspaces={onReorderWorkspaces}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}
