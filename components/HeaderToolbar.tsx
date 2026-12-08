import { Button } from '@/components/ui/button';
import React from 'react';
import {
  Sparks,
  BookStack,
  Trash as Trash2,
  HelpCircle as CircleHelp,
  Activity,
  Suitcase as Briefcase,
  Menu as Menu2,
  ChatBubble as MessageSquare,
  Settings,
  Palette,
  MagicWand,
  SunLight as Sun,
  HalfMoon as Moon,
} from 'iconoir-react';
import Tooltip from './Tooltip';
import { wizardTabDropProps } from '../lib/catalogImageDrag';
import * as promptWizardModule from './prompt-wizard/module';
import Logo from './Logo';
import { TopToolbar } from './ui/TopToolbar';
import { DemandMountedGsapDropdown } from './ui/DemandMountedGsapDropdown';
import { resolveRecipeAlias, type RecipeAliasId } from '../lib/recipeAliases';
import type { StudioUsageSummary } from '../lib/studioDiagnostics';
import type { Workspace, RecipeId } from '../types';
import { WorkspaceStrip } from './header/WorkspaceStrip';
import { OPEN_WORKSPACE_SWITCHER } from '../lib/workspaceLifecycle';
import type { StudioCommandCenterProjection } from '../lib/commandCenterProjection';
import { getRecipeShellTitle } from '../lib/recipeShellMetadata';
import type { GenerationProviderId } from '../packages/shared/src';
import { useTheme } from '../hooks/useTheme';
import { useT } from '../lib/i18n';
import { CreateWorkflowPicker } from './create/CreateWorkflowPicker';
import type { AppPageView, StudioSectionView } from '../hooks/useHashRouter';

