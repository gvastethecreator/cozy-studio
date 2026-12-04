import React from 'react';
import { SessionMode } from '../types';
import {
  IconCode,
  IconCrosshair,
  IconGrid,
  IconKeyboard,
  IconPhoto,
  IconSettings,
  IconSidebar,
  IconSparkles,
  IconTrash,
} from './Icons';
import { useAppStore } from '../contexts/AppContext';

interface AppHeaderProps {
  onSwitchMode: (mode: SessionMode) => void;
  onToggleSettings: () => void;
  onToggleShortcuts: () => void;
  onCycleTheme: () => void;
  appearanceAction?: React.ReactNode;
}

const NAV_ITEMS = [
  { id: SessionMode.SESSIONS, label: 'Proyecto', icon: IconGrid },
  { id: SessionMode.ANALYZER, label: 'Imagen', icon: IconCode },
  {
    id: SessionMode.EXTRACTOR,
    label: 'Extractor',
    icon: IconCrosshair,
  },
  { id: SessionMode.GALLERY, label: 'Archivo', icon: IconPhoto },
  { id: SessionMode.TRASH, label: 'Papelera', icon: IconTrash },
];

export const AppHeader: React.FC<AppHeaderProps> = ({
  onSwitchMode,
  onToggleSettings,
  onToggleShortcuts,
  onCycleTheme,
  appearanceAction,
}) => {
  const { viewMode, activeWorkspaceId, isInspectorOpen, toggleInspector } = useAppStore();

  const isInspectorVisible = [SessionMode.ANALYZER, SessionMode.EXTRACTOR].includes(viewMode);

  const utilityButton = 'studio-ghost-control wizard-toolbar-icon';

  return (
    <header className="studio-bar relative z-[150] shrink-0">
      <div className="wizard-toolbar">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onCycleTheme}
            aria-label="Cambiar tema de color"
            className="studio-ghost-control min-w-0 font-semibold"
          >
            <IconSparkles className="size-4 text-app-accent" aria-hidden="true" />
            <span className="hidden truncate md:block">Prompt Wizard</span>
          </button>

          <button
            type="button"
            onClick={onToggleSettings}
            className="studio-ghost-control wizard-library-action"
            title="Configurar la biblioteca local y los agentes"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-brand-400" aria-hidden="true" />
            Biblioteca local
          </button>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            onClick={onToggleShortcuts}
            aria-label="Mostrar atajos de teclado"
            title="Atajos de teclado"
            className={`${utilityButton} wizard-tablet-action`}
          >
            <IconKeyboard className="h-4 w-4" />
          </button>

          {isInspectorVisible && (
            <button
              type="button"
              onClick={toggleInspector}
              aria-label={isInspectorOpen ? 'Cerrar inspector' : 'Abrir inspector'}
              aria-pressed={isInspectorOpen}
              data-analysis-return-focus
              title="Inspector"
              className={`${utilityButton}`}
            >
              <IconSidebar className="h-4 w-4" />
            </button>
          )}

          {appearanceAction}
          <button
            type="button"
            onClick={onToggleSettings}
            aria-label="Abrir configuración"
            title="Configuración"
            className={utilityButton}
          >
            <IconSettings className="h-4 w-4" />
          </button>
        </div>
      </div>

      {activeWorkspaceId && (
        <nav aria-label="Herramientas" className="wizard-nav">
          <div className="flex items-stretch gap-1 overflow-x-auto px-2 sm:px-4">
            {NAV_ITEMS.map((item) => {
              const isActive = viewMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSwitchMode(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`studio-tab min-w-max gap-2 ${isActive ? 'is-active' : ''}`}
                >
                  <item.icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
};
