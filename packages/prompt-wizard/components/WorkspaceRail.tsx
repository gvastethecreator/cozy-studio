import { useT } from '../../../lib/i18n';
import { navigateWizard, readWizardNavigation } from '../store/navigation';
import { openNewSession } from '../store/intake';
import React, { useMemo } from 'react';
import { SessionMode, Session } from '../types';
import { IconHome, IconPlus, IconLoader, IconPhoto } from './Icons';
import { Tooltip } from './Tooltip';
import { useAppStore } from '../contexts/AppContext';
import { SmartImage } from './ui/SmartImage';
import { runViewTransition } from '../utils/viewTransition';

export const WorkspaceRail: React.FC = () => {
  const { t } = useT();
  const { workspaces, activeWorkspaceId, activeWorkspace, isAnalyzing, currentSessionId } =
    useAppStore();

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

      return {
        id: session.id,
        name: session.name,
        thumbnail,
        isActive: session.id === currentSessionId,
        timestamp: session.timestamp,
        obj: session,
      };
    });
  }, [activeWorkspace, currentSessionId]);

  return (
    <nav
      aria-label={t('promptWizard.shell.rail.label')}
      className="studio-surface wizard-workspace-rail"
    >
      <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto overscroll-contain px-1 py-1">
        {/* WORKSPACE AVATARS */}
        <div className="flex w-full shrink-0 flex-col items-center gap-2">
          {workspaces.map((ws) => {
            const coverImage = ws.sessions.find((s) => s.media?.previewUrl)?.media?.previewUrl;

            return (
              <div key={ws.id} className="group relative flex w-full justify-center">
                <Tooltip content={ws.name}>
                  <button
                    onClick={() => handleWorkspaceClick(ws.id)}
                    type="button"
                    aria-label={t('promptWizard.shell.rail.openProject', { name: ws.name })}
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
                        {ws.name?.substring(0, 2).toUpperCase() ||
                          t('promptWizard.shell.workspaceInitials')}
                      </span>
                    )}
                  </button>
                </Tooltip>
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
                    aria-label={t('promptWizard.shell.rail.openSession', { name: item.name })}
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
                        <IconPhoto className="w-4 h-4" />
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
          <Tooltip content={t('promptWizard.shell.rail.newSession')}>
            <button
              onClick={() => {
                if (!isAnalyzing) void openNewSession();
              }}
              type="button"
              aria-label={t('promptWizard.shell.rail.newSession')}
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
        <Tooltip content={t('promptWizard.shell.rail.backToProjects')}>
          <button
            onClick={() =>
              runViewTransition(() =>
                navigateWizard({ project: null, session: null, view: SessionMode.SESSIONS }),
              )
            }
            type="button"
            aria-label={t('promptWizard.shell.rail.backToProjects')}
            className="studio-ghost-control"
          >
            <IconHome className="size-4" />
          </button>
        </Tooltip>
      </div>
    </nav>
  );
};
