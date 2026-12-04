import { navigateWizard } from '../store/navigation';
import React from 'react';
import { SessionMode, Workspace } from '../types';
import {
  IconBox,
  IconChevronRight,
  IconGrid,
  IconPlus,
  IconSettings,
  IconSparkles,
  IconTrash,
  IconZap,
} from './Icons';
import { useAppStore } from '../contexts/AppContext';
import { SmartImage } from './ui/SmartImage';
import { runViewTransition } from '../utils/viewTransition';

interface WelcomeScreenProps {
  onShowSettings?: () => void;
  appearanceAction?: React.ReactNode;
}

const dateFormatter = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onShowSettings,
  appearanceAction,
}) => {
  const { workspaces, createWorkspace, deleteWorkspace, startQuickAnalysis } = useAppStore();

  const handleDelete = (event: React.MouseEvent, workspace: Workspace) => {
    event.preventDefault();
    event.stopPropagation();
    if (window.confirm(`¿Mover el proyecto "${workspace.name}" a la papelera?`)) {
      void deleteWorkspace(workspace.id);
    }
  };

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
        <header className="studio-bar wizard-toolbar">
          <span className="flex items-center gap-2 font-semibold">
            <IconSparkles className="size-4 text-app-accent" aria-hidden="true" />
            Prompt Wizard
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {appearanceAction}
            <button
              type="button"
              onClick={onShowSettings}
              aria-label="Abrir configuración"
              className="studio-ghost-control"
            >
              <IconSettings className="size-4" />
              <span className="hidden sm:inline">Configuración</span>
            </button>
          </div>
        </header>

        <main className="wizard-content">
          <section aria-labelledby="start-title">
            <h1 id="start-title" className="wizard-heading">
              Analiza referencias visuales
            </h1>
            <p className="mt-1 text-app-muted">
              Extrae decisiones técnicas y crea prompts reutilizables a partir de tus imágenes.
            </p>

            <div className="wizard-start-grid">
              <button
                type="button"
                onClick={() => void startQuickAnalysis()}
                className="studio-list-row wizard-start-action"
                data-primary="true"
              >
                <span className="wizard-action-icon">
                  <IconZap className="size-4" />
                </span>
                <span>
                  <strong className="block font-semibold">Analizar contenido</strong>
                  <span className="mt-1 block text-app-muted">
                    Carga una imagen y abre el inspector.
                  </span>
                </span>
                <IconChevronRight className="ml-auto size-4 shrink-0 text-app-accent" />
              </button>

              <button
                type="button"
                onClick={() => void createWorkspace()}
                className="studio-list-row wizard-start-action"
              >
                <span className="wizard-action-icon">
                  <IconPlus className="size-4" />
                </span>
                <span>
                  <strong className="block font-semibold">Crear proyecto</strong>
                  <span className="mt-1 block text-app-muted">
                    Agrupa sesiones, referencias y resultados.
                  </span>
                </span>
                <IconChevronRight className="ml-auto size-4 shrink-0 text-app-muted" />
              </button>
            </div>
          </section>

          <section aria-labelledby="recent-title" className="wizard-section">
            <h2 id="recent-title" className="wizard-section-title">
              Proyectos recientes
            </h2>

            {workspaces.length === 0 ? (
              <div className="studio-well wizard-empty">
                <div>
                  <IconBox className="mx-auto h-8 w-8 text-app-muted" />
                  <p className="mt-4 font-semibold text-app-text">Todavía no hay proyectos</p>
                  <p className="mt-1 text-sm text-app-muted">
                    Crea uno para conservar análisis y prompts relacionados.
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
                        aria-label={`Abrir proyecto ${workspace.name}`}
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
                              {workspace.sessions.length}{' '}
                              {workspace.sessions.length === 1 ? 'sesión' : 'sesiones'} ·{' '}
                              {dateFormatter.format(workspace.updatedAt)}
                            </p>
                          </div>
                          <IconChevronRight className="h-5 w-5 shrink-0 text-app-muted transition-transform group-hover:translate-x-1 group-hover:text-app-text" />
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={(event) => handleDelete(event, workspace)}
                        aria-label={`Mover ${workspace.name} a la papelera`}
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
    </div>
  );
};
