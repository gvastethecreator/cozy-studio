import React, { useState } from 'react';
import { useT } from '../../../lib/i18n';
import { useAppStore } from '../contexts/AppContext';
import { TrashItem } from '../types';
import { IconTrash, IconRotateCcw, IconBox, IconCode, IconHistory } from './Icons';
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
    if (item.type === 'WORKSPACE') return <IconBox className="size-4 text-app-accent" />;
    return <IconCode className="size-4 text-app-accent" />;
  };

  const getItemName = (item: TrashItem) => {
    return item.data.name || t('promptWizard.shell.trash.unnamed');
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

      {/* Same left edge as the header above it; cards fill the row instead of floating centered. */}
      <div className="relative z-10 w-full flex-1 overflow-y-auto px-[clamp(12px,2.5cqi,var(--wbp-pad))] pb-6 custom-scrollbar">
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
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4">
            {trashItems.map((item) => {
              const days = getDaysRemaining(item.deletedAt);
              return (
                <div key={item.id} className="studio-surface wizard-card flex min-w-0 flex-col p-4">
                  <div className="mb-3 flex items-start justify-between">
                    <div className="wizard-action-icon">{getItemIcon(item)}</div>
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
                  <div className="mt-auto flex gap-2 border-t border-app-line pt-3">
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
