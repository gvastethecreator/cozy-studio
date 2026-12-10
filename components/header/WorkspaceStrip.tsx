import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { INSTALLED_STYLE_PACK_SUMMARIES } from '../../lib/installedStylePacks';
import { useAnimationEngine } from '../../lib/animation';
import { listCatalogTags, listCatalogCollections } from '../../services/studio-api/catalog';
import {
  IconChevronUp as NavArrowUp,
  IconChevronDown as NavArrowDown,
  IconLayoutGridFilled as ViewGrid,
  IconListDetailsFilled as ListSelect,
  IconGripVertical as Drag,
  IconClockFilled as Clock,
  IconDatabaseFilled as Database,
  IconDotsVertical as DotsVertical,
  IconFolderFilled as Folder,
  IconPhotoFilled as Photo,
  IconPlus as Plus,
  IconPaletteFilled as Palette,
  IconSparkles as Sparkles,
  IconTrashFilled as Trash2,
} from '@tabler/icons-react';
import { requestWizardOrganizerWorkspace } from '../../lib/catalogImageDrag';
import { isWorkflowModuleEnabled } from '../../lib/workflowModuleState';
import React from 'react';
import type { WorkspaceAccent } from '../../packages/shared/src/workspaceContracts';
import { isDefaultWorkspace } from '../../lib/workspaceLifecycle';
import type { Workspace } from '../../types';
import Tooltip from '../StudioTooltip';
import { Popover, PopoverContent } from '../ui/popover';
import { Menu, MenuContent, MenuItem } from '../ui/menu';
import { formatBytes, formatDate, formatNumber, useT } from '../../lib/i18n';
import { WorkspaceMark } from '../workspaces/WorkspaceMark';
import { WorkspaceAppearancePicker } from '../workspaces/WorkspaceAppearancePicker';

interface WorkspaceStripWorkspace extends Workspace {
  lastImage?: string;
  recentThumbnails?: string[];
  imageCount?: number;
  totalFileSizeBytes?: number;
  knownFileSizeCount?: number;
  locationPath?: string;
  firstImageCreatedAt?: string;
  latestImageCreatedAt?: string;
}

interface WorkspaceStripProps {
  workspaces: WorkspaceStripWorkspace[];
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
  layout?: 'desktop' | 'compact';
}

const WORKSPACE_GRADIENTS = [
  'from-rose-500/50 to-orange-500/50',
  'from-violet-600/50 to-indigo-600/50',
  'from-cyan-500/50 to-blue-600/50',
  'from-emerald-500/50 to-teal-600/50',
  'from-fuchsia-600/50 to-purple-600/50',
  'from-amber-500/50 to-orange-600/50',
  'from-blue-500 to-indigo-500/50',
  'from-pink-500/50 to-rose-500/50',
  'from-lime-500/50 to-green-600/50',
  'from-sky-500/50 to-cyan-500/50',
];

const getWorkspaceGradient = (index: number) => {
  const stride = 3;
  const safeIndex = (index * stride) % WORKSPACE_GRADIENTS.length;
  return WORKSPACE_GRADIENTS[safeIndex];
};

const getWorkspaceLabel = (workspace: Workspace, index: number) => {
  if (workspace.name) return workspace.name.slice(0, 2).toUpperCase();
  const letterIndex = index % 26;
  return String.fromCharCode(65 + letterIndex);
};

const getWorkspaceDisplayName = (workspace: Workspace, label: string) =>
  workspace.name || `Workspace ${label}`;

const formatWorkspaceImageCount = (count: number | undefined) => {
  return formatNumber(count ?? 0);
};

const formatWorkspaceStorage = (
  totalFileSizeBytes: number | undefined,
  knownFileSizeCount: number | undefined,
) => {
  if (!knownFileSizeCount) return 'Unknown';

  return formatBytes(totalFileSizeBytes ?? 0);
};

const WORKSPACE_METADATA_TTL_MS = 15_000;
const workspaceMetadataCache = new Map<
  string,
  { id: string; tags: string[]; collections: string[]; ts: number }
>();

