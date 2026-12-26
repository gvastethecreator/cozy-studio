import React from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  IconAdjustmentsHorizontal as FilterIcon,
  IconArrowDown as ArrowDown,
  IconArrowUp as ArrowUp,
  IconCheck as Check,
  IconDotsVertical as DotsVertical,
  IconFolderFilled as Folder,
  IconGripVertical as Drag,
  IconLayoutGridFilled as GridIcon,
  IconLayoutListFilled as ListIcon,
  IconPalette as Palette,
  IconPlus as Plus,
  IconSearch as Search,
  IconSparkles as Sparkles,
  IconTrash as Trash,
  IconX as X,
} from '@tabler/icons-react';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { INSTALLED_STYLE_PACK_SUMMARIES } from '../../lib/installedStylePacks';
import { useAnimationEngine } from '../../lib/animation';
import { listCatalogTags, listCatalogCollections } from '../../services/studio-api/catalog';
import {
  libraryActionExtensions,
  openExtensionView,
  useCodeExtensions,
} from '../../lib/codeExtensionState';
import type { WorkspaceAccent } from '../../packages/shared/src/workspaceContracts';
import { isSourceTag } from '../../lib/sourceTags';
import { isDefaultWorkspace } from '../../lib/workspaceLifecycle';
import type { Workspace } from '../../types';
import { Popover, PopoverContent } from '../ui/popover';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu';
import { formatBytes, formatDate, formatNumber, useT } from '../../lib/i18n';
import { WorkspaceAppearancePicker } from '../workspaces/WorkspaceAppearancePicker';
import { WorkspaceMark } from '../workspaces/WorkspaceMark';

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

type AppearancePatch = { accent?: WorkspaceAccent | null; emoji?: string | null };

interface WorkspaceStripProps {
  workspaces: WorkspaceStripWorkspace[];
  activeWorkspaceId: string;
  isAllWorkspaces?: boolean;
  onSelectAllWorkspaces?: () => void;
  onSwitchWorkspace: (id: string) => void;
  onAddWorkspace: (name: string) => void;
  onDeleteWorkspace: (id: string) => void;
  onRenameWorkspace: (id: string, name: string) => void;
  onUpdateWorkspaceAppearance?: (id: string, patch: AppearancePatch) => void;
  onReorderWorkspaces: (ids: readonly string[]) => Promise<void>;
}

type WorkspaceView = 'list' | 'grid';
type WorkspaceQuickFilter = 'all' | 'images' | 'empty' | 'styles' | 'recent';
type Translate = ReturnType<typeof useT>['t'];

const QUICK_FILTERS = ['all', 'images', 'empty', 'styles', 'recent'] as const;
const RECENT_MS = 7 * 86_400_000;
const METADATA_TTL_MS = 15_000;
const metadataCache = new Map<
  string,
  { id: string; tags: string[]; collections: string[]; ts: number }
>();
// Pack and style ids, such as `store_example` and `abc-014`, say nothing to a person reading the menu.
const MACHINE_TAG = /^(pack_\d+|store_\w+|s[pt]\d+-\d+|[a-z]{3}-\d{3})$/i;

const displayName = (workspace: Workspace, t: Translate) =>
  workspace.name || t('workspaces.untitled');

const lastActivity = (workspace: WorkspaceStripWorkspace) =>
  Math.max(
    Date.parse(workspace.latestImageCreatedAt ?? '') || 0,
    Date.parse(workspace.updatedAt ?? '') || 0,
    workspace.createdAt || 0,
  );

const shortDate = (value: number | string | undefined, t: Translate) => {
  if (!value) return t('workspaces.info.none');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t('workspaces.info.unknown');
  return formatDate(date, { month: 'short', day: 'numeric', year: 'numeric' });
};

const folderOf = (filePath: string | undefined) => {
  if (!filePath) return undefined;
  const normalized = filePath.replaceAll('\\', '/');
  const index = normalized.lastIndexOf('/');
  return index > 0 ? normalized.slice(0, index) : normalized;
};

function matchesQuickFilter(workspace: WorkspaceStripWorkspace, filter: WorkspaceQuickFilter) {
  switch (filter) {
    case 'images':
      return (workspace.imageCount ?? 0) > 0;
    case 'empty':
      return !workspace.imageCount;
    case 'styles':
      return Boolean(workspace.styleScope?.length);
    case 'recent':
      return lastActivity(workspace) >= Date.now() - RECENT_MS;
    default:
      return true;
  }
}

