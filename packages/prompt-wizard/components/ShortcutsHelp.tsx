import React from 'react';
import { useDialogFocus } from '../../../hooks/useDialogFocus';

interface ShortcutsHelpProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { key: 'Ctrl / ⌘ + /', action: 'Mostrar atajos' },
  { key: 'Esc', action: 'Cerrar el diálogo activo' },
];

export const ShortcutsHelp: React.FC<ShortcutsHelpProps> = ({ isOpen, onClose }) => {
  const dialogRef = useDialogFocus(isOpen, onClose, undefined, '[data-autofocus]');

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby="shortcuts-title"
      className="studio-modal studio-scrim flex items-center justify-center p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="studio-dialog relative w-full max-w-lg p-4 sm:p-6">
        <h2 id="shortcuts-title" className="studio-dialog-title mb-4 pr-10">
          Atajos de Teclado
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          {SHORTCUTS.map((s, i) => (
            <div
              key={i}
              className="flex items-center justify-between p-3 rounded-lg bg-app-surface border border-app-line group hover:border-brand-500/30 transition-colors"
            >
              <span className="text-app-muted font-medium group-hover:text-app-text">
                {s.action}
              </span>
              <kbd className="px-2 py-1 bg-app-surface border border-app-line rounded text-xs font-mono text-app-accent shadow-sm">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>

        <button
          data-autofocus
          type="button"
          onClick={onClose}
          aria-label="Cerrar ayuda de atajos"
          className="studio-ghost-control absolute right-3 top-3"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </div>
    </dialog>
  );
};
