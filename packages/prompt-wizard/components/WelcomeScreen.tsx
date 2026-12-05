import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CATALOG_IMAGE_DRAG_TYPE } from '../../../lib/catalogImageDrag';
import { useT } from '../../../lib/i18n';
import { navigateWizard } from '../store/navigation';
import { startAnalysisWithCatalogImage, startAnalysisWithFile } from '../store/intake';
import { SessionMode, Workspace } from '../types';
import {
  IconBox,
  IconChevronRight,
  IconGrid,
  IconLoader,
  IconPlus,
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

const isImageFile = (file: File) => file.type.startsWith('image/');

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ active = true }) => {
  const { t, formatDate } = useT();
  const { workspaces, createWorkspace, deleteWorkspace } = useAppStore();
  const [pendingDelete, setPendingDelete] = useState<Workspace | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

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

  // A pasted image opens a session wherever focus is, as long as this screen is showing.
  useEffect(() => {
    if (!active) return undefined;
    const paste = (event: ClipboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable]'))
        return;
      const files = Array.from(event.clipboardData?.files ?? []);
      if (!files.some(isImageFile)) return;
      event.preventDefault();
      openFiles(files);
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [active, openFiles]);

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

  const getFirstImage = (workspace: Workspace) => {
    for (const session of workspace.sessions) {
      if (session.media?.previewUrl) return session.media.previewUrl;
      const generated = session.results.find((result) => result.generatedImage);
      if (generated?.generatedImage) return generated.generatedImage;
    }
    return null;
  };

  return (
    <div className="flex h-full flex-1 flex-col overflow-hidden">
      <div className="h-full overflow-y-auto">
        <main className="wizard-content">
          <section aria-labelledby="start-title">
            <h1 id="start-title" className="wizard-heading">
              {t('promptWizard.shell.welcome.title')}
            </h1>
            <p className="mt-1 text-app-muted">{t('promptWizard.shell.welcome.intro')}</p>

            <div className="wizard-start-grid">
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
                  <span className="mt-1 block text-app-muted">
                    {t('promptWizard.shell.welcome.dropBody')}
                  </span>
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

              <button
                type="button"
                onClick={() => void createWorkspace()}
                className="studio-list-row wizard-start-action"
              >
                <span className="wizard-action-icon">
                  <IconPlus className="size-4" />
                </span>
                <span>
                  <strong className="block font-semibold">
                    {t('promptWizard.shell.welcome.createProject')}
                  </strong>
                  <span className="mt-1 block text-app-muted">
                    {t('promptWizard.shell.welcome.createProjectBody')}
                  </span>
                </span>
                <IconChevronRight className="ml-auto size-4 shrink-0 text-app-muted" />
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-3 text-sm text-app-danger">
                {error}
              </p>
            )}
          </section>

          <section aria-labelledby="recent-title" className="wizard-section">
            <h2 id="recent-title" className="wizard-section-title">
              {t('promptWizard.shell.welcome.recent')}
            </h2>

            {workspaces.length === 0 ? (
              <div className="studio-well wizard-empty">
                <div>
                  <IconBox className="mx-auto h-8 w-8 text-app-muted" />
                  <p className="mt-4 font-semibold text-app-text">
                    {t('promptWizard.shell.welcome.emptyTitle')}
                  </p>
                  <p className="mt-1 text-sm text-app-muted">
                    {t('promptWizard.shell.welcome.emptyBody')}
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {workspaces.map((workspace) => {
                  const image = getFirstImage(workspace);
                  return (
                    <article
                      key={workspace.id}
                      className="studio-surface wizard-card group relative"
                    >
                      <button
                        type="button"
                        onClick={() => handleWorkspaceClick(workspace.id)}
                        className="block w-full text-left"
                        aria-label={t('promptWizard.shell.welcome.openProject', {
                          name: workspace.name,
                        })}
                      >
                        <div className="relative aspect-[16/7] overflow-hidden bg-app-inset">
                          {image ? (
                            <SmartImage src={image} alt="" className="size-full object-cover" />
                          ) : (
                            <div className="grid h-full place-items-center text-app-muted">
                              <IconGrid className="h-7 w-7" />
                            </div>
                          )}
                          <span
                            className="absolute left-4 top-4 h-2.5 w-2.5 rounded-full ring-4 ring-black/30"
                            style={{ backgroundColor: workspace.color }}
                          />
                        </div>
                        <div className="flex items-end justify-between gap-4 p-4">
                          <div className="min-w-0">
                            <h3 className="truncate font-semibold text-app-text">
                              {workspace.name}
                            </h3>
                            <p className="mt-1 text-sm text-app-muted">
                              {t('promptWizard.shell.sessions', {
                                count: workspace.sessions.length,
                              })}{' '}
                              ·{' '}
                              {formatDate(workspace.updatedAt, {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </p>
                          </div>
                          <IconChevronRight className="h-5 w-5 shrink-0 text-app-muted transition-transform group-hover:translate-x-1 group-hover:text-app-text" />
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(workspace)}
                        aria-label={t('promptWizard.shell.welcome.trashProject', {
                          name: workspace.name,
                        })}
                        className="studio-ghost-control wizard-danger absolute right-3 top-3"
                      >
                        <IconTrash className="h-4 w-4" />
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </main>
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
