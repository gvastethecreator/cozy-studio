import React from 'react';
import { useAppStore } from '../contexts/AppContext';
import { TrashItem } from '../types';
import { IconTrash, IconRotateCcw, IconBox, IconCode, IconPhoto, IconHistory } from './Icons';
import { ViewHeader } from './ViewHeader';

const RETENTION_DAYS = 15;

export const TrashView: React.FC = () => {
  const { trashItems, restoreTrashItem, permanentlyDeleteTrashItem, emptyTrash } = useAppStore();

  const getDaysRemaining = (deletedAt: number) => {
    const diff = Date.now() - deletedAt;
    return Math.max(0, RETENTION_DAYS - Math.floor(diff / (24 * 60 * 60 * 1000)));
  };

  const getItemIcon = (item: TrashItem) => {
    if (item.type === 'WORKSPACE') return <IconBox className="w-6 h-6 text-app-accent" />;
    if (item.type === 'SESSION') return <IconCode className="w-6 h-6 text-indigo-400" />;
    return <IconPhoto className="w-6 h-6 text-app-success" />;
  };

  const getItemName = (item: TrashItem) => {
    if (item.type === 'WORKSPACE' || item.type === 'SESSION') return item.data.name || 'Sin nombre';
    if (item.type === 'ASSET' && item.data.url) {
      if (item.data.url.startsWith('data:')) return 'Imagen Local';
      const parts = item.data.url.split('/');
      return parts[parts.length - 1] || 'Activo Visual';
    }
    return 'Elemento Desconocido';
  };

  return (
    <div className="h-full flex flex-col bg-app-base animate-fade-in w-full overflow-hidden relative">
      <ViewHeader
        icon={<IconTrash />}
        title="Papelera"
        subtitle={
          <>
            Conservamos los elementos durante {RETENTION_DAYS} días · {trashItems.length} en espera
          </>
        }
        colorClass="red"
        actions={
          trashItems.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    '¿Eliminar definitivamente todo lo que hay en la papelera? No podrás restaurarlo.',
                  )
                ) {
                  void emptyTrash();
                }
              }}
              className="studio-ghost-control wizard-danger"
            >
              <IconTrash className="w-4 h-4" /> Vaciar Papelera
            </button>
          )
        }
      />

      <div className="relative z-10 mx-auto w-full max-w-7xl flex-1 overflow-y-auto p-4 pt-0 custom-scrollbar sm:p-8 sm:pt-0">
        {trashItems.length === 0 ? (
          <div className="relative flex h-full min-h-80 flex-col items-center justify-center py-16 text-center">
            <div className="studio-well wizard-empty flex max-w-md flex-col items-center">
              <IconHistory className="h-12 w-12 text-app-muted" />
              <h3 className="mt-5 text-lg font-bold text-app-text">La papelera está vacía</h3>
              <p className="mt-2 text-sm leading-6 text-app-muted">
                Los proyectos, sesiones y activos eliminados aparecerán aquí antes de borrarse
                definitivamente.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {trashItems.map((item) => {
              const days = getDaysRemaining(item.deletedAt);
              return (
                <div key={item.id} className="studio-surface wizard-card flex min-w-0 flex-col p-4">
                  <div className="flex justify-between items-start mb-6">
                    <div className="p-3 bg-app-inset rounded-xl border border-app-line">
                      {getItemIcon(item)}
                    </div>
                    <div className="flex flex-col items-end">
                      <span
                        className={`text-xs font-black uppercase tracking-tighter ${days < 3 ? 'text-app-danger' : 'text-app-muted'}`}
                      >
                        {days <= 0 ? 'Expirando' : `Expira en ${days} d`}
                      </span>
                      <div className="w-20 h-1 bg-app-surface rounded-full mt-1.5 overflow-hidden">
                        <div
                          className={`h-full ${days < 3 ? 'bg-red-500 animate-pulse' : 'bg-brand-500'}`}
                          style={{ width: `${(days / RETENTION_DAYS) * 100}%` }}
                        ></div>
                      </div>
                    </div>
                  </div>
                  <h3 className="mb-1 font-semibold text-app-text [overflow-wrap:anywhere]">
                    {getItemName(item)}
                  </h3>
                  <p className="mb-4 text-xs text-app-muted">
                    TIPO: {item.type} • ID: {item.id.split('-').pop()}
                  </p>
                  <div className="mt-auto pt-4 border-t border-app-line flex gap-2">
                    <button
                      onClick={() => restoreTrashItem(item)}
                      className="studio-ghost-control flex-1"
                    >
                      <IconRotateCcw className="w-3.5 h-3.5" /> Restaurar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `¿Eliminar definitivamente «${getItemName(item)}»? No podrás restaurarlo.`,
                          )
                        ) {
                          void permanentlyDeleteTrashItem(item.id);
                        }
                      }}
                      className="studio-ghost-control wizard-danger"
                      aria-label={`Eliminar definitivamente ${getItemName(item)}`}
                    >
                      <IconTrash className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
