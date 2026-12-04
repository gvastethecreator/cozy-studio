import React, { useEffect, useState } from 'react';
import type { GlobalSettings } from '../types';
import {
  IconSparkles,
  IconBrain,
  IconX,
  IconLayers,
  IconDownload,
  IconUpload,
  IconDatabase,
  IconSettings,
} from './Icons';
import { exportDatabase, importDatabase, MAX_LIBRARY_BACKUP_BYTES } from '../services/storage';
import { Button } from './ui/Button';
import { Switch } from './ui/Form';
import { useDialogFocus } from '../../../hooks/useDialogFocus';
import { AnalysisClientsSettings } from './AnalysisClientsSettings';

interface SettingsModalProps {
  settings: GlobalSettings;
  onUpdate: (newSettings: GlobalSettings) => void;
  onClose: () => void;
}

const SECTIONS = [
  { id: 'clients', label: 'Clientes', icon: IconBrain },
  { id: 'general', label: 'General', icon: IconLayers },
  { id: 'data', label: 'Datos', icon: IconDatabase },
] as const;

type Tab = (typeof SECTIONS)[number]['id'];

export const SettingsModal: React.FC<SettingsModalProps> = ({ settings, onUpdate, onClose }) => {
  const [activeTab, setActiveTab] = useState<Tab>('clients');
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupDownload, setBackupDownload] = useState<{ url: string; name: string } | null>(null);
  useEffect(
    () => () => {
      if (backupDownload) URL.revokeObjectURL(backupDownload.url);
    },
    [backupDownload],
  );
  const runBackup = async (restore: boolean) => {
    setBackupBusy(true);
    setBackupMessage('');
    try {
      if (restore) {
        if (!backupFile) return;
        if (backupFile.size > MAX_LIBRARY_BACKUP_BYTES)
          throw new Error('El respaldo supera 384 MiB.');
        await importDatabase(await backupFile.text());
        setBackupFile(null);
        setBackupMessage(
          'Biblioteca restaurada. Los proyectos y las copias locales ya están disponibles.',
        );
      } else {
        const data = await exportDatabase();
        const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
        setBackupDownload({ url, name: `wizard-backup-${Date.now()}.json` });
        setBackupMessage(
          'Respaldo listo. Descárgalo para conservar proyectos, papelera, preferencias y copias de Cozy.',
        );
      }
    } catch (error) {
      setBackupMessage(
        error instanceof Error ? error.message : 'No se pudo completar el respaldo.',
      );
    } finally {
      setBackupBusy(false);
    }
  };
  const dialogRef = useDialogFocus(true, onClose, undefined, '[data-autofocus]');

  const handleChange = <K extends keyof GlobalSettings>(key: K, value: GlobalSettings[K]) => {
    onUpdate({ ...settings, [key]: value });
  };

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby="settings-title"
      className="studio-modal studio-scrim flex items-center justify-center p-0 sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="studio-dialog flex h-full max-h-[760px] w-full min-w-0 max-w-[1120px] flex-col overflow-hidden">
        <div className="border-b border-app-line">
          <div className="studio-dialog-header border-b-0">
            <div className="flex min-w-0 items-center gap-3">
              <div className="wizard-action-icon">
                <IconSettings className="size-4 text-app-accent" />
              </div>
              <div className="min-w-0">
                <h2 id="settings-title" className="studio-dialog-title">
                  Configuración
                </h2>
                <p className="mt-0.5 text-xs text-app-muted">Biblioteca, agentes y preferencias</p>
              </div>
            </div>
            <button
              data-autofocus
              type="button"
              onClick={onClose}
              aria-label="Cerrar ajustes"
              className="studio-ghost-control"
            >
              <IconX className="h-5 w-5" />
            </button>
          </div>
          <nav
            aria-label="Secciones de configuración"
            className="hidden overflow-x-auto px-4 md:flex"
          >
            {SECTIONS.map(({ id, label, icon: Icon }) => (
              <button
                type="button"
                aria-current={activeTab === id ? 'page' : undefined}
                key={id}
                onClick={() => setActiveTab(id)}
                className={`studio-tab shrink-0 gap-2 ${activeTab === id ? 'is-active' : ''}`}
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </nav>
          <label className="block px-4 pb-3 md:hidden">
            <span className="wizard-field-label block">Sección</span>
            <select
              value={activeTab}
              onChange={(event) => setActiveTab(event.target.value as Tab)}
              className="studio-field mt-1 w-full"
            >
              {SECTIONS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="studio-dialog-body min-w-0 overflow-y-auto overscroll-contain p-4 sm:p-6">
          {activeTab === 'clients' && (
            <AnalysisClientsSettings settings={settings} onUpdate={onUpdate} />
          )}
          {activeTab === 'general' && (
            <div className="max-w-3xl space-y-6 animate-fade-in sm:space-y-9">
              <section className="space-y-8 rounded-2xl border border-app-line bg-app-surface p-5 shadow-inner sm:p-8 lg:p-10">
                <div className="flex items-center gap-4 mb-4">
                  <IconSparkles className="w-6 h-6 text-app-accent" />
                  <h3 className="text-sm font-black text-app-text uppercase tracking-widest">
                    Análisis visual
                  </h3>
                </div>

                <Switch
                  label="Análisis de alta fidelidad"
                  checked={settings.enableHighFidelity}
                  onChange={(checked) => handleChange('enableHighFidelity', checked)}
                  description="Añade instrucciones de detalle visual y fidelidad a las solicitudes de análisis."
                />
              </section>
            </div>
          )}

          {activeTab === 'data' && (
            <section className="max-w-3xl space-y-5">
              <h3 className="text-xl font-semibold text-app-text">
                Respaldo de la biblioteca local
              </h3>
              <p className="text-sm leading-relaxed text-app-muted">
                Incluye proyectos, imágenes de referencia, informes, papelera, preferencias y copias
                conservadas de Cozy. No incluye las cuentas de tus agentes.
              </p>
              <Button
                onClick={() => void runBackup(false)}
                disabled={backupBusy}
                icon={<IconDownload className="h-4 w-4" />}
              >
                Exportar biblioteca
              </Button>
              {backupDownload && (
                <a
                  href={backupDownload.url}
                  download={backupDownload.name}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-brand-400 px-5 py-2 text-sm font-semibold text-app-accent"
                >
                  <IconDownload className="h-4 w-4" /> Descargar respaldo
                </a>
              )}
              <div className="space-y-4 rounded-xl border border-app-line p-5">
                <label className="block space-y-3 text-sm text-app-text">
                  Elegir respaldo
                  <input
                    type="file"
                    accept="application/json,.json"
                    disabled={backupBusy}
                    className="block w-full min-w-0 text-xs"
                    onChange={(event) => {
                      setBackupFile(event.target.files?.[0] ?? null);
                      setBackupMessage('');
                    }}
                  />
                </label>
                {backupFile && (
                  <>
                    <p className="break-words text-sm leading-relaxed text-app-warning">
                      Restaurar {backupFile.name} reemplazará toda la biblioteca compartida, también
                      para tus agentes. Exporta antes una copia si quieres conservar los datos
                      actuales.
                    </p>
                    <Button
                      variant="secondary"
                      onClick={() => void runBackup(true)}
                      isLoading={backupBusy}
                      loadingText="Restaurando…"
                      icon={<IconUpload className="h-4 w-4" />}
                    >
                      Restaurar y reemplazar
                    </Button>
                  </>
                )}
              </div>
              {backupMessage && (
                <p role="status" className="text-sm text-app-text">
                  {backupMessage}
                </p>
              )}
            </section>
          )}
        </div>

        <div className="studio-dialog-actions">
          <button
            type="button"
            onClick={onClose}
            className="studio-primary-control w-full sm:w-auto"
          >
            Listo
          </button>
        </div>
      </div>
    </dialog>
  );
};