const formatWorkspaceDate = (value: string | number | undefined) => {
  if (!value) return 'None';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';

  return formatDate(date, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const getWorkspaceLocationLabel = (filePath: string | undefined) => {
  if (!filePath) return 'No catalog files yet';

  const normalized = filePath.replaceAll('\\', '/');
  const lastSeparatorIndex = normalized.lastIndexOf('/');
  return lastSeparatorIndex > 0 ? normalized.slice(0, lastSeparatorIndex) : normalized;
};

export function WorkspaceStrip({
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
  layout = 'desktop',
}: WorkspaceStripProps) {
  const {
    editingWorkspaceId,
    contextMenuWorkspaceId,
    editingName,
    contextMenuPoint,
    contextMenuTriggerRef,
    setWorkspaceUi,
    setEditingName,
    openContextMenu,
    handleRenameSubmit,
  } = useWorkspaceMenus(onRenameWorkspace);
  const isCompact = layout === 'compact';
  // Rendered under a memoized header: subscribe so dates and sizes follow the language.
  const { t } = useT();
  const [filter, setFilter] = React.useState('');
  const [view, setView] = useLocalStorage<'list' | 'grid'>('cozy-studio-workspaces-view', 'list');
  const [quickFilter, setQuickFilter] = React.useState<
    'all' | 'images' | 'empty' | 'styles' | 'recent'
  >('all');
  const [selectedPreviewId, setPreviewId] = React.useState<string | null>(null);
  const previewId = selectedPreviewId ?? activeWorkspaceId;
  const dragIdRef = React.useRef<string | null>(null);
  const [savingOrder, setSavingOrder] = React.useState(false);
  const { reduceMotion, animationEngine } = useAnimationEngine();
  const move = async (id: string, targetId: string) => {
    if (savingOrder || id === targetId) return;
    const ids = workspaces.map((workspace) => workspace.id);
    const index = ids.indexOf(targetId);
    if (index < 0 || !ids.includes(id)) return;
    ids.splice(ids.indexOf(id), 1);
    ids.splice(index, 0, id);
    setSavingOrder(true);
    try {
      await onReorderWorkspaces(ids);
    } catch {
      /* Workspace context reports API failures. */
    } finally {
      setSavingOrder(false);
    }
  };
  const filterRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (!isCompact) return;
    // The switcher opens in a dropdown; type at once to find a workspace.
    const frame = requestAnimationFrame(() => filterRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [isCompact]);
  const query = filter.trim().toLocaleLowerCase();
  const visible = React.useMemo(() => {
    const recentCutoffMs = Date.now() - 7 * 86400000;
    return workspaces.filter(
      (workspace, index) =>
        (!query ||
          getWorkspaceDisplayName(workspace, getWorkspaceLabel(workspace, index))
            .toLocaleLowerCase()
            .includes(query)) &&
        (quickFilter === 'all' ||
          (quickFilter === 'images' && (workspace.imageCount ?? 0) > 0) ||
          (quickFilter === 'empty' && !workspace.imageCount) ||
          (quickFilter === 'styles' && Boolean(workspace.styleScope?.length)) ||
          (quickFilter === 'recent' &&
            Math.max(
              Date.parse(workspace.latestImageCreatedAt ?? '') || 0,
              Date.parse(workspace.updatedAt ?? '') || 0,
            ) >= recentCutoffMs)),
    );
  }, [workspaces, query, quickFilter]);
  const firstMatch = visible[0];
  const preview = visible.find((workspace) => workspace.id === previewId) ?? firstMatch;

  return (
    <div
      className="workspace-sheet-layout"
      data-empty={isCompact && !preview}
      data-animation-engine={animationEngine}
      data-reduced-motion={reduceMotion}
    >
      {isCompact && preview && (
        <div className="workspace-preview-frame">
          <WorkspacePreview workspace={preview} reduced={reduceMotion} />
        </div>
      )}
      <div
        className={`vt-workspace-list gap-1 px-1 ${isCompact ? 'workspace-panel-list' : 'hidden max-w-[44vw] items-center overflow-x-auto py-0.5 no-scrollbar md:flex xl:max-w-[52vw]'}`}
      >
        {isCompact ? (
          <div className="workspace-panel-toolbar">
            <div className="workspace-search-row">
              <Input
                ref={filterRef}
                type="search"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || !firstMatch) return;
                  event.preventDefault();
                  onSwitchWorkspace(firstMatch.id);
                }}
                aria-label={t('workspaces.filterLabel')}
                placeholder={t('workspaces.filterPlaceholder')}
                className="h-11 w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2.5 text-[15px] text-[color:var(--wb-ink)] placeholder:text-[color:var(--wb-muted)]"
              />
              <div className="workspace-view-toolbar">
                <Button
                  variant="ghost"
                  aria-label="List view"
                  data-tooltip="List view"
                  size="icon"
                  aria-pressed={view === 'list'}
                  onClick={() => setView('list')}
                >
                  <ListSelect aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  aria-label="Grid view"
                  data-tooltip="Grid view"
                  size="icon"
                  aria-pressed={view === 'grid'}
                  onClick={() => setView('grid')}
                >
                  <ViewGrid aria-hidden="true" />
                </Button>
              </div>
            </div>
            <div className="workspace-filter-toolbar" aria-label="Quick filters">
              {(['all', 'images', 'empty', 'styles', 'recent'] as const).map((value) => (
                <Button
                  key={value}
                  variant="ghost"
                  size="sm"
                  aria-pressed={quickFilter === value}
                  aria-label={
                    {
                      all: 'All',
                      images: 'Has images',
                      empty: 'Empty',
                      styles: 'Linked styles',
                      recent: 'Recent activity',
                    }[value]
                  }
                  onClick={() => setQuickFilter(value)}
                >
                  {
                    {
                      all: 'All',
                      images: 'Images',
                      empty: 'Empty',
                      styles: 'Styles',
                      recent: 'Recent',
                    }[value]
                  }
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        <div className={isCompact ? 'workspace-list-scroll custom-scrollbar' : undefined}>
          {isCompact && !firstMatch ? (
            <div className="workspace-no-match">
              <Folder width={32} height={32} aria-hidden="true" />
              <p role="status">{t('workspaces.noMatch')}</p>
              <Button
                variant="secondary"
                onClick={() => {
                  setFilter('');
                  setQuickFilter('all');
                  filterRef.current?.focus({ preventScroll: true });
                }}
              >
                Clear search and filters
              </Button>
            </div>
          ) : (
            <div className="workspace-card-layout" data-view={view}>
              {isCompact && onSelectAllWorkspaces && !query && quickFilter === 'all' ? (
                <div
                  data-workspace-card="@all"
                  className="workspace-organized-card relative group flex shrink-0 items-center gap-1 w-full min-w-0"
                >
                  <div className="workspace-card-footer">
                    <Button
                      variant="ghost"
                      type="button"
                      aria-current={isAllWorkspaces ? 'page' : undefined}
                      aria-label="All workspaces"
                      onClick={() => {
                        setWorkspaceUi({ editingWorkspaceId: null, contextMenuWorkspaceId: null });
                        onSelectAllWorkspaces();
                      }}
                      className={`studio-command-surface studio-hit-target min-h-10 w-full min-w-0 max-w-none rounded-[var(--wb-radius)] border transition-[color,background-color,border-color,opacity,transform,box-shadow] relative flex items-center gap-2 overflow-hidden px-1.5 pr-2 text-left cursor-pointer ${
                        isAllWorkspaces
                          ? 'border-[color:var(--border)] bg-accent-tint text-[color:var(--wb-ink)] shadow-[0_0_18px_rgba(var(--accent-500),0.12)]'
                          : 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-muted)] opacity-75 hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)] hover:opacity-100'
                      }`}
                    >
                      <ViewGrid width={16} height={16} className="shrink-0" aria-hidden="true" />
                      <span className="workspace-card-name min-w-0 flex-1 text-[length:var(--wbp-label)] tracking-normal">
                        All workspaces
                      </span>
                      <span
                        aria-label={`${workspaces.reduce((total, w) => total + (w.imageCount ?? 0), 0)} images`}
                        className={`shrink-0 rounded-[var(--wb-radius)] px-1.5 py-0.5 text-[length:var(--wbp-label)] font-semibold tabular-nums ${
                          isAllWorkspaces
                            ? 'bg-accent-tint text-[color:var(--wb-ink)]'
                            : 'bg-[color:var(--wb-well)] text-[color:var(--wb-muted)]'
                        }`}
                      >
                        {formatWorkspaceImageCount(
                          workspaces.reduce((total, w) => total + (w.imageCount ?? 0), 0),
                        )}
                      </span>
                    </Button>
                  </div>
                </div>
              ) : null}
              {visible.map((workspace) => {
                const index = workspaces.indexOf(workspace);
                const label = getWorkspaceLabel(workspace, index);
                const gradientClass = getWorkspaceGradient(index);
                const isActive = !isAllWorkspaces && activeWorkspaceId === workspace.id;
                const workspaceName = getWorkspaceDisplayName(workspace, label);
                const imageCount = workspace.imageCount ?? 0;
                const formattedImageCount = formatWorkspaceImageCount(imageCount);
                const canDeleteWorkspace =
                  workspaces.length > 1 && !isDefaultWorkspace(workspace.id);
                const workspaceLocation = getWorkspaceLocationLabel(workspace.locationPath);
                const storageLabel = formatWorkspaceStorage(
                  workspace.totalFileSizeBytes,
                  workspace.knownFileSizeCount,
                );
                const updatedLabel = formatWorkspaceDate(
                  workspace.latestImageCreatedAt ?? workspace.createdAt,
                );
                const createdLabel = formatWorkspaceDate(
                  workspace.firstImageCreatedAt ?? workspace.createdAt,
                );
                const tooltipContent = `${workspaceName} - ${formattedImageCount} images - updated ${updatedLabel}`;
                const workspaceButtonClassName = `studio-command-surface studio-hit-target min-h-10 ${isCompact ? 'w-full min-w-0 max-w-none' : 'min-w-[8.5rem] max-w-[11rem]'} rounded-[var(--wb-radius)] border transition-[color,background-color,border-color,opacity,transform,box-shadow] relative flex items-center gap-2 overflow-hidden px-1.5 pr-2 text-left cursor-pointer ${
                  isActive
                    ? 'border-[color:var(--border)] bg-accent-tint text-[color:var(--wb-ink)] shadow-[0_0_18px_rgba(var(--accent-500),0.12)]'
                    : 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-muted)] opacity-75 hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)] hover:opacity-100'
                }`;

                return (
                  <div
                    key={workspace.id}
                    data-workspace-card={workspace.id}
                    data-ws-accent={workspace.accent ?? undefined}
                    onPointerEnter={() => setPreviewId(workspace.id)}
                    onFocusCapture={() => setPreviewId(workspace.id)}
                    onDragOver={(event) => {
                      if (dragIdRef.current) {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                      }
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (dragIdRef.current) void move(dragIdRef.current, workspace.id);
                      dragIdRef.current = null;
                    }}
                    className={`workspace-organized-card relative group flex shrink-0 items-center gap-1 ${isCompact ? 'w-full min-w-0' : ''}`}
                  >
                    <div className="workspace-card-footer">
                      <Tooltip
                        content={tooltipContent}
                        className={isCompact ? 'min-w-0 flex-1' : ''}
                        contentClassName={contextMenuWorkspaceId === workspace.id ? 'hidden' : ''}
                        position="bottom"
                      >
                        <Button
                          variant="ghost"
                          type="button"
                          aria-current={isActive ? 'page' : undefined}
                          aria-expanded={contextMenuWorkspaceId === workspace.id ? true : undefined}
                          aria-haspopup="menu"
                          aria-label={
                            isActive
                              ? `Rename workspace ${workspaceName}`
                              : `Switch to workspace ${workspaceName}`
                          }
                          onClick={() => {
                            if (isActive) {
                              setWorkspaceUi({
                                editingWorkspaceId: workspace.id,
                                contextMenuWorkspaceId: null,
                              });
                              setEditingName(workspaceName);
                            } else {
                              setWorkspaceUi({
                                editingWorkspaceId: null,
                                contextMenuWorkspaceId: null,
                              });
                              onSwitchWorkspace(workspace.id);
                            }
                          }}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            openContextMenu(workspace.id, event.currentTarget, {
                              x: event.clientX,
                              y: event.clientY,
                            });
                          }}
                          onKeyDown={(event) => {
                            if (
                              event.key === 'ContextMenu' ||
                              (event.shiftKey && event.key === 'F10')
                            ) {
                              event.preventDefault();
                              openContextMenu(workspace.id, event.currentTarget);
                            }
                          }}
                          className={workspaceButtonClassName}
                        >
                          {!isCompact && (
                            <span className="workspace-original-avatar size-6 shrink-0 overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]">
                              {workspace.lastImage ? (
                                <img
                                  src={workspace.lastImage}
                                  className="size-full object-cover"
                                  alt=""
                                  width={24}
                                  height={24}
                                  loading="lazy"
                                  decoding="async"
                                />
                              ) : (
                                <span
                                  className={`flex size-full items-center justify-center bg-linear-to-br ${gradientClass}`}
                                >
                                  <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)] drop-shadow-md">
                                    {workspace.emoji || label}
                                  </span>
                                </span>
                              )}
                            </span>
                          )}
                          <WorkspaceMark
                            accent={workspace.accent}
                            emoji={workspace.emoji}
                            size="md"
                          />
                          <span className="workspace-card-name min-w-0 flex-1 text-[length:var(--wbp-label)] tracking-normal">
                            {workspaceName}
                          </span>
                          <span
                            aria-label={`${imageCount} images`}
                            className={`shrink-0 rounded-[var(--wb-radius)] px-1.5 py-0.5 text-[length:var(--wbp-label)] font-semibold tabular-nums ${
                              isActive
                                ? 'bg-accent-tint text-[color:var(--wb-ink)]'
                                : 'bg-[color:var(--wb-well)] text-[color:var(--wb-muted)]'
                            }`}
                          >
                            {formattedImageCount}
                          </span>
                        </Button>
                      </Tooltip>
                      <Tooltip
                        content="Workspace menu"
                        className="shrink-0"
                        contentClassName={contextMenuWorkspaceId === workspace.id ? 'hidden' : ''}
                        position="bottom"
                      >
                        <Button
                          variant="ghost"
                          type="button"
                          aria-label={`Open workspace menu for ${workspaceName}`}
                          aria-expanded={contextMenuWorkspaceId === workspace.id ? true : undefined}
                          aria-haspopup="menu"
                          onClick={(event) => {
                            event.stopPropagation();
                            if (contextMenuWorkspaceId === workspace.id) {
                              setWorkspaceUi({
                                editingWorkspaceId: null,
                                contextMenuWorkspaceId: null,
                              });
                              return;
                            }
                            openContextMenu(workspace.id, event.currentTarget);
                          }}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            openContextMenu(workspace.id, event.currentTarget, {
                              x: event.clientX,
                              y: event.clientY,
                            });
                          }}
                          className={`studio-command-surface studio-hit-target flex size-10 cursor-pointer items-center justify-center rounded-[var(--wb-radius)] border transition-[color,background-color,border-color,opacity] ${
                            contextMenuWorkspaceId === workspace.id
                              ? 'border-[color:var(--border)] bg-accent-tint text-accent-100'
                              : 'border-[color:var(--wb-line)] bg-white/[0.035] text-[color:var(--wb-muted)] opacity-75 hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)] hover:opacity-100'
                          }`}
                        >
                          <DotsVertical width={15} height={15} />
                        </Button>
                      </Tooltip>
                    </div>
                    <div className="workspace-recent-thumbnails" aria-label="Latest images">
                      {(workspace.recentThumbnails ?? []).slice(0, 3).map((src, i) => (
                        <img key={src + i} src={src} alt="" loading="lazy" decoding="async" />
                      ))}
                      {!workspace.recentThumbnails?.length && (
                        <span>{imageCount ? 'No thumbnails available' : 'No images yet'}</span>
                      )}
                    </div>
                    <div className="workspace-order-controls">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Drag to reorder ${workspaceName}`}
                        draggable={!savingOrder}
                        onDragStart={(event) => {
                          dragIdRef.current = workspace.id;
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', workspace.id);
                        }}
                        onDragEnd={() => {
                          dragIdRef.current = null;
                        }}
                      >
                        <Drag />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Move ${workspaceName} up`}
                        disabled={savingOrder || visible.indexOf(workspace) === 0}
                        onClick={() =>
                          void move(workspace.id, visible[visible.indexOf(workspace) - 1].id)
                        }
                      >
                        <NavArrowUp />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Move ${workspaceName} down`}
                        disabled={savingOrder || visible.indexOf(workspace) === visible.length - 1}
                        onClick={() =>
                          void move(workspace.id, visible[visible.indexOf(workspace) + 1].id)
                        }
                      >
                        <NavArrowDown />
                      </Button>
                    </div>
                    <WorkspaceRename
                      open={editingWorkspaceId === workspace.id}
                      workspace={workspace}
                      editingName={editingName}
                      setEditingName={setEditingName}
                      onSubmit={handleRenameSubmit}
                      onUpdateAppearance={onUpdateWorkspaceAppearance}
                      onClose={() =>
                        setWorkspaceUi((prev) => ({ ...prev, editingWorkspaceId: null }))
                      }
                    />
                    <Menu
                      context
                      modal={false}
                      open={contextMenuWorkspaceId === workspace.id}
                      onOpenChange={(open) => {
                        if (!open)
                          setWorkspaceUi((prev) => ({ ...prev, contextMenuWorkspaceId: null }));
                      }}
                    >
                      <MenuContent
                        anchor={
                          contextMenuPoint
                            ? {
                                getBoundingClientRect: () =>
                                  new DOMRect(contextMenuPoint.x, contextMenuPoint.y, 0, 0),
                              }
                            : (contextMenuTriggerRef.current ?? undefined)
                        }
                        finalFocus={() => contextMenuTriggerRef.current}
                        sideOffset={6}
                        side="bottom"
                        align="start"
                        aria-label={`Workspace actions for ${workspaceName}`}
                        className="max-h-[min(80vh,420px)] w-80 overflow-y-auto rounded-[var(--wb-radius)] p-2"
                      >
                        <WorkspaceInformation
                          workspace={workspace}
                          workspaceName={workspaceName}
                          formattedImageCount={formattedImageCount}
                          workspaceLocation={workspaceLocation}
                          storageLabel={storageLabel}
                          updatedLabel={updatedLabel}
                          createdLabel={createdLabel}
                        />
                        {onUpdateWorkspaceAppearance ? (
                          <MenuItem
                            onClick={(event) => {
                              event.stopPropagation();
                              setEditingName(workspaceName);
                              setWorkspaceUi({
                                editingWorkspaceId: workspace.id,
                                contextMenuWorkspaceId: null,
                              });
                            }}
                            className="flex w-full items-center gap-2 rounded-[var(--wb-radius)] px-2 py-1.5 text-left text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
                          >
                            <Palette width={13} height={13} />
                            <span>Customize color & emoji</span>
                          </MenuItem>
                        ) : null}
                        {isWorkflowModuleEnabled('prompt-wizard') ? (
                          <MenuItem
                            onClick={(event) => {
                              event.stopPropagation();
                              setWorkspaceUi((prev) => ({ ...prev, contextMenuWorkspaceId: null }));
                              requestWizardOrganizerWorkspace(workspace.id);
                            }}
                            className="flex w-full items-center gap-2 rounded-[var(--wb-radius)] px-2 py-1.5 text-left text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
                          >
                            <Sparkles width={13} height={13} />
                            <span>{t('library.organize.withOrganizer')}</span>
                          </MenuItem>
                        ) : null}
                        <MenuItem
                          variant="destructive"
                          disabled={!canDeleteWorkspace}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (!canDeleteWorkspace) return;
                            setWorkspaceUi((prev) => ({ ...prev, contextMenuWorkspaceId: null }));
                            onDeleteWorkspace(workspace.id);
                          }}
                          className="flex w-full items-center gap-2 rounded-[var(--wb-radius)] px-2 py-1.5 text-left text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-danger)] transition-colors hover:bg-red-500/10 hover:text-[color:var(--wb-danger)] disabled:cursor-not-allowed disabled:text-[color:var(--wb-danger)] disabled:hover:bg-transparent"
                        >
                          <Trash2 width={13} height={13} />
                          <span>{canDeleteWorkspace ? 'Delete workspace' : 'Default locked'}</span>
                        </MenuItem>
                      </MenuContent>
                    </Menu>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <Tooltip content="Create workspace" position="bottom">
          <Button
            variant="ghost"
            type="button"
            onClick={() => {
              setWorkspaceUi((prev) => ({ ...prev, contextMenuWorkspaceId: null }));
              onAddWorkspace();
            }}
            aria-label="Create workspace"
            className={`studio-command-surface studio-hit-target flex size-10 cursor-pointer items-center justify-center rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] text-[color:var(--wb-dim)] transition-[color,background-color,border-color,opacity,transform] hover:bg-accent-500/20 hover:text-[color:var(--wb-ink)] ${isCompact ? 'w-full' : ''}`}
          >
            <Plus width={16} height={16} /> Create workspace
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

const WorkspacePreview = React.memo(function WorkspacePreview({
  workspace,
  reduced,
}: {
  workspace?: WorkspaceStripWorkspace;
  reduced: boolean;
}) {
  const [metadata, setMetadata] = React.useState<{
    id: string;
    tags: string[];
    collections: string[];
    error?: boolean;
  } | null>(() => {
    if (!workspace) return null;
    const cached = workspaceMetadataCache.get(workspace.id);
    return cached && Date.now() - cached.ts < WORKSPACE_METADATA_TTL_MS ? cached : null;
  });
  React.useEffect(() => {
    if (!workspace) return;
    const cached = workspaceMetadataCache.get(workspace.id);
    if (cached && Date.now() - cached.ts < WORKSPACE_METADATA_TTL_MS) {
      setMetadata(cached);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void Promise.all([listCatalogTags(workspace.id), listCatalogCollections(workspace.id)])
        .then(([tags, collections]) => {
          const entry = {
            id: workspace.id,
            tags: tags
              .slice()
              .sort((a, b) => (b.imageCount ?? 0) - (a.imageCount ?? 0))
              .slice(0, 8)
              .map((tag) => tag.name),
            collections: collections.slice(0, 8).map((collection) => collection.name),
            ts: Date.now(),
          };
          if (workspaceMetadataCache.size > 48) {
            const firstKey = workspaceMetadataCache.keys().next().value;
            if (firstKey) workspaceMetadataCache.delete(firstKey);
          }
          workspaceMetadataCache.set(workspace.id, entry);
          if (active) setMetadata(entry);
        })
        .catch(() => {
          if (active) setMetadata({ id: workspace.id, tags: [], collections: [], error: true });
        });
    }, 55);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [workspace?.id]);
  if (!workspace) return <section className="workspace-preview">No matching workspace.</section>;
  const details = metadata?.id === workspace.id ? metadata : null;
  return (
    <section
      className="workspace-preview"
      data-reduced-motion={reduced}
      aria-label="Workspace preview"
      data-workspace-preview={workspace.id}
    >
      <h2>
        <span className="inline-flex items-center gap-2">
          <WorkspaceMark accent={workspace.accent} emoji={workspace.emoji} size="md" />
          <span>{workspace.name ?? 'Default'}</span>
        </span>
      </h2>
      <p>
        {workspace.imageCount ?? 0} images · Last activity{' '}
        {formatWorkspaceDate(
          Math.max(
            Date.parse(workspace.latestImageCreatedAt ?? '') || 0,
            Date.parse(workspace.updatedAt ?? '') || 0,
            workspace.createdAt,
          ),
        )}
      </p>
      {workspace.recentThumbnails?.length ? (
        <div className="workspace-preview-mosaic">
          {workspace.recentThumbnails.map((src, i) => (
            <img key={src + i} src={src} alt="" loading="lazy" decoding="async" />
          ))}
        </div>
      ) : (
        <div className="workspace-preview-empty">
          <Photo width={38} height={38} />
          <strong>{workspace.imageCount ? 'No thumbnails available' : 'No images yet'}</strong>
          <span>
            {workspace.imageCount
              ? 'The original images are not loaded into this preview.'
              : 'Images created or imported into this workspace will appear here.'}
          </span>
        </div>
      )}
      <dl className="workspace-preview-details">
        <div>
          <dt>Project styles</dt>
          <dd>
            {workspace.styleScope
              ?.map((ref) =>
                [
                  INSTALLED_STYLE_PACK_SUMMARIES.find((pack) => pack.id === ref.packId)?.name ??
                    ref.packId,
                  ref.category,
                  ref.presetId,
                ]
                  .filter(Boolean)
                  .join(' / '),
              )
              .join(', ') || 'None linked'}
          </dd>
        </div>
        <div>
          <dt>Top tags</dt>
          <dd>
            {details?.error
              ? 'Unavailable'
              : details
                ? details.tags
                    .filter(
                      (tag) =>
                        !/^(source-[a-f0-9]{8,}|pack_\d+|sp\d+-\d+|external-output-source|imported reference|unknown-provider)$/i.test(
                          tag.trim(),
                        ),
                    )
                    .slice(0, 6)
                    .join(', ') || 'None'
                : 'Loading…'}
          </dd>
        </div>
        <div>
          <dt>Collections</dt>
          <dd>
            {details?.error
              ? 'Unavailable'
              : details
                ? details.collections.join(', ') || 'None'
                : 'Loading…'}
          </dd>
        </div>
        <div>
          <dt>Storage</dt>
          <dd>
            {workspace.imageCount
              ? formatWorkspaceStorage(workspace.totalFileSizeBytes, workspace.knownFileSizeCount)
              : formatBytes(0)}
          </dd>
        </div>
      </dl>
    </section>
  );
});

function WorkspaceInformation({
  workspace,
  workspaceName,
  formattedImageCount,
  workspaceLocation,
  storageLabel,
  updatedLabel,
  createdLabel,
}: {
  workspace: WorkspaceStripProps['workspaces'][number];
  workspaceName: string;
  formattedImageCount: string;
  workspaceLocation: string;
  storageLabel: string;
  updatedLabel: string;
  createdLabel: string;
}) {
  return (
    <>
      {' '}
      <div className="border-b border-[color:var(--wb-line)] pb-2">
        <div className="truncate text-[11px] font-semibold tracking-normal text-[color:var(--wb-ink)]">
          {workspaceName}
        </div>
        <div className="mt-1 truncate text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)]">
          {workspace.id}
        </div>
      </div>
      <div className="space-y-1 py-2 text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)]">
        <div className="flex items-start gap-2 rounded-[var(--wb-radius)] bg-white/[0.025] px-2 py-1.5">
          <Folder width={13} height={13} className="mt-0.5 shrink-0 text-[color:var(--wb-muted)]" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold tracking-normal text-[color:var(--wb-muted)]">
              Location
            </div>
            <div className="truncate text-[color:var(--wb-ink)]" data-tooltip={workspaceLocation}>
              {workspaceLocation}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1">
          <div className="rounded-[var(--wb-radius)] bg-white/[0.025] px-2 py-1.5">
            <div className="flex items-center gap-1.5 font-semibold tracking-normal text-[color:var(--wb-muted)]">
              <Photo width={12} height={12} />
              Images
            </div>
            <div className="mt-1 text-[color:var(--wb-ink)] tabular-nums">
              {formattedImageCount}
            </div>
          </div>
          <div className="rounded-[var(--wb-radius)] bg-white/[0.025] px-2 py-1.5">
            <div className="flex items-center gap-1.5 font-semibold tracking-normal text-[color:var(--wb-muted)]">
              <Database width={12} height={12} />
              Storage
            </div>
            <div className="mt-1 truncate text-[color:var(--wb-ink)]">{storageLabel}</div>
          </div>
          <div className="rounded-[var(--wb-radius)] bg-white/[0.025] px-2 py-1.5">
            <div className="flex items-center gap-1.5 font-semibold tracking-normal text-[color:var(--wb-muted)]">
              <Clock width={12} height={12} />
              Updated
            </div>
            <div className="mt-1 text-[color:var(--wb-ink)]">{updatedLabel}</div>
          </div>
          <div className="rounded-[var(--wb-radius)] bg-white/[0.025] px-2 py-1.5">
            <div className="font-semibold tracking-normal text-[color:var(--wb-muted)]">
              Created
            </div>
            <div className="mt-1 text-[color:var(--wb-ink)]">{createdLabel}</div>
          </div>
        </div>
      </div>
    </>
  );
}

function WorkspaceRename({
  workspace,
  open,
  editingName,
  setEditingName,
  onSubmit,
  onUpdateAppearance,
  onClose,
}: {
  workspace: WorkspaceStripWorkspace;
  open: boolean;
  editingName: string;
  setEditingName: (name: string) => void;
  onSubmit: (id: string) => void;
  onUpdateAppearance?: (
    id: string,
    patch: { accent?: WorkspaceAccent | null; emoji?: string | null },
  ) => void;
  onClose: () => void;
}) {
  const anchor = () =>
    document.querySelector<HTMLElement>(
      `[data-workspace-card="${CSS.escape(workspace.id)}"] button[aria-haspopup="menu"]`,
    );
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <PopoverContent
        anchor={anchor() ?? undefined}
        finalFocus={anchor}
        initialFocus="input"
        side="bottom"
        align="center"
        aria-label="Customize workspace"
        className="w-72 p-3"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Input
              value={editingName}
              onChange={(event) => setEditingName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') onSubmit(workspace.id);
              }}
              aria-label="Rename workspace"
              className="h-9 min-w-0 flex-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 text-xs text-[color:var(--wb-ink)] focus-visible:outline-focus-ring"
              placeholder="Workspace name"
            />
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => onSubmit(workspace.id)}
              className="h-9 shrink-0 px-2.5 text-xs"
            >
              Save
            </Button>
          </div>
          {onUpdateAppearance ? (
            <WorkspaceAppearancePicker
              accent={workspace.accent}
              emoji={workspace.emoji}
              onChange={(patch) => onUpdateAppearance(workspace.id, patch)}
            />
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function useWorkspaceMenus(onRenameWorkspace: WorkspaceStripProps['onRenameWorkspace']) {
  const [workspaceUi, setWorkspaceUi] = React.useState<{
    editingWorkspaceId: string | null;
    contextMenuWorkspaceId: string | null;
  }>({
    editingWorkspaceId: null,
    contextMenuWorkspaceId: null,
  });
  const { editingWorkspaceId, contextMenuWorkspaceId } = workspaceUi;
  const [editingName, setEditingName] = React.useState('');
  const [contextMenuPoint, setContextMenuPoint] = React.useState<{ x: number; y: number } | null>(
    null,
  );
  const contextMenuTriggerRef = React.useRef<HTMLElement | null>(null);

  const openContextMenu = React.useCallback(
    (workspaceId: string, trigger: HTMLElement, point: { x: number; y: number } | null = null) => {
      contextMenuTriggerRef.current = trigger;
      setContextMenuPoint(point);
      setWorkspaceUi({ editingWorkspaceId: null, contextMenuWorkspaceId: workspaceId });
    },
    [],
  );

  const handleRenameSubmit = (id: string) => {
    if (editingName.trim()) {
      onRenameWorkspace(id, editingName.trim());
    }
    setWorkspaceUi((prev) => ({ ...prev, editingWorkspaceId: null }));
  };

  return {
    editingWorkspaceId,
    contextMenuWorkspaceId,
    editingName,
    contextMenuPoint,
    contextMenuTriggerRef,
    setWorkspaceUi,
    setEditingName,
    openContextMenu,
    handleRenameSubmit,
  };
}
