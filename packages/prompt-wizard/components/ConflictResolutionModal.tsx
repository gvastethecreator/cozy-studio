import { logger } from '../lib/logger';

import React, { useState } from 'react';
import { Workspace } from '../types';
import { IconAlert, IconMerge, IconClock, IconCode, IconEdit } from './Icons';
import { motion } from 'motion/react';

interface ConflictResolutionModalProps {
  conflicts: { name: string; workspaces: Workspace[] }[];
  onResolveMerge: (targetId: string, sourceId: string) => Promise<void>;
  onResolveRename: (id: string, newName: string) => Promise<void>;
  onResolveDelete: (id: string) => Promise<void>;
  onClose: () => void;
}

export const ConflictResolutionModal: React.FC<ConflictResolutionModalProps> = ({
  conflicts,
  onResolveMerge,
  onResolveRename,
  onResolveDelete,
  onClose,
}) => {
  const [currentConflictIndex, setCurrentConflictIndex] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [renameMap, setRenameMap] = useState<Record<string, string>>({});

  const currentConflict = conflicts[currentConflictIndex];

  // Si no hay más conflictos, cerrar
  if (!currentConflict) {
    onClose();
    return null;
  }

  const handleNext = () => {
    if (currentConflictIndex < conflicts.length - 1) {
      setCurrentConflictIndex((prev) => prev + 1);
    } else {
      onClose();
    }
  };

  const executeAction = async (action: () => Promise<void>) => {
    setIsProcessing(true);
    try {
      await action();
      // Wait a bit for animation
      setTimeout(() => {
        setIsProcessing(false);
        handleNext();
      }, 500);
    } catch (e) {
      setIsProcessing(false);
      logger.error('Merge failed.', e);
    }
  };

  const workspaces = currentConflict.workspaces.sort((a, b) => b.updatedAt - a.updatedAt);
  const primary = workspaces[0]; // Most recent
  const secondary = workspaces[1]; // Older or duplicate

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center studio-scrim backdrop-blur-md p-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-4xl bg-app-surface border border-app-danger/30 rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(220,38,38,0.1)] flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="p-6 border-b border-app-line bg-app-danger/5 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-app-danger/10 rounded-xl text-app-danger border border-app-danger/20">
              <IconAlert className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-black text-app-text uppercase tracking-widest">
                Conflicto de Nombres
              </h2>
              <p className="text-xs text-app-danger font-mono uppercase tracking-wider">
                Detectados {conflicts.length} proyectos duplicados. Resolviendo{' '}
                {currentConflictIndex + 1} de {conflicts.length}.
              </p>
            </div>
          </div>
          <div className="px-4 py-1.5 bg-app-inset rounded-full border border-app-line text-xs font-mono text-app-muted">
            Caso: "{currentConflict.name}"
          </div>
        </div>

        {/* Comparison Body */}
        <div className="flex-1 overflow-y-auto p-8 grid grid-cols-1 md:grid-cols-2 gap-8 relative">
          {/* Primary Option */}
          <div className="relative group rounded-2xl border-2 border-app-success/30 bg-app-success/5 p-6 flex flex-col gap-4 hover:bg-app-success/10 transition-colors">
            <div className="absolute -top-3 left-6 px-3 py-1 bg-app-surface border border-app-success/50 text-app-success text-xs font-black uppercase tracking-widest rounded-full">
              Recomendado (Más Reciente)
            </div>

            <div className="flex justify-between items-start">
              <div>
                <h3 className="text-xl font-bold text-app-text mb-1">{primary.name}</h3>
                <p className="text-xs text-app-muted font-mono">ID: {primary.id}</p>
              </div>
              <span className="text-xs font-black bg-emerald-500 text-black px-2 py-1 rounded">
                V{primary.version}
              </span>
            </div>

            <div className="space-y-2 py-4 border-t border-app-line border-b">
              <div className="flex justify-between text-xs">
                <span className="text-app-muted flex items-center gap-2">
                  <IconCode className="w-3 h-3" /> Sesiones
                </span>
                <span className="text-app-text font-mono">{primary.sessions.length}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-app-muted flex items-center gap-2">
                  <IconClock className="w-3 h-3" /> Actualizado
                </span>
                <span className="text-app-text font-mono">
                  {new Date(primary.updatedAt).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="mt-auto space-y-3">
              <button
                onClick={() => executeAction(() => onResolveDelete(secondary.id))}
                disabled={isProcessing}
                className="w-full py-3 bg-app-surface hover:bg-emerald-600 hover:text-app-text text-app-text rounded-xl text-xs font-black uppercase tracking-widest transition-all"
              >
                Mantener este (Eliminar otro)
              </button>
            </div>
          </div>

          {/* Secondary Option */}
          <div className="relative group rounded-2xl border-2 border-app-line bg-app-surface p-6 flex flex-col gap-4">
            <div className="absolute -top-3 left-6 px-3 py-1 bg-app-surface border border-app-line text-app-muted text-xs font-black uppercase tracking-widest rounded-full">
              Conflicto (Más Antiguo)
            </div>

            <div className="flex justify-between items-start">
              <div className="w-full">
                <input
                  value={renameMap[secondary.id] || secondary.name}
                  onChange={(e) => setRenameMap({ ...renameMap, [secondary.id]: e.target.value })}
                  className="w-full bg-app-inset border-b border-app-line text-app-text font-bold text-lg focus:border-brand-500 outline-none pb-1"
                  placeholder="Renombrar..."
                />
                <p className="text-xs text-app-muted font-mono mt-1">ID: {secondary.id}</p>
              </div>
            </div>

            <div className="space-y-2 py-4 border-t border-app-line border-b">
              <div className="flex justify-between text-xs">
                <span className="text-app-muted flex items-center gap-2">
                  <IconCode className="w-3 h-3" /> Sesiones
                </span>
                <span className="text-app-text font-mono">{secondary.sessions.length}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-app-muted flex items-center gap-2">
                  <IconClock className="w-3 h-3" /> Actualizado
                </span>
                <span className="text-app-text font-mono">
                  {new Date(secondary.updatedAt).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="mt-auto space-y-3">
              <button
                onClick={() =>
                  executeAction(() =>
                    onResolveRename(
                      secondary.id,
                      renameMap[secondary.id] || `${secondary.name} (Copy)`,
                    ),
                  )
                }
                disabled={isProcessing}
                className="w-full py-3 bg-app-surface hover:bg-[var(--wb-accent-fill)] hover:text-[var(--wb-on-fill)] text-app-text rounded-xl text-xs font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2"
              >
                <IconEdit className="w-3 h-3" /> Renombrar y Conservar
              </button>
            </div>
          </div>

          {/* Merge Action (Center) */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
            <button
              onClick={() => executeAction(() => onResolveMerge(primary.id, secondary.id))}
              disabled={isProcessing}
              className="w-16 h-16 rounded-full bg-[var(--wb-accent-fill)] hover:bg-[var(--wb-accent-fill)] text-[var(--wb-on-fill)] shadow-[0_0_30px_rgba(20,184,166,0.4)] flex items-center justify-center border-4 border-[#09090b] transition-transform hover:scale-110 active:scale-95"
              title="Fusionar Todo en el Principal"
            >
              {isProcessing ? (
                <IconClock className="w-6 h-6 animate-spin" />
              ) : (
                <IconMerge className="w-6 h-6" />
              )}
            </button>
            <span className="absolute top-full mt-2 left-1/2 -translate-x-1/2 text-xs font-black text-app-accent uppercase tracking-widest whitespace-nowrap bg-app-inset px-2 py-1 rounded">
              Fusionar Datos
            </span>
          </div>
        </div>

        <div className="p-6 border-t border-app-line bg-app-surface flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-6 py-3 text-xs font-black text-app-muted hover:text-app-text uppercase transition-colors"
          >
            Ignorar por ahora
          </button>
        </div>
      </motion.div>
    </div>
  );
};
