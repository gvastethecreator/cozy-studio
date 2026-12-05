import { navigateWizard, readWizardNavigation } from '../store/navigation';
import React, { useEffect, useRef, useState } from 'react';
import { useT } from '../../../lib/i18n';
import { Session } from '../types';
import { IconCheck, IconClock, IconCode, IconEdit, IconLoader, IconPlus, IconTrash } from './Icons';
import { useAppStore } from '../contexts/AppContext';
import { ConflictResolutionModal } from './ConflictResolutionModal';
import { ConfirmDialog } from './ConfirmDialog';
import { SmartImage } from './ui/SmartImage';
import { runViewTransition } from '../utils/viewTransition';
import { openNewSession } from '../store/intake';

const DATE_FORMAT: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' };

export const WorkspaceDashboard: React.FC = () => {
  const { t, formatDate } = useT();
  const {
    deleteSession,
    isAnalyzing,
    activeWorkspace,
    updateWorkspaceMetadata,
    deleteWorkspace,
    conflicts,
    mergeWorkspaces,
  } = useAppStore();

  const sessions = activeWorkspace?.sessions || [];
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState('');
  const [isDeletingWorkspace, setIsDeletingWorkspace] = useState(false);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setShowConflictModal(Boolean(conflicts?.length));
  }, [conflicts]);

  useEffect(() => {
    if (!activeWorkspace) return;
    setTitleValue(activeWorkspace.name);
    const isFresh = Date.now() - activeWorkspace.createdAt < 3000;
    if (
      isFresh &&
      activeWorkspace.sessions.length === 1 &&
      activeWorkspace.sessions[0].results.length === 0
    ) {
      setIsEditingTitle(true);
    }
  }, [activeWorkspace?.id]);

  useEffect(() => {
    if (isEditingTitle) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditingTitle]);

  const handleSelectSession = (session: Session) => {
    if (isAnalyzing) return;
    const openSession = () => {
      navigateWizard({ ...readWizardNavigation(), session: session.id, view: session.mode });
    };
    runViewTransition(openSession);
  };

  const handleSaveTitle = () => {
    if (activeWorkspace && titleValue.trim() && titleValue.trim() !== activeWorkspace.name) {
      void updateWorkspaceMetadata(
        activeWorkspace.id,
        titleValue.trim(),
        activeWorkspace.description,
        activeWorkspace.color,
      );
    }
    setIsEditingTitle(false);
  };

  const getPreview = (session: Session) =>
    session.media?.previewUrl ??
    session.results.find((result) => result.generatedImage)?.generatedImage;

  if (!activeWorkspace) return null;

  return (
    <div
      className={`relative min-h-full flex-1 overflow-y-auto custom-scrollbar ${isAnalyzing ? 'pointer-events-none opacity-60' : ''}`}
    >
      {showConflictModal && (
        <ConflictResolutionModal
          conflicts={conflicts}
          onResolveMerge={mergeWorkspaces}
          onResolveDelete={deleteWorkspace}
          onResolveRename={(id, newName) =>
            updateWorkspaceMetadata(
              id,
              newName,
              t('promptWizard.shell.project.renamedByConflict'),
              '#71717a',
            )
          }
          onClose={() => setShowConflictModal(false)}
        />
      )}

      <div className="wizard-content">
        <header className="border-b border-app-line pb-4">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex min-w-0 gap-4 sm:gap-5">
              <div className="studio-well wizard-project-icon">
                <span
                  className="absolute inset-x-0 bottom-0 h-1"
                  style={{ backgroundColor: activeWorkspace.color }}
                />
                <span
                  className="absolute inset-0 opacity-15"
                  style={{ backgroundColor: activeWorkspace.color }}
                />
                <span className="relative">
                  {activeWorkspace.name.substring(0, 2).toUpperCase() || 'WS'}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-start gap-2">
                  {isEditingTitle ? (
                    <input
                      ref={inputRef}
                      value={titleValue}
                      onChange={(event) => setTitleValue(event.target.value)}
                      onBlur={handleSaveTitle}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') handleSaveTitle();
                        if (event.key === 'Escape') {
                          setTitleValue(activeWorkspace.name);
                          setIsEditingTitle(false);
                        }
                      }}
                      aria-label={t('promptWizard.shell.project.nameLabel')}
                      className="studio-field flex-1"
                    />
                  ) : (
                    <h1 className="wizard-heading [overflow-wrap:anywhere]">
                      {activeWorkspace.name || t('promptWizard.shell.project.untitled')}
                    </h1>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsEditingTitle(true)}
                    aria-label={t('promptWizard.shell.project.editName')}
                    className="studio-ghost-control"
                  >
                    <IconEdit className="h-4 w-4" />
                  </button>
                </div>

                <p className="mt-3 max-w-3xl text-sm leading-6 text-app-muted sm:text-base">
                  {activeWorkspace.description ||
                    t('promptWizard.shell.project.defaultDescription')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 xl:justify-end">
              <div className="mr-auto flex flex-wrap gap-x-5 gap-y-2 text-sm text-app-muted xl:mr-3">
                <span>{t('promptWizard.shell.sessions', { count: sessions.length })}</span>
                <span>
                  {t('promptWizard.shell.project.updated', {
                    date: formatDate(activeWorkspace.updatedAt, DATE_FORMAT),
                  })}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void openNewSession()}
                disabled={isAnalyzing}
                className="studio-primary-control"
              >
                {isAnalyzing ? (
                  <IconLoader className="h-4 w-4 animate-spin" />
                ) : (
                  <IconPlus className="h-4 w-4" />
                )}
                {t('promptWizard.shell.sessions.new')}
              </button>
              <button
                type="button"
                onClick={() => setIsDeletingWorkspace(true)}
                aria-label={t('promptWizard.shell.project.delete')}
                className="studio-ghost-control wizard-danger"
              >
                <IconTrash className="h-4 w-4" />
                <span className="hidden sm:inline">
                  {t('promptWizard.shell.project.deleteShort')}
                </span>
              </button>
            </div>
          </div>
        </header>

        <section aria-labelledby="sessions-title" className="wizard-section">
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <h2 id="sessions-title" className="wizard-section-title">
                {t('promptWizard.shell.sessions.title')}
              </h2>
              <p className="mt-1 text-sm text-app-muted">
                {t('promptWizard.shell.sessions.subtitle')}
              </p>
            </div>
          </div>

          {sessions.length === 0 ? (
            <div className="studio-well wizard-empty">
              <p className="text-sm text-app-muted">{t('promptWizard.shell.sessions.empty')}</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {sessions.map((session) => {
                const previewUrl = getPreview(session);

                return (
                  <article key={session.id} className="studio-surface wizard-card group relative">
                    <button
                      type="button"
                      onClick={() => handleSelectSession(session)}
                      className="block h-full w-full text-left"
                      aria-label={t('promptWizard.shell.sessions.open', { name: session.name })}
                    >
                      <div className="relative h-36 overflow-hidden bg-app-inset">
                        {previewUrl ? (
                          <SmartImage src={previewUrl} alt="" className="size-full object-cover" />
                        ) : (
                          <div className="grid h-full place-items-center text-app-muted">
                            <IconCode className="h-4 w-4" />
                          </div>
                        )}
                        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 studio-list-row px-2.5 py-1.5 text-xs font-semibold text-app-text">
                          <IconCode className="h-4 w-4" /> {t('promptWizard.shell.sessions.kind')}
                        </span>
                        {session.isAnalyzed && (
                          <span
                            className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg border border-app-success/20 bg-app-success/10 text-app-success"
                            role="img"
                            aria-label={t('promptWizard.shell.sessions.analyzed')}
                            title={t('promptWizard.shell.sessions.analyzed')}
                          >
                            <IconCheck className="h-4 w-4" />
                          </span>
                        )}
                      </div>

                      <div className="p-4">
                        <h3 className="truncate font-semibold text-app-text">{session.name}</h3>
                        <div className="mt-2 flex flex-wrap items-center gap-2 pr-8 text-xs text-app-muted">
                          <span className="inline-flex items-center gap-1.5">
                            <IconClock className="h-3.5 w-3.5" />{' '}
                            {formatDate(session.updatedAt || session.timestamp, DATE_FORMAT)}
                          </span>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        if (!isAnalyzing) void deleteSession(session.id);
                      }}
                      aria-label={t('promptWizard.shell.sessions.trash', { name: session.name })}
                      className="studio-ghost-control wizard-danger absolute bottom-3 right-3"
                    >
                      <IconTrash className="h-4 w-4" />
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {isDeletingWorkspace && (
        <ConfirmDialog
          title={t('promptWizard.shell.project.deleteTitle')}
          body={t('promptWizard.shell.project.deleteBody', {
            name: activeWorkspace.name,
            count: sessions.length,
          })}
          confirmLabel={t('promptWizard.shell.project.deleteConfirm')}
          onConfirm={() => void deleteWorkspace(activeWorkspace.id)}
          onClose={() => setIsDeletingWorkspace(false)}
        />
      )}
    </div>
  );
};