/**
 * Workspaces panel content: a compact list (default) or cover cards, chosen with the view
 * switch and remembered in this browser. The workspace color shows as a tinted tile.
 */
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
}: WorkspaceStripProps) {
  // Rendered under a memoized header: subscribe so dates and counts follow the language.
  const { t } = useT();
  const menus = useWorkspaceMenus(onRenameWorkspace);
  const [filter, setFilter] = React.useState('');
  const [view, setView] = useLocalStorage<WorkspaceView>('cozy-studio-workspaces-view', 'list');
  const [quickFilter, setQuickFilter] = React.useState<WorkspaceQuickFilter>('all');
  // The name the user is typing for a new workspace; null while no workspace is being created.
  const [newName, setNewName] = React.useState<string | null>(null);
  const dragIdRef = React.useRef<string | null>(null);
  const [savingOrder, setSavingOrder] = React.useState(false);
  const { reduceMotion, animationEngine } = useAnimationEngine();
  const filterRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    // The panel opens to find a workspace: type at once.
    const frame = requestAnimationFrame(() => filterRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);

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

  const query = filter.trim().toLocaleLowerCase();
  const visible = React.useMemo(
    () =>
      workspaces.filter(
        (workspace) =>
          (!query || displayName(workspace, t).toLocaleLowerCase().includes(query)) &&
          matchesQuickFilter(workspace, quickFilter),
      ),
    [workspaces, query, quickFilter, t],
  );
  const showAll = Boolean(onSelectAllWorkspaces) && !query && quickFilter === 'all';
  const totalImages = workspaces.reduce((total, w) => total + (w.imageCount ?? 0), 0);
  const viewLabels: Record<WorkspaceView, string> = {
    list: t('workspaces.viewList'),
    grid: t('workspaces.viewCards'),
  };

  return (
    <div
      className="workspace-panel"
      data-view={view}
      data-animation-engine={animationEngine}
      data-reduced-motion={reduceMotion}
    >
      <div className="workspace-panel-toolbar">
        <label className="workspace-search" data-tooltip-off="">
          <Search width={16} height={16} aria-hidden="true" />
          <Input
            ref={filterRef}
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !visible[0]) return;
              event.preventDefault();
              onSwitchWorkspace(visible[0].id);
            }}
            aria-label={t('workspaces.filterLabel')}
            placeholder={t('workspaces.filterPlaceholder')}
          />
        </label>
        <Menu modal={false}>
          <MenuTrigger
            render={<Button variant="ghost" size="icon" />}
            type="button"
            className="workspace-tool"
            aria-label={t('workspaces.filter')}
            data-tooltip={t('workspaces.filter')}
            data-filtered={quickFilter !== 'all' || undefined}
          >
            <FilterIcon width={18} height={18} aria-hidden="true" />
          </MenuTrigger>
          <MenuContent side="bottom" align="end" className="w-56 p-1.5">
            <MenuRadioGroup
              value={quickFilter}
              onValueChange={(value) => setQuickFilter(value as WorkspaceQuickFilter)}
            >
              {QUICK_FILTERS.map((value) => (
                <MenuRadioItem key={value} value={value} label={t(`workspaces.filter.${value}`)}>
                  {t(`workspaces.filter.${value}`)}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
        <div className="workspace-view-switch" role="group" aria-label={t('workspaces.view')}>
          {(['list', 'grid'] as const).map((value) => {
            const Icon = value === 'list' ? ListIcon : GridIcon;
            return (
              <Button
                key={value}
                variant="ghost"
                size="icon"
                type="button"
                aria-label={viewLabels[value]}
                data-tooltip={viewLabels[value]}
                aria-pressed={view === value}
                onClick={() => setView(value)}
              >
                <Icon width={16} height={16} aria-hidden="true" />
              </Button>
            );
          })}
        </div>
        <Button
          variant="secondary"
          type="button"
          className="workspace-new"
          data-tooltip={t('workspaces.create')}
          aria-label={t('workspaces.create')}
          aria-expanded={newName !== null}
          onClick={() => {
            menus.setWorkspaceUi({ editingWorkspaceId: null, contextMenuWorkspaceId: null });
            // A name typed to find a workspace that does not exist yet becomes its name.
            setNewName((current) => current ?? (visible.length === 0 ? filter.trim() : ''));
          }}
        >
          <Plus width={16} height={16} aria-hidden="true" />
          {t('workspaces.new')}
        </Button>
      </div>
      {newName === null ? null : (
        <form
          className="workspace-create"
          onSubmit={(event) => {
            event.preventDefault();
            if (newName.trim()) onAddWorkspace(newName.trim());
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            // Escape leaves the new name, not the whole panel.
            event.preventDefault();
            event.stopPropagation();
            setNewName(null);
            filterRef.current?.focus({ preventScroll: true });
          }}
        >
          <WorkspaceMark size="lg" keepEmpty />
          <Input
            autoFocus
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            aria-label={t('workspaces.nameLabel')}
            placeholder={t('workspaces.nameLabel')}
          />
          <Button type="submit" size="sm" disabled={!newName.trim()}>
            {t('workspaces.createNamed')}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            className="workspace-tool"
            aria-label={t('workspaces.createCancel')}
            data-tooltip={t('workspaces.createCancel')}
            onClick={() => setNewName(null)}
          >
            <X width={16} height={16} aria-hidden="true" />
          </Button>
        </form>
      )}
      <div className="workspace-list-scroll custom-scrollbar">
        {visible.length === 0 ? (
          <div className="workspace-no-match" role="status">
            <Folder width={28} height={28} aria-hidden="true" />
            <p>{t('workspaces.noMatch')}</p>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => {
                setFilter('');
                setQuickFilter('all');
                filterRef.current?.focus({ preventScroll: true });
              }}
            >
              {t('workspaces.clear')}
            </Button>
          </div>
        ) : (
          <>
            {showAll && onSelectAllWorkspaces ? (
              <>
                <div className="workspace-item workspace-item-all" data-workspace-card="@all">
                  <button
                    type="button"
                    className="workspace-item-main"
                    aria-current={isAllWorkspaces ? 'page' : undefined}
                    aria-label={t('workspaces.all')}
                    data-tooltip={t('workspaces.images', { count: totalImages })}
                    onClick={() => {
                      menus.setWorkspaceUi({
                        editingWorkspaceId: null,
                        contextMenuWorkspaceId: null,
                      });
                      onSelectAllWorkspaces();
                    }}
                  >
                    <span className="workspace-item-body">
                      <span className="workspace-mark" data-size="lg" aria-hidden="true">
                        <GridIcon width={16} height={16} aria-hidden="true" />
                      </span>
                      <span className="workspace-item-name">{t('workspaces.all')}</span>
                      <span className="workspace-item-end">
                        <span className="workspace-item-count">{formatNumber(totalImages)}</span>
                        {isAllWorkspaces ? (
                          <Check className="workspace-item-check" aria-hidden="true" />
                        ) : null}
                      </span>
                    </span>
                  </button>
                </div>
                <div className="workspace-divider" role="presentation" />
              </>
            ) : null}
            <div key={view} className="workspace-items" data-view={view}>
              {visible.map((workspace, index) => (
                <WorkspaceItem
                  key={workspace.id}
                  workspace={workspace}
                  view={view}
                  canDelete={workspaces.length > 1 && !isDefaultWorkspace(workspace.id)}
                  prevId={visible[index - 1]?.id}
                  nextId={visible[index + 1]?.id}
                  isActive={!isAllWorkspaces && activeWorkspaceId === workspace.id}
                  menus={menus}
                  dragIdRef={dragIdRef}
                  savingOrder={savingOrder}
                  onSwitchWorkspace={onSwitchWorkspace}
                  onDeleteWorkspace={onDeleteWorkspace}
                  onUpdateWorkspaceAppearance={onUpdateWorkspaceAppearance}
                  onMove={(id, targetId) => void move(id, targetId)}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function WorkspaceCover({ workspace }: { workspace: WorkspaceStripWorkspace }) {
  const thumbs = workspace.recentThumbnails ?? [];
  if (!thumbs.length) {
    return (
      <span className="workspace-cover" data-empty="true" aria-hidden="true">
        {workspace.emoji ? (
          <span className="workspace-cover-emoji">{workspace.emoji}</span>
        ) : (
          <Folder width={30} height={30} />
        )}
      </span>
    );
  }
  const shown = thumbs.length >= 3 ? thumbs.slice(0, 3) : thumbs.slice(0, 1);
  return (
    <span className="workspace-cover" data-count={shown.length} aria-hidden="true">
      {shown.map((src, index) => (
        <img key={src + index} src={src} alt="" loading="lazy" decoding="async" />
      ))}
    </span>
  );
}

function WorkspaceItem({
  workspace,
  view,
  canDelete,
  prevId,
  nextId,
  isActive,
  menus,
  dragIdRef,
  savingOrder,
  onSwitchWorkspace,
  onDeleteWorkspace,
  onUpdateWorkspaceAppearance,
  onMove,
}: {
  workspace: WorkspaceStripWorkspace;
  view: WorkspaceView;
  canDelete: boolean;
  prevId?: string;
  nextId?: string;
  isActive: boolean;
  menus: ReturnType<typeof useWorkspaceMenus>;
  dragIdRef: React.RefObject<string | null>;
  savingOrder: boolean;
  onSwitchWorkspace: (id: string) => void;
  onDeleteWorkspace: (id: string) => void;
  onUpdateWorkspaceAppearance?: WorkspaceStripProps['onUpdateWorkspaceAppearance'];
  onMove: (id: string, targetId: string) => void;
}) {
  const { t } = useT();
  const actionExtensions = libraryActionExtensions(useCodeExtensions());
  const {
    editingWorkspaceId,
    contextMenuWorkspaceId,
    contextMenuPoint,
    contextMenuTriggerRef,
    editingName,
    setEditingName,
    setWorkspaceUi,
    openContextMenu,
    handleRenameSubmit,
  } = menus;
  const name = displayName(workspace, t);
  const imageCount = workspace.imageCount ?? 0;
  const images = t('workspaces.images', { count: imageCount });
  const menuOpen = contextMenuWorkspaceId === workspace.id;
  const editing = editingWorkspaceId === workspace.id;
  const thumbs = workspace.recentThumbnails ?? [];
  const closeMenu = () => setWorkspaceUi((prev) => ({ ...prev, contextMenuWorkspaceId: null }));
  const menuItemClass = 'flex w-full items-center gap-2';

  return (
    <div
      className="workspace-item"
      data-workspace-card={workspace.id}
      data-ws-accent={workspace.accent ?? undefined}
      data-open={menuOpen || editing || undefined}
      onDragOver={(event) => {
        if (!dragIdRef.current) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (dragIdRef.current) onMove(dragIdRef.current, workspace.id);
        dragIdRef.current = null;
      }}
    >
      <button
        type="button"
        className="workspace-item-main"
        aria-current={isActive ? 'page' : undefined}
        aria-label={t('workspaces.switchTo', { name })}
        data-tooltip={t('workspaces.rowTooltip', {
          name,
          images,
          date: shortDate(lastActivity(workspace), t),
        })}
        onClick={() => {
          setWorkspaceUi({ editingWorkspaceId: null, contextMenuWorkspaceId: null });
          onSwitchWorkspace(workspace.id);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          openContextMenu(workspace.id, event.currentTarget, {
            x: event.clientX,
            y: event.clientY,
          });
        }}
        onKeyDown={(event) => {
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault();
            openContextMenu(workspace.id, event.currentTarget);
          }
        }}
      >
        {view === 'grid' ? <WorkspaceCover workspace={workspace} /> : null}
        <span className="workspace-item-body">
          <WorkspaceMark
            accent={workspace.accent}
            emoji={workspace.emoji}
            size="lg"
            keepEmpty={view === 'list'}
          />
          <span className="workspace-item-name">{name}</span>
          {view === 'list' && thumbs.length ? (
            <span className="workspace-item-thumbs" aria-hidden="true">
              {thumbs.slice(0, 3).map((src, index) => (
                <img key={src + index} src={src} alt="" loading="lazy" decoding="async" />
              ))}
            </span>
          ) : null}
          <span className="workspace-item-end">
            <span className="workspace-item-count">{formatNumber(imageCount)}</span>
            {isActive ? <Check className="workspace-item-check" aria-hidden="true" /> : null}
          </span>
        </span>
      </button>
      <div className="workspace-item-actions">
        <span
          className="workspace-drag-handle"
          aria-hidden="true"
          data-tooltip={t('workspaces.drag')}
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
          <Drag width={16} height={16} aria-hidden="true" />
        </span>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={t('workspaces.menuFor', { name })}
          data-tooltip={t('workspaces.menu')}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={(event) => {
            event.stopPropagation();
            if (menuOpen) {
              setWorkspaceUi({ editingWorkspaceId: null, contextMenuWorkspaceId: null });
              return;
            }
            openContextMenu(workspace.id, event.currentTarget);
          }}
        >
          <DotsVertical width={16} height={16} aria-hidden="true" />
        </Button>
      </div>
      <WorkspaceRename
        open={editing}
        workspace={workspace}
        editingName={editingName}
        setEditingName={setEditingName}
        onSubmit={handleRenameSubmit}
        onUpdateAppearance={onUpdateWorkspaceAppearance}
        onClose={() => setWorkspaceUi((prev) => ({ ...prev, editingWorkspaceId: null }))}
      />
      <Menu
        context
        modal={false}
        open={menuOpen}
        onOpenChange={(open) => {
          if (!open) closeMenu();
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
          initialFocus="first-item"
          collisionAvoidance={{ side: 'shift', align: 'shift' }}
          finalFocus={() => contextMenuTriggerRef.current}
          sideOffset={6}
          side="bottom"
          align="end"
          aria-label={t('workspaces.menuFor', { name })}
          className="workspace-menu max-h-[min(calc(100dvh-16px),460px)] w-72 p-1.5"
        >
          {menuOpen ? <WorkspaceInformation workspace={workspace} name={name} /> : null}
          <MenuSeparator />
          <MenuItem
            className={menuItemClass}
            onClick={(event) => {
              event.stopPropagation();
              setEditingName(name);
              setWorkspaceUi({ editingWorkspaceId: workspace.id, contextMenuWorkspaceId: null });
            }}
          >
            <Palette width={15} height={15} aria-hidden="true" />
            <span>{t('workspaces.edit')}</span>
          </MenuItem>
          <MenuItem
            className={menuItemClass}
            disabled={savingOrder || !prevId}
            onClick={() => prevId && onMove(workspace.id, prevId)}
          >
            <ArrowUp width={15} height={15} aria-hidden="true" />
            <span>{t('workspaces.moveUp')}</span>
          </MenuItem>
          <MenuItem
            className={menuItemClass}
            disabled={savingOrder || !nextId}
            onClick={() => nextId && onMove(workspace.id, nextId)}
          >
            <ArrowDown width={15} height={15} aria-hidden="true" />
            <span>{t('workspaces.moveDown')}</span>
          </MenuItem>
          {actionExtensions.map((extension) => (
            <MenuItem
              key={extension.id}
              className={menuItemClass}
              onClick={(event) => {
                event.stopPropagation();
                closeMenu();
                openExtensionView(extension.id, {
                  action: extension.libraryActions[0]!,
                  workspaceId: workspace.id,
                });
              }}
            >
              <Sparkles width={15} height={15} aria-hidden="true" />
              <span>{t('library.extensionAction.workspace', { name: extension.title })}</span>
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem
            variant={canDelete ? 'destructive' : 'default'}
            className={menuItemClass}
            disabled={!canDelete}
            onClick={(event) => {
              event.stopPropagation();
              if (!canDelete) return;
              closeMenu();
              onDeleteWorkspace(workspace.id);
            }}
          >
            <Trash width={15} height={15} aria-hidden="true" />
            <span>{canDelete ? t('workspaces.delete') : t('workspaces.defaultLocked')}</span>
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}

/** Tags and collections load when the menu opens, then stay cached for a few seconds. */
function freshMetadata(workspaceId: string) {
  const cached = metadataCache.get(workspaceId);
  return cached && Date.now() - cached.ts < METADATA_TTL_MS ? cached : null;
}

function useWorkspaceMetadata(workspaceId: string) {
  const [metadata, setMetadata] = React.useState<{
    id: string;
    tags: string[];
    collections: string[];
    error?: boolean;
  } | null>(() => freshMetadata(workspaceId));
  React.useEffect(() => {
    const cached = freshMetadata(workspaceId);
    if (cached) {
      setMetadata(cached);
      return;
    }
    let active = true;
    void Promise.all([listCatalogTags(workspaceId), listCatalogCollections(workspaceId)])
      .then(([tags, collections]) => {
        const entry = {
          id: workspaceId,
          tags: tags
            .slice()
            .sort((a, b) => (b.imageCount ?? 0) - (a.imageCount ?? 0))
            .map((tag) => tag.name)
            .filter((tag) => !MACHINE_TAG.test(tag.trim()) && !isSourceTag(tag, []))
            .slice(0, 6),
          collections: collections.slice(0, 6).map((collection) => collection.name),
          ts: Date.now(),
        };
        if (metadataCache.size > 48) {
          const firstKey = metadataCache.keys().next().value;
          if (firstKey) metadataCache.delete(firstKey);
        }
        metadataCache.set(workspaceId, entry);
        if (active) setMetadata(entry);
      })
      .catch(() => {
        if (active) setMetadata({ id: workspaceId, tags: [], collections: [], error: true });
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);
  return metadata?.id === workspaceId ? metadata : null;
}

function WorkspaceInformation({
  workspace,
  name,
}: {
  workspace: WorkspaceStripWorkspace;
  name: string;
}) {
  const { t } = useT();
  const details = useWorkspaceMetadata(workspace.id);
  const listText = (values: string[] | undefined) =>
    details?.error
      ? t('workspaces.info.unknown')
      : details
        ? values?.join(', ') || t('workspaces.info.none')
        : t('workspaces.info.loading');
  const storage = workspace.knownFileSizeCount
    ? formatBytes(workspace.totalFileSizeBytes ?? 0)
    : workspace.imageCount
      ? t('workspaces.info.unknown')
      : formatBytes(0);
  const location = folderOf(workspace.locationPath);
  const styles = workspace.styleScope
    ?.map((ref) =>
      [
        INSTALLED_STYLE_PACK_SUMMARIES.find((pack) => pack.id === ref.packId)?.name ?? ref.packId,
        ref.category,
        ref.presetId,
      ]
        .filter(Boolean)
        .join(' / '),
    )
    .join(', ');
  const rows: Array<[string, string]> = [
    [t('workspaces.info.images'), formatNumber(workspace.imageCount ?? 0)],
    [t('workspaces.info.storage'), storage],
    [t('workspaces.info.updated'), shortDate(lastActivity(workspace), t)],
    [
      t('workspaces.info.created'),
      shortDate(workspace.firstImageCreatedAt ?? workspace.createdAt, t),
    ],
    [t('workspaces.info.tags'), listText(details?.tags)],
    [t('workspaces.info.collections'), listText(details?.collections)],
    ...(styles ? ([[t('workspaces.info.styles'), styles]] as Array<[string, string]>) : []),
    [t('workspaces.info.location'), location ?? t('workspaces.info.noFiles')],
  ];
  return (
    <div className="workspace-menu-info">
      <div className="workspace-menu-title">{name}</div>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd data-tooltip={value.length > 28 ? value : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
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
  onUpdateAppearance?: (id: string, patch: AppearancePatch) => void;
  onClose: () => void;
}) {
  const { t } = useT();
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
        align="end"
        aria-label={t('workspaces.customize')}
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
              aria-label={t('workspaces.nameLabel')}
              placeholder={t('workspaces.nameLabel')}
              className="h-(--control-height) min-w-0 flex-1"
            />
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => onSubmit(workspace.id)}
              className="h-(--control-height) shrink-0 px-2.5"
            >
              {t('workspaces.save')}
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
  }>({ editingWorkspaceId: null, contextMenuWorkspaceId: null });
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
    if (editingName.trim()) onRenameWorkspace(id, editingName.trim());
    setWorkspaceUi((prev) => ({ ...prev, editingWorkspaceId: null }));
  };

  return {
    ...workspaceUi,
    editingName,
    contextMenuPoint,
    contextMenuTriggerRef,
    setWorkspaceUi,
    setEditingName,
    openContextMenu,
    handleRenameSubmit,
  };
}
