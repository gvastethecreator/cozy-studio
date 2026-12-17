import React from 'react';
import { useT } from '../../../lib/i18n';
import { SessionMode } from '../types';
import { navigateWizard, readWizardNavigation } from '../store/navigation';
import { runViewTransition } from '../utils/viewTransition';
import {
  IconChevronRight,
  IconKeyboard,
  IconList,
  IconSettings,
  IconSidebar,
  IconSparkles,
  IconTrash,
} from './Icons';
import { useAppStore } from '../contexts/AppContext';
import { openPromptWizardSettings } from '../lib/openSettings';
import { BetaBadge } from '../../../components/ui/BetaBadge';

interface AppHeaderProps {
  onSwitchMode: (mode: SessionMode) => void;
  onToggleShortcuts: () => void;
  /** Only the standalone page has no Cozy bar above it, so only it offers a theme toggle. */
  appearanceAction?: React.ReactNode;
  /** Inside Studio the bar above already names the view, so the brand keeps only its mark. */
  standalone?: boolean;
}

/**
 * The one Prompt Wizard bar. Route (Projects › Project › Session), Prompts and Settings.
 * The brand does nothing and the theme is Cozy's.
 */
export const AppHeader: React.FC<AppHeaderProps> = ({
  onSwitchMode,
  onToggleShortcuts,
  appearanceAction,
  standalone = false,
}) => {
  const { t } = useT();
  const {
    viewMode,
    activeWorkspaceId,
    activeWorkspace,
    currentSession,
    isInspectorOpen,
    toggleInspector,
    isAnalyzing,
  } = useAppStore();

  const go = (project: string | null) =>
    runViewTransition(() => navigateWizard({ project, session: null, view: SessionMode.SESSIONS }));

  const inSession = viewMode === SessionMode.ANALYZER && !!currentSession;
  const crumbs: { key: string; label: string; onClick?: () => void }[] = [
    {
      key: 'projects',
      label: t('promptWizard.shell.bar.projects'),
      onClick: activeWorkspaceId || viewMode === SessionMode.TRASH ? () => go(null) : undefined,
    },
  ];
  if (viewMode === SessionMode.TRASH) {
    crumbs.push({ key: 'trash', label: t('promptWizard.shell.bar.trash') });
  } else if (activeWorkspace) {
    crumbs.push({
      key: 'project',
      label: activeWorkspace.name || t('promptWizard.shell.bar.untitledProject'),
      onClick:
        viewMode === SessionMode.SESSIONS ? undefined : () => go(readWizardNavigation().project),
    });
    if (inSession)
      crumbs.push({
        key: 'session',
        label: currentSession.name || t('promptWizard.shell.bar.untitledSession'),
      });
  }

  const utilityButton = 'studio-ghost-control wizard-toolbar-icon';

  return (
    <header className="studio-bar relative z-[150] shrink-0">
      <div className="wizard-toolbar">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="flex shrink-0 items-center gap-2 px-1 font-semibold">
            <IconSparkles className="size-4 text-app-accent" aria-hidden="true" />
            <span className={standalone ? 'hidden md:block' : 'sr-only'}>
              {t('promptWizard.shell.bar.label')}
            </span>
            {standalone ? <BetaBadge /> : null}
          </span>
          <nav aria-label={t('promptWizard.shell.bar.route')} className="min-w-0">
            <ol className="flex min-w-0 items-center gap-1 text-sm">
              {crumbs.map((crumb, index) => {
                const last = index === crumbs.length - 1;
                return (
                  <li key={crumb.key} className="flex min-w-0 items-center gap-1">
                    {index > 0 && <IconChevronRight className="size-3.5 shrink-0 text-app-muted" />}
                    {crumb.onClick && !last ? (
                      <button
                        type="button"
                        onClick={crumb.onClick}
                        disabled={isAnalyzing}
                        title={crumb.label}
                        className="wizard-crumb min-w-0 rounded-[var(--wb-radius)] text-app-muted hover:bg-app-inset hover:text-app-text"
                      >
                        {crumb.label}
                      </button>
                    ) : (
                      <span
                        aria-current={last ? 'page' : undefined}
                        title={crumb.label}
                        className={`wizard-crumb min-w-0 ${last ? 'font-semibold text-app-text' : 'text-app-muted'}`}
                      >
                        {crumb.label}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {activeWorkspaceId && (
            <button
              type="button"
              onClick={() => onSwitchMode(SessionMode.PROMPTS)}
              disabled={isAnalyzing}
              aria-current={viewMode === SessionMode.PROMPTS ? 'page' : undefined}
              aria-label={t('promptWizard.shell.bar.prompts')}
              className={`studio-tab min-w-max gap-2 ${viewMode === SessionMode.PROMPTS ? 'is-active' : ''}`}
            >
              <IconList className="h-4 w-4" />
              <span className="hidden xl:inline">{t('promptWizard.shell.bar.prompts')}</span>
            </button>
          )}

          {viewMode !== SessionMode.TRASH && (
            <button
              type="button"
              onClick={() => onSwitchMode(SessionMode.TRASH)}
              disabled={isAnalyzing}
              aria-label={t('promptWizard.shell.bar.trash')}
              className={utilityButton}
            >
              <IconTrash className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleShortcuts}
            aria-label={t('promptWizard.shell.bar.shortcuts')}
            className={`${utilityButton} wizard-tablet-action`}
          >
            <IconKeyboard className="h-4 w-4" />
          </button>

          {viewMode === SessionMode.ANALYZER && (
            <button
              type="button"
              onClick={toggleInspector}
              aria-label={
                isInspectorOpen
                  ? t('promptWizard.shell.bar.inspectorClose')
                  : t('promptWizard.shell.bar.inspectorOpen')
              }
              data-icon-action={isInspectorOpen ? '' : undefined}
              aria-pressed={isInspectorOpen}
              data-analysis-return-focus
              className={utilityButton}
            >
              <IconSidebar className="h-4 w-4" />
            </button>
          )}

          {appearanceAction}
          <button
            type="button"
            onClick={openPromptWizardSettings}
            aria-label={t('promptWizard.shell.bar.settingsLabel')}
            className={utilityButton}
          >
            <IconSettings className="h-4 w-4" />
            <span className="hidden xl:inline">{t('promptWizard.shell.bar.settings')}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
