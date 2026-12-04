import { navigateWizard, readWizardNavigation } from '../store/navigation';
import React, { useMemo } from 'react';
import { SessionMode, Session } from '../types';
import {
  IconHome,
  IconFlask,
  IconPlus,
  IconFilm,
  IconLoader,
  IconCloudOff,
  IconPhoto,
  IconCrosshair,
} from './Icons';
import { Tooltip } from './Tooltip';
import { useAppStore } from '../contexts/AppContext';
import { SmartImage } from './ui/SmartImage';
import { runViewTransition } from '../utils/viewTransition';

export const WorkspaceRail: React.FC = () => {
  const {
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    createNewSession,
    isAnalyzing,
    currentSessionId,
  } = useAppStore();

  const handleWorkspaceClick = (id: string) => {
    if (isAnalyzing) return;

    runViewTransition(() => {
      navigateWizard({ project: id, session: null, view: SessionMode.SESSIONS });
    });
  };

  const handleSessionClick = (session: Session) => {
    if (isAnalyzing) return;
    runViewTransition(() => {
      navigateWizard({ ...readWizardNavigation(), session: session.id, view: session.mode });
    });
  };

  const workspaceSessionThumbnails = useMemo(() => {
    if (!activeWorkspace) return [];
    const sortedSessions = [...activeWorkspace.sessions].sort((a, b) => b.timestamp - a.timestamp);

    return sortedSessions.map((session) => {
      let thumbnail = session.media?.previewUrl || session.media?.thumbnail;
      if (!thumbnail && session.results.length > 0) {
        const resWithImg = session.results.find((r) => r.generatedImage);
        if (resWithImg) thumbnail = resWithImg.generatedImage;
      }
      if (!thumbnail && session.labChat) {
        const msgWithImg = session.labChat.find(
          (m) => m.generatedImage || (m.attachments && m.attachments[0]?.previewUrl),
        );
        if (msgWithImg) {
          thumbnail = msgWithImg.generatedImage || msgWithImg.attachments?.[0]?.previewUrl;
        }
      }

      return {
        id: session.id,
        name: session.name,
        mode: session.mode,
        thumbnail,
        isActive: session.id === currentSessionId,
        timestamp: session.timestamp,
        obj: session,
      };
    });
  }, [activeWorkspace, currentSessionId]);

  return (
    <nav aria-label="Proyectos y sesiones" className="studio-surface wizard-workspace-rail">
      <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto overscroll-contain px-1 py-1">
        {/* WORKSPACE AVATARS */}
        <div className="flex w-full shrink-0 flex-col items-center gap-2">
          {workspaces.map((ws) => {
            const latestMediaSession = ws.sessions.find(
              (s) => s.media?.previewUrl || s.labChat?.some((m) => m.generatedImage),
            );
            let coverImage = latestMediaSession?.media?.previewUrl;

            if (!coverImage && latestMediaSession?.labChat) {
              const msgWithImage = latestMediaSession.labChat.find((m) => m.generatedImage);
              if (msgWithImage) coverImage = msgWithImage.generatedImage;
            }

            return (
              <div key={ws.id} className="group relative flex w-full justify-center">
                <Tooltip content={ws.name}>
                  <button
                    onClick={() => handleWorkspaceClick(ws.id)}
                    type="button"
                    aria-label={`Abrir proyecto ${ws.name}${ws.isDirty ? ' (cambios locales)' : ''}`}
                    aria-current={activeWorkspaceId === ws.id ? 'true' : undefined}
                    disabled={isAnalyzing}
                    className="studio-ghost-control wizard-rail-tile group relative"
                  >
                    {coverImage ? (
                      <>
                        <SmartImage
                          src={coverImage}
                          alt=""
                          className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                        />
                        <div
                          className="absolute bottom-1 right-1 w-2.5 h-2.5 rounded-full ring-1 ring-black shadow-md"
                          style={{ backgroundColor: ws.color }}
                        ></div>
                      </>
                    ) : (
                      <span className="font-semibold">
                        {ws.name?.substring(0, 2).toUpperCase() || 'WS'}
                      </span>
                    )}
                  </button>
                </Tooltip>

                {ws.isDirty && (
                  <span
                    className="studio-list-row pointer-events-none absolute right-0 top-0 text-app-warning"
                    title="Cambios guardados solo en este equipo"
                  >
                    <IconCloudOff className="size-3" aria-hidden="true" />
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* SESSIONS FILMSTRIP */}
        {activeWorkspaceId && (
          <>
            <div className="h-px w-8 shrink-0 bg-app-line" />
            <div className="flex w-full flex-col items-center gap-2 py-1">
              {workspaceSessionThumbnails.map((item) => (
                <Tooltip key={item.id} content={item.name}>
                  <button
                    type="button"
                    aria-label={`Abrir sesión ${item.name}`}
                    aria-current={item.isActive ? 'page' : undefined}
                    disabled={isAnalyzing}
                    onClick={() => handleSessionClick(item.obj)}
                    className="studio-ghost-control wizard-rail-tile group relative"
                  >
                    {item.thumbnail ? (
                      <SmartImage
                        src={item.thumbnail}
                        className={`w-full h-full object-cover ${item.isActive ? 'opacity-100' : 'opacity-60 group-hover:opacity-100'}`}
                        alt=""
                      />
                    ) : (
                      <div
                        className={`flex size-full items-center justify-center ${item.isActive ? 'text-app-accent' : 'text-app-muted group-hover:text-app-muted'}`}
                      >
                        {item.mode === SessionMode.LABORATORY ? (
                          <IconFlask className="w-4 h-4" />
                        ) : item.mode === SessionMode.VIDEO_ANALYZER ? (
                          <IconFilm className="w-4 h-4" />
                        ) : item.mode === SessionMode.EXTRACTOR ? (
                          <IconCrosshair className="w-4 h-4" />
                        ) : (
                          <IconPhoto className="w-4 h-4" />
                        )}
                      </div>
                    )}
                    {item.isActive && (
                      <div className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-app-accent"></div>
                    )}
                  </button>
                </Tooltip>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="flex w-full shrink-0 flex-col items-center gap-2 border-t border-app-line pt-2">
        {activeWorkspaceId && (
          <Tooltip content="Nueva sesión">
            <button
              onClick={() => {
                if (!isAnalyzing) void createNewSession();
              }}
              type="button"
              aria-label="Nueva sesión"
              disabled={isAnalyzing}
              className="studio-ghost-control"
            >
              {isAnalyzing ? (
                <IconLoader className="w-4 h-4 animate-spin" />
              ) : (
                <IconPlus className="w-4 h-4" />
              )}
            </button>
          </Tooltip>
        )}
        <Tooltip content="Volver a proyectos">
          <button
            onClick={() =>
              runViewTransition(() =>
                navigateWizard({ project: null, session: null, view: SessionMode.SESSIONS }),
              )
            }
            type="button"
            aria-label="Volver a proyectos"
            className="studio-ghost-control"
          >
            <IconHome className="size-4" />
          </button>
        </Tooltip>
      </div>
    </nav>
  );
};