export interface HeaderToolbarProps {
  isGenerating: boolean;
  workspaces: (Workspace & { imageCount?: number })[];
  activeWorkspaceId: string;
  onSwitchWorkspace: (id: string) => void;
  onAddWorkspace: () => void;
  onDeleteWorkspace: (id: string) => void;
  onRenameWorkspace: (id: string, name: string) => void;
  routeView: AppPageView;
  currentView: StudioSectionView;
  onViewChange: (view: StudioSectionView) => void;
  activeRecipe: RecipeId | null;
  activeRecipeAliasId?: RecipeAliasId | null;
  onCloseRecipe: () => void;
  onOpenDashboard: () => void;
  onOpenOnboarding: () => void;
  onOpenSupport: () => void;
  onOpenChat: () => void;
  onOpenTrash: () => void;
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

const HeaderToolbarFn: React.FC<HeaderToolbarProps> = ({
  isGenerating,
  workspaces,
  activeWorkspaceId,
  onSwitchWorkspace,
  onAddWorkspace,
  onDeleteWorkspace,
  onRenameWorkspace,
  routeView,
  currentView,
  onViewChange,
  activeRecipe,
  activeRecipeAliasId = null,
  onCloseRecipe,
  onOpenOnboarding,
  onOpenSupport,
  onOpenTrash,
  trashCount,
  onToggleDebug,
  onOpenSettings,
  onSelectRecipe,
}) => {
  const { appearance, toggleAppearance } = useTheme();
  const { t } = useT();
  const activeRecipeAlias = resolveRecipeAlias(activeRecipeAliasId);
  const activeRecipeData = activeRecipe
    ? { name: activeRecipeAlias?.title ?? getRecipeShellTitle(activeRecipe) }
    : null;
  const isRecipeView = routeView === 'recipe' && Boolean(activeRecipeData);

  return (
    <TopToolbar className="studio-toolbar-shell studio-bar w-full min-h-10 flex items-center px-2 py-1 z-40 shrink-0">
      <div className="relative z-50 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-1 sm:gap-2">
        <div className="flex min-w-0 flex-nowrap items-center gap-1 sm:gap-1.5 lg:gap-2">
          <Logo isGenerating={isGenerating} />
          <nav
            className="flex min-w-0 items-center gap-0.5 overflow-x-auto sm:gap-1"
            aria-label={t('nav.label')}
          >
            <button
              type="button"
              className="studio-nav-tab studio-control"
              aria-label={t('nav.createOpen')}
              aria-current={currentView === 'recipes' ? 'page' : undefined}
              onClick={() => onViewChange('recipes')}
            >
              <Sparks width={16} height={16} aria-hidden="true" /> {t('nav.create')}
            </button>
            <button
              type="button"
              className="studio-nav-tab studio-control"
              aria-label={t('nav.libraryOpen')}
              aria-current={currentView === 'studio' ? 'page' : undefined}
              onClick={() => onViewChange('studio')}
            >
              <BookStack width={16} height={16} aria-hidden="true" /> {t('nav.library')}
            </button>
            <button
              type="button"
              className="studio-nav-tab studio-control"
              aria-current={currentView === 'styles' ? 'page' : undefined}
              onClick={() => onViewChange('styles')}
            >
              <Palette width={16} height={16} aria-hidden="true" /> {t('nav.styles')}
            </button>
            {promptWizardModule.enabled() ? (
              <button
                type="button"
                className="studio-nav-tab studio-control"
                aria-current={currentView === 'prompt-wizard' ? 'page' : undefined}
                onClick={() => onViewChange('prompt-wizard')}
                {...wizardTabDropProps()}
              >
                <MagicWand width={16} height={16} aria-hidden="true" /> {t('nav.promptWizard')}
              </button>
            ) : null}
          </nav>
        </div>

        <div className="studio-toolbar-workflow flex min-w-0 justify-center">
          {currentView === 'studio' || currentView === 'recipes' ? (
            <CreateWorkflowPicker
              selectedId={
                isRecipeView && activeRecipe !== 'styles'
                  ? (activeRecipeAliasId ?? activeRecipe)
                  : 'default'
              }
              selectedLabel={
                isRecipeView && activeRecipe !== 'styles' && activeRecipeData
                  ? activeRecipeData.name
                  : 'Default'
              }
              onSelectRecipe={onSelectRecipe}
              onSelectDefault={() => {
                if (isRecipeView) onCloseRecipe();
                else if (currentView === 'studio') onViewChange('recipes');
              }}
            />
          ) : null}
        </div>

        <div className="studio-toolbar-actions ml-auto flex shrink-0 items-center justify-end gap-1">
          <Tooltip
            content={appearance === 'light' ? 'Dark appearance' : 'Light appearance'}
            position="bottom"
          >
            <Button
              variant="secondary"
              size="icon"
              type="button"
              onClick={toggleAppearance}
              aria-label={
                appearance === 'light' ? 'Switch to dark appearance' : 'Switch to light appearance'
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
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            onSwitchWorkspace={onSwitchWorkspace}
            onAddWorkspace={onAddWorkspace}
            onDeleteWorkspace={onDeleteWorkspace}
            onRenameWorkspace={onRenameWorkspace}
          />
          <DesktopTools
            onOpenOnboarding={onOpenOnboarding}
            onOpenSupport={onOpenSupport}
            onToggleDebug={onToggleDebug}
            onOpenTrash={onOpenTrash}
          />
          <Tooltip content="Studio settings" position="bottom">
            <Button
              variant="secondary"
              size="icon"
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Studio Settings"
              className="studio-command-surface  studio-hit-target hidden size-8 items-center justify-center rounded sm:flex"
            >
              <Settings width={15} height={15} />
            </Button>
          </Tooltip>
          <MobileCommands
            onOpenSettings={onOpenSettings}
            onToggleDebug={onToggleDebug}
            onOpenTrash={onOpenTrash}
            onOpenOnboarding={onOpenOnboarding}
            onOpenSupport={onOpenSupport}
            trashCount={trashCount}
          />
        </div>
      </div>
    </TopToolbar>
  );
};

export const HeaderToolbar = React.memo(HeaderToolbarFn);

function WorkspaceMenu({
  workspaces,
  activeWorkspaceId,
  onSwitchWorkspace,
  onAddWorkspace,
  onDeleteWorkspace,
  onRenameWorkspace,
}: Pick<
  HeaderToolbarProps,
  | 'workspaces'
  | 'activeWorkspaceId'
  | 'onSwitchWorkspace'
  | 'onAddWorkspace'
  | 'onDeleteWorkspace'
  | 'onRenameWorkspace'
>) {
  const [isWorkspaceOpen, setIsWorkspaceOpen] = React.useState(false);
  const workspaceRef = React.useRef<HTMLDivElement>(null);
  const workspaceButtonRef = React.useRef<HTMLButtonElement>(null);
  const workspaceLabel =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.name || 'Studio';
  React.useEffect(() => {
    const open = () => setIsWorkspaceOpen(true);
    window.addEventListener(OPEN_WORKSPACE_SWITCHER, open);
    return () => window.removeEventListener(OPEN_WORKSPACE_SWITCHER, open);
  }, []);
  return (
    <div ref={workspaceRef} className="relative">
      <Tooltip content="Workspaces" position="bottom">
        <Button
          variant="secondary"
          ref={workspaceButtonRef}
          type="button"
          onClick={() => setIsWorkspaceOpen((isOpen) => !isOpen)}
          aria-label={`Open workspace switcher: ${workspaceLabel}`}
          aria-haspopup="menu"
          aria-expanded={isWorkspaceOpen}
          aria-controls="studio-workspace-menu"
          className="studio-command-surface  studio-hit-target flex h-8 w-auto cursor-pointer items-center justify-center gap-1.5 rounded px-2 transition-[color,background-color,border-color,opacity,transform]"
        >
          <Briefcase width={15} height={15} />
          <span className="hidden text-xs text-[color:var(--wb-muted)] lg:inline">Workspace</span>
          <span className="hidden max-w-28 truncate text-xs font-medium lg:inline">
            {workspaceLabel}
          </span>
        </Button>
      </Tooltip>
      <DemandMountedGsapDropdown
        id="studio-workspace-menu"
        open={isWorkspaceOpen}
        onOpenChange={setIsWorkspaceOpen}
        triggerRef={workspaceButtonRef}
        placement="bottom-right"
        role="menu"
        aria-label="Workspace switcher"
        className="absolute right-0 top-full z-50 mt-1.5 p-1.5"
      >
        <WorkspaceStrip
          layout="compact"
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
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
        />
      </DemandMountedGsapDropdown>
    </div>
  );
}
function DesktopTools({
  onOpenOnboarding,
  onOpenSupport,
  onToggleDebug,
  onOpenTrash,
}: Pick<
  HeaderToolbarProps,
  'onOpenOnboarding' | 'onOpenSupport' | 'onToggleDebug' | 'onOpenTrash'
>) {
  const [isToolsOpen, setIsToolsOpen] = React.useState(false);
  const toolsButtonRef = React.useRef<HTMLButtonElement>(null);
  return (
    <div className="relative hidden sm:block">
      <button
        ref={toolsButtonRef}
        type="button"
        className="studio-nav-tab studio-control"
        aria-label="Open tools"
        aria-haspopup="menu"
        aria-expanded={isToolsOpen}
        aria-controls="studio-tools-menu"
        onClick={() => setIsToolsOpen((isOpen) => !isOpen)}
      >
        Tools
      </button>
      <DemandMountedGsapDropdown
        id="studio-tools-menu"
        open={isToolsOpen}
        onOpenChange={setIsToolsOpen}
        triggerRef={toolsButtonRef}
        portal
        placement="bottom-right"
        role="menu"
        aria-label="Tools"
        className="studio-popover grid w-48 gap-2 p-3"
      >
        <button
          type="button"
          role="menuitem"
          data-dropdown-item
          className="studio-menu-item rounded p-2 text-left"
          onClick={() => {
            setIsToolsOpen(false);
            onOpenOnboarding();
          }}
          aria-label="Open help and setup"
        >
          Help &amp; setup
        </button>
        <button
          type="button"
          role="menuitem"
          data-dropdown-item
          className="studio-menu-item rounded p-2 text-left"
          onClick={() => {
            setIsToolsOpen(false);
            onOpenSupport();
          }}
          aria-label="Support this project"
        >
          Support this project
        </button>
        <button
          type="button"
          role="menuitem"
          data-dropdown-item
          className="studio-menu-item rounded p-2 text-left"
          onClick={() => {
            setIsToolsOpen(false);
            onToggleDebug();
          }}
          aria-label="Open studio activity"
        >
          Activity
        </button>
        <button
          type="button"
          role="menuitem"
          data-dropdown-item
          className="studio-menu-item rounded p-2 text-left"
          onClick={() => {
            setIsToolsOpen(false);
            onOpenTrash();
          }}
          aria-label="Open archived images"
        >
          Archive
        </button>
      </DemandMountedGsapDropdown>
    </div>
  );
}
function MobileCommands({
  onOpenSettings,
  onToggleDebug,
  onOpenTrash,
  onOpenOnboarding,
  onOpenSupport,
  trashCount,
}: Pick<
  HeaderToolbarProps,
  | 'onOpenSettings'
  | 'onToggleDebug'
  | 'onOpenTrash'
  | 'onOpenOnboarding'
  | 'onOpenSupport'
  | 'trashCount'
>) {
  const [isMobileCommandOpen, setIsMobileCommandOpen] = React.useState(false);
  const mobileCommandRef = React.useRef<HTMLDivElement>(null);
  const mobileCommandButtonRef = React.useRef<HTMLButtonElement>(null);
  const runMobileCommand = (action: () => void) => {
    setIsMobileCommandOpen(false);
    action();
  };
  return (
    <div ref={mobileCommandRef} className="relative sm:hidden">
      <Tooltip content="Commands" position="bottom">
        <Button
          variant="secondary"
          size="icon"
          ref={mobileCommandButtonRef}
          type="button"
          onClick={() => setIsMobileCommandOpen((isOpen) => !isOpen)}
          aria-label="Open mobile commands"
          aria-expanded={isMobileCommandOpen}
          aria-haspopup="menu"
          aria-controls="mobile-command-menu"
          className="studio-command-surface  studio-hit-target flex size-10 touch-manipulation items-center justify-center rounded"
        >
          <Menu2 width={15} height={15} />
        </Button>
      </Tooltip>
      <DemandMountedGsapDropdown
        id="mobile-command-menu"
        open={isMobileCommandOpen}
        onOpenChange={setIsMobileCommandOpen}
        triggerRef={mobileCommandButtonRef}
        placement="bottom-right"
        className="fixed left-2 right-2 top-12 z-[60] p-2"
      >
        <div className="mb-2 grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            type="button"
            aria-label="Open Studio Settings"
            data-dropdown-item
            onClick={() => runMobileCommand(onOpenSettings)}
            className=" flex min-h-12 w-full items-center gap-2 px-3 text-left"
          >
            <Settings width={15} height={15} />
            Settings
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-label="Focus generation prompt"
            data-dropdown-item
            onClick={() =>
              runMobileCommand(() =>
                document.querySelector<HTMLTextAreaElement>('[aria-label="Prompt input"]')?.focus(),
              )
            }
            className=" flex min-h-12 w-full items-center gap-2 px-3 text-left"
          >
            <MessageSquare width={15} height={15} />
            Compose
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-label="Open studio activity"
            data-dropdown-item
            onClick={() => runMobileCommand(onToggleDebug)}
            className=" flex min-h-12 w-full items-center gap-2 px-3 text-left"
          >
            <Activity width={15} height={15} />
            Activity
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-label="Open archived images"
            data-dropdown-item
            onClick={() => runMobileCommand(onOpenTrash)}
            className=" relative flex min-h-12 items-center gap-2 px-3 text-left"
          >
            <Trash2 width={15} height={15} />
            Archive
            {trashCount > 0 && (
              <span className="ml-auto rounded-full bg-red-500/20 px-1.5 py-0.5 text-[9px] text-[color:var(--wb-danger)]">
                {trashCount}
              </span>
            )}
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-label="Open help and setup"
            data-dropdown-item
            onClick={() => runMobileCommand(onOpenOnboarding)}
            className=" flex min-h-12 w-full items-center gap-2 px-3 text-left"
          >
            <CircleHelp width={15} height={15} />
            Help
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-label="Support this project"
            data-dropdown-item
            onClick={() => runMobileCommand(onOpenSupport)}
            className=" flex min-h-12 w-full items-center gap-2 px-3 text-left"
          >
            Support
          </Button>
        </div>
      </DemandMountedGsapDropdown>
    </div>
  );
}
