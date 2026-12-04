import { navigateWizard, readWizardNavigation } from '../store/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Session, SessionMode } from '../types';
import {
  IconAlert,
  IconCheck,
  IconClock,
  IconCloudOff,
  IconCode,
  IconCrosshair,
  IconEdit,
  IconFilm,
  IconFlask,
  IconLoader,
  IconPlus,
  IconTrash,
} from './Icons';
import { useAppStore } from '../contexts/AppContext';
import { AnimatePresence, motion } from 'motion/react';
import { ConflictResolutionModal } from './ConflictResolutionModal';
import { SmartImage } from './ui/SmartImage';
import { useModalDialog } from '../hooks/useModalDialog';
import { runViewTransition } from '../utils/viewTransition';

const dateFormatter = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

export const WorkspaceDashboard: React.FC = () => {
  const {
    createNewSession,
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
  const closeDeleteDialog = useCallback(() => setIsDeletingWorkspace(false), []);
  const deleteDialogRef = useModalDialog<HTMLDivElement>(isDeletingWorkspace, closeDeleteDialog);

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

  const handleDeleteWorkspace = async () => {
    if (!activeWorkspace) return;
    await deleteWorkspace(activeWorkspace.id);
    setIsDeletingWorkspace(false);
  };

  const getModeIcon = (mode: SessionMode) => {
    switch (mode) {
      case SessionMode.LABORATORY:
        return <IconFlask className="h-4 w-4" />;
      case SessionMode.VIDEO_ANALYZER:
        return <IconFilm className="h-4 w-4" />;
      case SessionMode.EXTRACTOR:
        return <IconCrosshair className="h-4 w-4" />;
      default:
        return <IconCode className="h-4 w-4" />;
    }
  };

  const getModeLabel = (mode: SessionMode) => {
    switch (mode) {
      case SessionMode.LABORATORY:
        return 'Laboratorio';
      case SessionMode.VIDEO_ANALYZER:
        return 'Video';
      case SessionMode.EXTRACTOR:
        return 'Extractor';
      default:
        return 'Imagen';
    }
  };

  const getPreview = (session: Session) => {
    if (session.media?.previewUrl) return session.media.previewUrl;
    const generatedMessage = session.labChat?.find((message) => message.generatedImage);
    if (generatedMessage?.generatedImage) return generatedMessage.generatedImage;
    return session.results.find((result) => result.generatedImage)?.generatedImage;
  };

  if (!activeWorkspace) return null;

  return (
    <div
      className={`relative min-h-full flex-1 overflow-y-auto custom-scrollbar ${isAnalyzing ? 'pointer-events-none opacity-60' : ''}`}
    >
      <AnimatePresence>
        {showConflictModal && (
          <ConflictResolutionModal
            conflicts={conflicts}
            onResolveMerge={mergeWorkspaces}
            onResolveDelete={deleteWorkspace}
            onResolveRename={(id, newName) =>
              updateWorkspaceMetadata(id, newName, 'Renombrado por conflicto', '#71717a')
            }
            onClose={() => setShowConflictModal(false)}
          />
        )}
      </AnimatePresence>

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
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-app-muted">
                  <span className="max-w-full truncate rounded-md border border-app-line bg-app-inset px-2 py-1 font-mono">
                    {activeWorkspace.id}
                  </span>
                  {activeWorkspace.isDirty && (
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-app-warning/10 px-2 py-1 text-app-warning">
                      <IconCloudOff className="h-3.5 w-3.5" /> Solo local
                    </span>
                  )}
                </div>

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
                      aria-label="Nombre del proyecto"
                      className="studio-field flex-1"
                    />
                  ) : (
                    <h1 className="wizard-heading [overflow-wrap:anywhere]">
                      {activeWorkspace.name || 'Proyecto sin nombre'}
                    </h1>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsEditingTitle(true)}
                    aria-label="Editar nombre del proyecto"
                    className="studio-ghost-control"
                  >
                    <IconEdit className="h-4 w-4" />
                  </button>
                </div>

                <p className="mt-3 max-w-3xl text-sm leading-6 text-app-muted sm:text-base">
                  {activeWorkspace.description ||
                    'Espacio de trabajo para análisis, referencias y prompts relacionados.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 xl:justify-end">
              <div className="mr-auto flex flex-wrap gap-x-5 gap-y-2 text-sm text-app-muted xl:mr-3">
                <span>
                  {sessions.length} {sessions.length === 1 ? 'sesión' : 'sesiones'}
                </span>
                <span>Actualizado {dateFormatter.format(activeWorkspace.updatedAt)}</span>
              </div>
              <button
                type="button"
                onClick={() => void createNewSession()}
                disabled={isAnalyzing}
                className="studio-primary-control"
              >
                {isAnalyzing ? (
                  <IconLoader className="h-4 w-4 animate-spin" />
                ) : (
                  <IconPlus className="h-4 w-4" />
                )}
                Nueva sesión
              </button>
              <button
                type="button"
                onClick={() => setIsDeletingWorkspace(true)}
                aria-label="Eliminar proyecto"
                className="studio-ghost-control wizard-danger"
              >
                <IconTrash className="h-4 w-4" />
                <span className="hidden sm:inline">Eliminar</span>
              </button>
            </div>
          </div>
        </header>

        <section aria-labelledby="sessions-title" className="wizard-section">
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <h2 id="sessions-title" className="wizard-section-title">
                Sesiones
              </h2>
              <p className="mt-1 text-sm text-app-muted">
                Continúa un análisis o abre una herramienta nueva.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <button
              type="button"
              onClick={() => void createNewSession()}
              disabled={isAnalyzing}
              className="studio-list-row wizard-session-action"
            >
              <span>
                <span className="wizard-action-icon mx-auto">
                  {isAnalyzing ? (
                    <IconLoader className="h-5 w-5 animate-spin" />
                  ) : (
                    <IconPlus className="h-5 w-5" />
                  )}
                </span>
                <strong className="mt-4 block text-base text-app-text">Nueva sesión</strong>
                <span className="mt-1 block text-sm text-app-muted">
                  Empieza con imagen y elige el modo después.
                </span>
              </span>
            </button>

            {sessions.map((session) => {
              const previewUrl = getPreview(session);
              const isUnsynced = Boolean(session.media?.previewUrl?.startsWith('data:'));

              return (
                <article key={session.id} className="studio-surface wizard-card group relative">
                  <button
                    type="button"
                    onClick={() => handleSelectSession(session)}
                    className="block h-full w-full text-left"
                    aria-label={`Abrir sesión ${session.name}`}
                  >
                    <div className="relative h-36 overflow-hidden bg-app-inset">
                      {previewUrl ? (
                        <SmartImage src={previewUrl} alt="" className="size-full object-cover" />
                      ) : (
                        <div className="grid h-full place-items-center text-app-muted">
                          {getModeIcon(session.mode)}
                        </div>
                      )}
                      <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 studio-list-row px-2.5 py-1.5 text-xs font-semibold text-app-text">
                        {getModeIcon(session.mode)} {getModeLabel(session.mode)}
                      </span>
                      {session.isAnalyzed && (
                        <span
                          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg border border-app-success/20 bg-app-success/10 text-app-success"
                          title="Análisis completado"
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
                          {dateFormatter.format(session.updatedAt || session.timestamp)}
                        </span>
                        {isUnsynced && (
                          <span className="inline-flex items-center gap-1 text-app-warning">
                            <IconCloudOff className="h-3.5 w-3.5" /> Local
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      if (!isAnalyzing) void deleteSession(session.id);
                    }}
                    aria-label={`Mover ${session.name} a la papelera`}
                    className="studio-ghost-control wizard-danger absolute bottom-3 right-3"
                  >
                    <IconTrash className="h-4 w-4" />
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      </div>

      <AnimatePresence>
        {isDeletingWorkspace && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[210] grid place-items-center studio-scrim p-4"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) closeDeleteDialog();
            }}
          >
            <motion.div
              ref={deleteDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-workspace-title"
              tabIndex={-1}
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              className="studio-dialog w-full max-w-md p-6"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-app-danger/10 text-app-danger">
                <IconAlert className="h-5 w-5" />
              </span>
              <h2 id="delete-workspace-title" className="mt-5 wizard-section-title">
                Mover proyecto a la papelera
              </h2>
              <p className="mt-2 text-sm leading-6 text-app-muted">
                Se moverán “{activeWorkspace.name}” y sus {sessions.length}{' '}
                {sessions.length === 1 ? 'sesión asociada' : 'sesiones asociadas'}. Podrás
                restaurarlo desde Papelera.
              </p>
              <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  data-autofocus
                  onClick={closeDeleteDialog}
                  className="studio-ghost-control"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteWorkspace()}
                  className="studio-ghost-control wizard-danger"
                >
                  Mover a papelera
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
