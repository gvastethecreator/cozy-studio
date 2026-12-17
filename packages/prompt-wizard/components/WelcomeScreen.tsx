import React, { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { CATALOG_IMAGE_DRAG_TYPE } from '../../../lib/catalogImageDrag';
import { useT } from '../../../lib/i18n';
import { EmptyState } from '../../../components/EmptyState';
import { SettingsInfo } from '../../../components/settings/SettingsLayout';
import type { CatalogImage, UserStylePreset } from '../../shared/src';
import { toStudioAssetUrl } from '../../../services/studio-api/assetUrls';
import { queryCatalog } from '../../../services/studio-api/catalog';
import { createStudioEventStream } from '../../../services/studioEventSource';
import { listUserStylePresets } from '../../../services/studio-api/userStyles';
import { useAnalysisStore } from '../store/analysisStore';
import { navigateWizard } from '../store/navigation';
import { startAnalysisWithCatalogImage, startAnalysisWithFile } from '../store/intake';
import { analyzeCatalogImages } from '../store/analysisQueue';
import { useSettingsStore } from '../store/settingsStore';
import { providerReadyForAnalysis, selectedAnalysisProviderId } from '../domain/analysis/providers';
import { analysisProviderName } from '../store/providerName';
import { useProviderCapabilities } from './AnalysisClientsSettings';
import { AnalysisAgentMark } from './AnalysisAgentMark';
import { SessionMode, type Session, type Workspace } from '../types';
import {
  IconBox,
  IconChevronRight,
  IconGrid,
  IconLoader,
  IconPalette,
  IconPlus,
  IconSparkles,
  IconTrash,
  IconUpload,
} from './Icons';
import { ConfirmDialog } from './ConfirmDialog';
import { useAppStore } from '../contexts/AppContext';
import { SmartImage } from './ui/SmartImage';
import { runViewTransition } from '../utils/viewTransition';

interface WelcomeScreenProps {
  active?: boolean;
}

type SessionStatusFilter = 'all' | 'analyzed' | 'pending' | 'prompts';

const isImageFile = (file: File) => file.type.startsWith('image/');

function formatElapsedDate(timestamp: number, t: ReturnType<typeof useT>['t']): string {
  const days = Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000));
  if (days === 0) return t('promptWizard.shell.welcome.today');
  if (days === 1) return t('promptWizard.shell.welcome.yesterday');
  return t('promptWizard.shell.welcome.daysAgo', { count: days });
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ active = true }) => {
  const { t } = useT();
  const { workspaces, createWorkspace, deleteWorkspace } = useAppStore();
  const isAnalyzing = useAnalysisStore((state) => state.isAnalyzing);
  const analysisSessionId = useAnalysisStore((state) => state.analysisSessionId);
  const defaultAgentId = useSettingsStore((state) => state.globalSettings.analysisProviderId);
  const capabilities = useProviderCapabilities();

  const [pendingDelete, setPendingDelete] = useState<Workspace | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<SessionStatusFilter>('all');
  const [libraryRecent, setLibraryRecent] = useState<CatalogImage[]>([]);
  const [userStyles, setUserStyles] = useState<UserStylePreset[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    // The latest 20 Library images of every origin, read again when the Library or the
    // Wizard library changes.
    const loadRecent = () =>
      void queryCatalog({ scope: 'all', limit: 20, deleted: false })
        .then((page) => {
          if (mounted) setLibraryRecent(page.images);
        })
        .catch(() => undefined);
    loadRecent();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reloadSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(loadRecent, 500);
    };
    const stream = createStudioEventStream();
    const offCatalog = stream.onCatalogChanged((event) => {
      if (event.type !== 'catalog.updated') reloadSoon();
    });
    const offWizard = stream.onPromptWizardLibraryChanged?.(reloadSoon);
    void listUserStylePresets()
      .then((res) => {
        if (mounted) setUserStyles(res.styles.slice(0, 6));
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      clearTimeout(timer);
      offCatalog();
      offWizard?.();
      stream.close();
    };
  }, []);

  const start = useCallback(
    async (job: () => Promise<unknown>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setIsBusy(true);
      setError(null);
      try {
        await job();
      } catch (reason) {
        setError(
          reason instanceof Error ? reason.message : t('promptWizard.shell.welcome.dropFailed'),
        );
      } finally {
        busyRef.current = false;
        setIsBusy(false);
      }
    },
    [t],
  );

  const openFiles = useCallback(
    (files: File[]) => {
      const image = files.find(isImageFile);
      if (!image) {
        if (files.length > 0) setError(t('promptWizard.shell.welcome.dropNotImage'));
        return;
      }
      void start(() => startAnalysisWithFile(image));
    },
    [start, t],
  );

  const onPasteImage = useEffectEvent((files: File[]) => openFiles(files));
  useEffect(() => {
    if (!active) return undefined;
    const paste = (event: ClipboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable]'))
        return;
      const files = Array.from(event.clipboardData?.files ?? []);
      if (!files.some(isImageFile)) return;
      event.preventDefault();
      onPasteImage(files);
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [active]);

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    const catalogId = event.dataTransfer.getData(CATALOG_IMAGE_DRAG_TYPE).trim();
    if (catalogId) {
      void start(() => startAnalysisWithCatalogImage(catalogId));
      return;
    }
    openFiles(Array.from(event.dataTransfer.files));
  };

  const acceptsDrag = (event: React.DragEvent) =>
    Array.from(event.dataTransfer.types).some(
      (type) => type === 'Files' || type === CATALOG_IMAGE_DRAG_TYPE,
    );

  const handleWorkspaceClick = (id: string) => {
    runViewTransition(() =>
      navigateWizard({ project: id, session: null, view: SessionMode.SESSIONS }),
    );
  };

  const handleSessionClick = (workspaceId: string, sessionId: string) => {
    runViewTransition(() =>
      navigateWizard({ project: workspaceId, session: sessionId, view: SessionMode.ANALYZER }),
    );
  };

  const resolvedProviderId = selectedAnalysisProviderId(defaultAgentId);
  const agentReady = providerReadyForAnalysis(resolvedProviderId, capabilities);
  const agentLabel = analysisProviderName(resolvedProviderId, capabilities);

  const allSessions = useMemo(() => {
    const list: Array<{ session: Session; workspace: Workspace }> = [];
    for (const workspace of workspaces) {
      for (const session of workspace.sessions) {
        if (!session.isDeleted) list.push({ session, workspace });
      }
    }
    return list.sort((a, b) => b.session.updatedAt - a.session.updatedAt);
  }, [workspaces]);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSessions.filter(({ session, workspace }) => {
      if (statusFilter === 'analyzed' && !session.isAnalyzed) return false;
      if (statusFilter === 'pending' && session.isAnalyzed) return false;
      if (statusFilter === 'prompts' && session.results.length === 0) return false;
      if (!q) return true;
      return (
        session.name.toLowerCase().includes(q) ||
        workspace.name.toLowerCase().includes(q) ||
        (session.detectedTags ?? []).some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [allSessions, searchQuery, statusFilter]);

  return (
    <div className="flex h-full flex-1 flex-col overflow-hidden">
      <div className="h-full overflow-y-auto custom-scrollbar">
        <div className="wizard-content-wide space-y-6">
          {/* TOP BAND: Drop zone + Library 20 strip + Agent status chip */}
          <section aria-labelledby="start-title" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* The explanation is the title's tooltip, not a second line. */}
              <h1 id="start-title" className="wizard-heading flex items-center gap-1.5">
                {t('promptWizard.shell.welcome.title')}
                <SettingsInfo
                  label={t('promptWizard.shell.welcome.title')}
                  text={t('promptWizard.shell.welcome.intro')}
                />
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="flex items-center gap-2 rounded-full border border-app-line bg-app-inset py-1 pr-3 pl-1 text-xs"
                  title={agentLabel}
                >
                  <AnalysisAgentMark id={resolvedProviderId} size="sm" className="rounded-full" />
                  <span className="font-medium text-app-text">{agentLabel}</span>
                  <span
                    aria-hidden="true"
                    className={`size-2 rounded-full ${agentReady ? 'bg-app-success' : 'bg-app-warning'}`}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragEnter={(event) => acceptsDrag(event) && setIsDragging(true)}
                onDragOver={(event) => {
                  if (!acceptsDrag(event)) return;
                  event.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                    setIsDragging(false);
                }}
                onDrop={handleDrop}
                disabled={isBusy}
                aria-label={t('promptWizard.shell.welcome.dropLabel')}
                data-tooltip={t('promptWizard.shell.welcome.dropBody')}
                className={`studio-list-row wizard-start-action ${isDragging ? 'ring-2 ring-[color:var(--wb-accent)]' : ''}`}
                data-primary="true"
                data-dragging={isDragging ? 'true' : undefined}
              >
                <span className="wizard-action-icon">
                  {isBusy ? (
                    <IconLoader className="size-4 animate-spin" />
                  ) : (
                    <IconUpload className="size-4" />
                  )}
                </span>
                <span>
                  <strong className="block font-semibold">
                    {isBusy
                      ? t('promptWizard.shell.welcome.dropBusy')
                      : isDragging
                        ? t('promptWizard.shell.welcome.dropActive')
                        : t('promptWizard.shell.welcome.dropTitle')}
                  </strong>
                </span>
                <IconChevronRight className="ml-auto size-4 shrink-0 text-app-accent" />
              </button>
              <input
                ref={inputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  openFiles(Array.from(event.target.files ?? []));
                  event.target.value = '';
                }}
              />

              {/* Analyze from Library horizontal strip */}
              <div className="flex min-w-0 flex-col justify-between rounded-xl border border-app-line bg-app-inset p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-app-text">
                    {t('promptWizard.shell.welcome.library.title')}
                  </span>
                  <span className="text-app-muted">
                    {t('promptWizard.shell.welcome.library.count', {
                      count: libraryRecent.length,
                    })}
                  </span>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {libraryRecent.map((img) => (
                    <button
                      key={img.id}
                      type="button"
                      disabled={isBusy}
                      title={img.prompt || t('promptWizard.shell.welcome.library.analyze')}
                      aria-label={t('promptWizard.shell.welcome.library.analyze')}
                      onClick={() => void start(() => analyzeCatalogImages([img.id]))}
                      className="group relative size-16 shrink-0 overflow-hidden rounded-lg border border-app-line bg-app-surface hover:border-[color:var(--wb-accent)]"
                    >
                      <SmartImage
                        src={toStudioAssetUrl(img.thumbnailUrl || img.publicUrl)}
                        alt=""
                        className="size-full object-cover"
                      />
                    </button>
                  ))}
                  {libraryRecent.length === 0 && (
                    <span className="text-xs text-app-muted">
                      {t('promptWizard.shell.welcome.library.empty')}
                    </span>
                  )}
                </div>
              </div>
            </div>
            {error && (
              <p role="alert" className="text-sm text-app-danger">
                {error}
              </p>
            )}
          </section>

          {/* MAIN WORKBENCH GRID + SIDE COLUMN */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
            {/* RECENT SESSIONS */}
            <section aria-labelledby="recent-title" className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="recent-title" className="wizard-section-title">
                  {t('promptWizard.shell.welcome.recent', { count: filteredSessions.length })}
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    size={30}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t('promptWizard.shell.welcome.search')}
                    aria-label={t('promptWizard.shell.welcome.filter')}
                    className="h-9 max-w-full rounded-lg border border-app-line bg-app-inset px-3 text-xs text-app-text outline-none focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:outline-focus-ring focus-visible:outline-offset-1"
                  />
                  <div className="flex rounded-lg border border-app-line bg-app-inset p-0.5 text-xs">
                    {(
                      [
                        ['all', t('promptWizard.shell.welcome.all')],
                        ['analyzed', t('promptWizard.shell.welcome.analyzed')],
                        ['pending', t('promptWizard.shell.welcome.pending')],
                        ['prompts', t('promptWizard.shell.bar.prompts')],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={statusFilter === key}
                        onClick={() => setStatusFilter(key)}
                        className={`rounded px-2.5 py-1 text-xs ${
                          statusFilter === key ? 'bg-app-surface text-app-text' : 'text-app-muted'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {allSessions.length === 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="studio-surface wizard-card p-4 space-y-3">
                    <div className="flex gap-1.5">
                      {['#2d3348', '#895b45', '#d9a473', '#f2e8dc', '#5f8a8b'].map((c) => (
                        <span
                          key={c}
                          className="h-10 flex-1 rounded"
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <div className="text-xs font-semibold text-app-text">
                      {t('promptWizard.shell.welcome.palette')}
                    </div>
                  </div>
                  <div className="studio-surface wizard-card p-4 space-y-3">
                    <div className="relative h-10 rounded border border-app-line bg-app-inset">
                      <span className="absolute inset-x-0 top-1/3 border-t border-dashed border-app-muted/40" />
                      <span className="absolute inset-y-0 left-1/3 border-l border-dashed border-app-muted/40" />
                    </div>
                    <div className="text-xs font-semibold text-app-text">
                      {t('promptWizard.shell.welcome.overlays')}
                    </div>
                  </div>
                  <div className="studio-surface wizard-card p-4 space-y-3">
                    <div className="flex flex-wrap gap-1">
                      <span className="rounded bg-app-inset px-2 py-1 text-[11px] text-app-accent">
                        T2I
                      </span>
                      <span className="rounded bg-app-inset px-2 py-1 text-[11px] text-app-muted">
                        I2I
                      </span>
                      <span className="rounded bg-app-inset px-2 py-1 text-[11px] text-app-muted">
                        {t('promptWizard.report.jump.dna')}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-app-text">
                      {t('promptWizard.shell.welcome.ready')}
                    </div>
                  </div>
                </div>
              ) : filteredSessions.length === 0 ? (
                <EmptyState
                  size="compact"
                  className="rounded-[var(--wb-radius)]"
                  icon={<IconBox />}
                  title={t('promptWizard.shell.welcome.empty')}
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 min-[2400px]:grid-cols-6">
                  {filteredSessions.map(({ session, workspace }) => {
                    const swatches = (
                      session.measured?.palette?.slice(0, 5) ??
                      session.visualAnalysis?.palette?.slice(0, 5) ??
                      []
                    ).map((s) => s.hex);
                    const isRunning = isAnalyzing && analysisSessionId === session.id;
                    const badge = isRunning
                      ? t('promptWizard.shell.welcome.analyzing')
                      : session.isAnalyzed
                        ? t('promptWizard.shell.welcome.done')
                        : t('promptWizard.shell.welcome.waiting');

                    return (
                      <article
                        key={session.id}
                        className="studio-surface wizard-card group flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => handleSessionClick(workspace.id, session.id)}
                          className="flex flex-1 flex-col text-left"
                          // A long name is cut on the card; the tooltip keeps all of it.
                          data-tooltip={`${session.name}\n${workspace.name}`}
                        >
                          <div className="relative aspect-[4/3] w-full overflow-hidden bg-app-inset">
                            {session.media?.previewUrl ? (
                              <SmartImage
                                src={session.media.previewUrl}
                                alt=""
                                className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                              />
                            ) : (
                              <div className="grid h-full place-items-center text-app-muted">
                                <IconGrid className="size-7" />
                              </div>
                            )}
                            <span className="absolute left-2.5 top-2.5 rounded-full bg-black/65 px-2 py-0.5 text-2xs font-medium text-white backdrop-blur-sm">
                              {badge}
                            </span>
                          </div>
                          {/* Always there, so names line up whether or not a palette exists. */}
                          <div aria-hidden="true" className="flex h-2 w-full bg-app-inset">
                            {swatches.map((hex) => (
                              <span key={hex} className="flex-1" style={{ backgroundColor: hex }} />
                            ))}
                          </div>
                          <div className="space-y-1 p-3">
                            <div className="truncate text-sm font-semibold text-app-text">
                              {session.name}
                            </div>
                            <div className="flex items-center gap-1.5 text-xs text-app-muted">
                              <span
                                className="size-2 shrink-0 rounded-full"
                                style={{ backgroundColor: workspace.color }}
                              />
                              <span className="truncate">{workspace.name}</span>
                              <span className="ml-auto shrink-0">
                                {formatElapsedDate(session.updatedAt, t)}
                              </span>
                            </div>
                          </div>
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* SIDE COLUMN: Projects + Prompts Archive + Saved Styles */}
            <aside className="space-y-5">
              <div className="studio-surface wizard-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
                    {t('promptWizard.shell.bar.projects')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => void createWorkspace()}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-app-accent hover:bg-app-inset"
                  >
                    <IconPlus className="size-3.5" /> {t('promptWizard.shell.welcome.new')}
                  </button>
                </div>
                <ul className="space-y-1.5">
                  {workspaces.map((workspace) => (
                    <li
                      key={workspace.id}
                      className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-app-inset"
                    >
                      <button
                        type="button"
                        onClick={() => handleWorkspaceClick(workspace.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs"
                        data-tooltip={workspace.name}
                      >
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: workspace.color }}
                        />
                        <span className="truncate font-medium text-app-text">{workspace.name}</span>
                        <span className="ml-auto shrink-0 text-app-muted">
                          {workspace.sessions.length}
                        </span>
                      </button>
                      {!workspace.inbox && (
                        <button
                          type="button"
                          onClick={() => setPendingDelete(workspace)}
                          aria-label={t('promptWizard.shell.welcome.trashProject', {
                            name: workspace.name,
                          })}
                          className="opacity-0 transition-opacity group-hover:opacity-100 text-app-muted hover:text-app-danger"
                        >
                          <IconTrash className="size-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="studio-surface wizard-card p-4 space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    navigateWizard({
                      project: workspaces[0]?.id ?? null,
                      session: null,
                      view: SessionMode.PROMPTS,
                    })
                  }
                  className="flex w-full items-center justify-between rounded-lg bg-app-inset px-3 py-2 text-xs font-medium text-app-text hover:opacity-90"
                >
                  <span className="inline-flex items-center gap-2">
                    <IconSparkles className="size-3.5 text-app-accent" />
                    {t('promptWizard.shell.welcome.archive')}
                  </span>
                  <IconChevronRight className="size-3.5 text-app-muted" />
                </button>
              </div>

              {userStyles.length > 0 && (
                <div className="studio-surface wizard-card p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-app-muted">
                    <IconPalette className="size-3.5" />
                    <span>{t('promptWizard.shell.welcome.styles')}</span>
                  </div>
                  <ul className="space-y-1.5 text-xs">
                    {userStyles.map((style) => (
                      <li key={style.id} className="truncate text-app-text">
                        {style.name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
          </div>
        </div>
      </div>

      {pendingDelete && (
        <ConfirmDialog
          title={t('promptWizard.shell.welcome.confirmTrash.title')}
          body={t('promptWizard.shell.welcome.confirmTrash.body', { name: pendingDelete.name })}
          confirmLabel={t('promptWizard.shell.welcome.confirmTrash.confirm')}
          onConfirm={() => void deleteWorkspace(pendingDelete.id)}
          onClose={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
};
