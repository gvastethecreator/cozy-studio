import React, { useState } from 'react';
import { useT } from '../../../lib/i18n';
import { useAppStore } from '../contexts/AppContext';
import { TrashItem } from '../types';
import { IconTrash, IconRotateCcw, IconBox, IconCode, IconPhoto, IconHistory } from './Icons';
import { ConfirmDialog } from './ConfirmDialog';
import { ViewHeader } from './ViewHeader';

const RETENTION_DAYS = 15;

type Pending = { kind: 'all' } | { kind: 'one'; item: TrashItem };

export const TrashView: React.FC = () => {
  const { t } = useT();
  const { trashItems, restoreTrashItem, permanentlyDeleteTrashItem, emptyTrash } = useAppStore();
  const [pending, setPending] = useState<Pending | null>(null);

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
    if (item.type === 'WORKSPACE' || item.type === 'SESSION')
      return item.data.name || t('promptWizard.shell.trash.unnamed');
    if (item.type === 'ASSET' && item.data.url) {
      if (item.data.url.startsWith('data:')) return t('promptWizard.shell.trash.localImage');
      const parts = item.data.url.split('/');
      return parts[parts.length - 1] || t('promptWizard.shell.trash.visualAsset');
    }
    return t('promptWizard.shell.trash.unknown');
  };

  return (
    <div className="h-full flex flex-col bg-app-base animate-fade-in w-full overflow-hidden relative">
      <ViewHeader
        icon={<IconTrash />}
        title={t('promptWizard.shell.trash.title')}
        subtitle={t('promptWizard.shell.trash.subtitle', {
          days: RETENTION_DAYS,
          count: trashItems.length,
        })}
        colorClass="red"
        actions={
          trashItems.length > 0 && (
            <button
              type="button"
              onClick={() => setPending({ kind: 'all' })}
              className="studio-ghost-control wizard-danger"
            >
              <IconTrash className="w-4 h-4" /> {t('promptWizard.shell.trash.emptyAll')}
            </button>
          )
        }
      />

      <div className="relative z-10 mx-auto w-full max-w-7xl flex-1 overflow-y-auto p-4 pt-0 custom-scrollbar sm:p-8 sm:pt-0">
        {trashItems.length === 0 ? (
          <div className="relative flex h-full min-h-80 flex-col items-center justify-center py-16 text-center">
            <div className="studio-well wizard-empty flex max-w-md flex-col items-center">
              <IconHistory className="h-12 w-12 text-app-muted" />
              <h3 className="mt-5 text-lg font-bold text-app-text">
                {t('promptWizard.shell.trash.emptyTitle')}
              </h3>
              <p className="mt-2 text-sm leading-6 text-app-muted">
                {t('promptWizard.shell.trash.emptyBody')}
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
                        className={`text-xs font-semibold ${days < 3 ? 'text-app-danger' : 'text-app-muted'}`}
                      >
                        {days <= 0
                          ? t('promptWizard.shell.trash.expiring')
                          : t('promptWizard.shell.trash.expiresIn', { days })}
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
                    {t(`promptWizard.shell.trash.kind.${item.type}`)}
                  </p>
                  <div className="mt-auto pt-4 border-t border-app-line flex gap-2">
                    <button
                      type="button"
                      onClick={() => restoreTrashItem(item)}
                      className="studio-ghost-control flex-1"
                    >
                      <IconRotateCcw className="w-3.5 h-3.5" />{' '}
                      {t('promptWizard.shell.trash.restore')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPending({ kind: 'one', item })}
                      className="studio-ghost-control wizard-danger"
                      aria-label={t('promptWizard.shell.trash.deleteForever', {
                        name: getItemName(item),
                      })}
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

      {pending && (
        <ConfirmDialog
          title={
            pending.kind === 'all'
              ? t('promptWizard.shell.trash.emptyAllTitle')
              : t('promptWizard.shell.trash.deleteTitle')
          }
          body={
            pending.kind === 'all'
              ? t('promptWizard.shell.trash.emptyAllBody')
              : t('promptWizard.shell.trash.deleteBody', { name: getItemName(pending.item) })
          }
          confirmLabel={
            pending.kind === 'all'
              ? t('promptWizard.shell.trash.emptyAll')
              : t('promptWizard.shell.trash.deleteConfirm')
          }
          onConfirm={() =>
            void (pending.kind === 'all'
              ? emptyTrash()
              : permanentlyDeleteTrashItem(pending.item.id))
          }
          onClose={() => setPending(null)}
        />
      )}
    </div>
  );
};
