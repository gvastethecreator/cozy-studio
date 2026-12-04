import React, { useState, useRef } from 'react';
import { apiClient } from '../services/apiClient';
import {
  IconUpload,
  IconSearch,
  IconLoader,
  IconCheck,
  IconAlert,
  IconPhoto,
  IconLayers,
  IconTerminal,
  IconDownload,
  IconBox,
  IconSave,
  IconClock,
  IconX,
  IconDatabase,
} from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';
import { motion, AnimatePresence } from 'motion/react';

export const MonsterStorageExplorer: React.FC = () => {
  const [activeView, setActiveView] = useState<'upload' | 'inspect'>('upload');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadPhase, setUploadPhase] = useState<string | null>(null);

  // Upload State
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uploadFolder, setUploadFolder] = useState('media');
  const uploadMeta = '{\n  "source": "Web Interface",\n  "tags": ["cloud-sync"]\n}';
  const [isPublic, setIsPublic] = useState(true);

  // Inspect State
  const [inspectFolder, setInspectFolder] = useState('media');
  const [inspectFilename, setInspectFilename] = useState('');
  const [inspectedAsset, setInspectedAsset] = useState<any>(null);
  const [editMeta, setEditMeta] = useState('');
  const [readUrl, setReadUrl] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);

  const clearStatus = () => {
    setError(null);
    setSuccess(null);
    setProgress(null);
    setReadUrl(null);
    setUploadPhase(null);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    clearStatus();
    setLocalFile(file);

    if (file.type.startsWith('image/') && file.size < 10 * 1024 * 1024) {
      const reader = new FileReader();
      reader.onload = (ev) => setUploadPreview(ev.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setUploadPreview(null);
    }
  };

  const commitUpload = async () => {
    if (!localFile) return;
    setIsLoading(true);
    clearStatus();

    try {
      const meta = JSON.parse(uploadMeta);
      const isLarge = localFile.size > 4.2 * 1024 * 1024;
      let result;

      if (isLarge) {
        setUploadPhase('Iniciando carga segura...');
        result = await apiClient.uploadLargeFile(localFile, uploadFolder, isPublic, meta, (p) => {
          setProgress(p);
          setUploadPhase(p < 100 ? 'Subiendo archivo...' : 'Finalizando...');
        });
      } else {
        setUploadPhase('Subiendo archivo...');
        const reader = new FileReader();
        const base64 = await new Promise<string>((resolve) => {
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(localFile);
        });
        result = await apiClient.uploadImage(
          base64,
          localFile.name,
          uploadFolder,
          isPublic,
          localFile.type,
          meta,
        );
      }

      setSuccess(`Archivo guardado: ${result.path}`);
      if (result.converted) setSuccess((s) => `${s} (Optimizado)`);

      setLocalFile(null);
      setUploadPreview(null);

      setInspectFolder(uploadFolder);
      const finalName = result.filename || localFile.name;
      setInspectFilename(finalName);
      void fetchAsset(uploadFolder, finalName);
      setActiveView('inspect');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Error en la subida');
    } finally {
      setIsLoading(false);
      setProgress(null);
      setUploadPhase(null);
    }
  };

  const fetchAsset = async (folder: string, filename: string) => {
    if (!filename) return;
    setIsLoading(true);
    clearStatus();
    try {
      const res = await apiClient.getImageMetadata(filename, folder);
      setInspectedAsset(res);
      setEditMeta(JSON.stringify(res.metadata || {}, null, 2));
      setIsPublic(res.isPublic);
    } catch {
      setError('Archivo no encontrado o acceso denegado.');
      setInspectedAsset(null);
    } finally {
      setIsLoading(false);
    }
  };

  const generateReadUrl = async () => {
    if (!inspectedAsset) return;
    setIsLoading(true);
    try {
      const { url } = await apiClient.getReadUrl(inspectFilename, inspectFolder, 3600);
      setReadUrl(url);
      setSuccess('Enlace temporal generado (1h)');
    } catch {
      setError('Error al generar enlace');
    } finally {
      setIsLoading(false);
    }
  };

  const commitPatch = async () => {
    if (!inspectedAsset) return;
    setIsLoading(true);
    clearStatus();
    try {
      const meta = JSON.parse(editMeta);
      await apiClient.patchImage({
        folder: inspectFolder,
        filename: inspectFilename,
        makePublic: isPublic,
        metadata: meta,
      });
      setSuccess('Datos actualizados correctamente');
      void fetchAsset(inspectFolder, inspectFilename);
    } catch {
      setError('Error al actualizar datos');
    } finally {
      setIsLoading(false);
    }
  };

  const isHeavy = localFile && localFile.size > 4.2 * 1024 * 1024;

  return (
    <div className="flex flex-col h-full animate-fade-in space-y-8 pb-10">
      <div className="flex gap-4 p-1 bg-app-surface rounded-md w-fit shadow-sm">
        <button
          onClick={() => setActiveView('upload')}
          className={`px-6 py-2.5 rounded-sm text-xs font-bold uppercase tracking-widest transition-all flex items-center gap-2 ${activeView === 'upload' ? 'bg-[var(--wb-accent-fill)] text-[var(--wb-on-fill)] shadow-md' : 'text-app-muted hover:text-app-text'}`}
        >
          <IconUpload className="w-3.5 h-3.5" /> Subir Archivo
        </button>
        <button
          onClick={() => setActiveView('inspect')}
          className={`px-6 py-2.5 rounded-sm text-xs font-bold uppercase tracking-widest transition-all flex items-center gap-2 ${activeView === 'inspect' ? 'bg-[var(--wb-accent-fill)] text-[var(--wb-on-fill)] shadow-md' : 'text-app-muted hover:text-app-text'}`}
        >
          <IconSearch className="w-3.5 h-3.5" /> Explorador
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 h-full min-h-0">
        <div className="space-y-6 flex flex-col">
          {activeView === 'upload' ? (
            <div className="bg-app-surface p-6 rounded-md border border-app-line space-y-6 flex flex-col shadow-sm overflow-hidden relative">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-brand-500/10 rounded-md">
                    <IconUpload className="w-4 h-4 text-app-accent" />
                  </div>
                  <h3 className="text-xs font-black text-app-text uppercase tracking-widest">
                    Cargar Archivo
                  </h3>
                </div>
                {localFile && (
                  <span
                    className={`text-[8px] font-bold uppercase tracking-widest px-2 py-1 rounded border ${isHeavy ? 'bg-indigo-500/10 border-indigo-500/20 text-indigo-400' : 'bg-brand-500/10 border-brand-500/20 text-app-accent'}`}
                  >
                    {isHeavy ? 'Archivo Grande' : 'Estándar'}
                  </span>
                )}
              </div>

              <div
                onClick={() => fileRef.current?.click()}
                className={`h-48 rounded-md border border-dashed flex flex-col items-center justify-center cursor-pointer transition-all overflow-hidden relative group ${localFile ? 'border-brand-500/50 bg-brand-500/5' : 'border-app-line hover:border-app-line bg-app-inset'}`}
              >
                <input type="file" ref={fileRef} className="hidden" onChange={handleFileSelect} />
                {localFile ? (
                  <div className="relative w-full h-full flex flex-col items-center justify-center p-6">
                    {uploadPreview ? (
                      <img
                        src={uploadPreview}
                        alt={`Vista previa de ${localFile.name}`}
                        className="absolute inset-0 w-full h-full object-cover opacity-20 blur-[2px]"
                      />
                    ) : (
                      <IconDatabase className="absolute inset-0 w-full h-full p-16 text-app-text/5" />
                    )}
                    <div className="relative z-10 flex flex-col items-center text-center">
                      <IconCheck className="w-10 h-10 text-app-accent mb-2 drop-shadow-[0_0_10px_#14b8a6]" />
                      <span className="text-xs font-bold text-app-text uppercase px-4 truncate max-w-xs">
                        {localFile.name}
                      </span>
                      <span className="text-xs text-app-muted mt-1 font-mono uppercase tracking-tighter">
                        {(localFile.size / (1024 * 1024)).toFixed(2)} MB •{' '}
                        {localFile.type || 'Binario'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    <IconPhoto className="w-10 h-10 text-app-muted mb-3 group-hover:text-app-accent transition-colors" />
                    <span className="text-xs font-bold text-app-muted uppercase tracking-widest">
                      Seleccionar archivo
                    </span>
                    <span className="text-[8px] text-app-muted mt-1 uppercase tracking-tighter">
                      Soporte para archivos grandes
                    </span>
                  </>
                )}
              </div>

              {uploadPhase && (
                <div className="space-y-3 animate-fade-in bg-app-inset p-5 rounded-md border border-app-line">
                  <div className="flex justify-between items-center text-xs font-bold uppercase tracking-widest">
                    <span className="text-app-accent flex items-center gap-2">
                      <IconLoader className="w-3 h-3 animate-spin" /> {uploadPhase}
                    </span>
                    {progress !== null && (
                      <span className="font-mono text-app-text bg-brand-600 px-2 py-0.5 rounded">
                        {progress}%
                      </span>
                    )}
                  </div>
                  {progress !== null && (
                    <div className="h-1.5 bg-app-surface rounded-full overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${progress}%` }}
                        className="h-full bg-brand-500 transition-all duration-300"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-app-muted uppercase tracking-widest ml-1">
                    Carpeta
                  </label>
                  <input
                    value={uploadFolder}
                    onChange={(e) => setUploadFolder(e.target.value)}
                    className="w-full bg-app-inset border border-app-line rounded-md px-4 py-3 text-xs text-app-accent outline-none focus:border-brand-500 font-mono"
                  />
                </div>
                <div className="flex items-end pb-0.5">
                  <button
                    onClick={() => setIsPublic(!isPublic)}
                    className={`flex items-center justify-center gap-2 px-4 py-3 rounded-md border transition-all text-xs font-bold uppercase w-full ${isPublic ? 'bg-app-success/10 border-app-success/20 text-app-success' : 'bg-app-surface border-app-line text-app-muted'}`}
                  >
                    <IconLayers className="w-3.5 h-3.5" /> {isPublic ? 'Público' : 'Privado'}
                  </button>
                </div>
              </div>

              <button
                onClick={commitUpload}
                disabled={!localFile || isLoading}
                className="w-full py-4 bg-[var(--wb-accent-fill)] hover:bg-[var(--wb-accent-fill)] disabled:opacity-30 text-[var(--wb-on-fill)] text-xs font-black uppercase tracking-[0.2em] rounded-md shadow-lg transition-all flex items-center justify-center gap-3 active:scale-95"
              >
                {isLoading ? (
                  <IconLoader className="w-4 h-4 animate-spin" />
                ) : (
                  <IconSave className="w-4 h-4" />
                )}{' '}
                Guardar en Nube
              </button>
            </div>
          ) : (
            <div className="bg-app-surface p-6 rounded-md border border-app-line space-y-6 flex flex-col shadow-sm">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-brand-500/10 rounded-md">
                  <IconSearch className="w-4 h-4 text-app-accent" />
                </div>
                <h3 className="text-xs font-black text-app-text uppercase tracking-widest">
                  Buscar Archivo
                </h3>
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-app-muted uppercase tracking-widest ml-1">
                      Carpeta
                    </label>
                    <input
                      value={inspectFolder}
                      onChange={(e) => setInspectFolder(e.target.value)}
                      className="w-full bg-app-inset border border-app-line rounded-md px-4 py-2.5 text-xs text-app-text outline-none focus:border-brand-500 font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-app-muted uppercase tracking-widest ml-1">
                      Nombre
                    </label>
                    <input
                      value={inspectFilename}
                      onChange={(e) => setInspectFilename(e.target.value)}
                      placeholder="archivo.jpg"
                      className="w-full bg-app-inset border border-app-line rounded-md px-4 py-2.5 text-xs text-app-text outline-none focus:border-brand-500 font-mono"
                    />
                  </div>
                </div>
                <button
                  onClick={() => void fetchAsset(inspectFolder, inspectFilename)}
                  disabled={isLoading || !inspectFilename}
                  className="w-full py-3 bg-app-surface hover:bg-app-surface text-app-text text-xs font-bold uppercase tracking-widest rounded-md transition-all flex items-center justify-center gap-2 border border-app-line active:scale-95"
                >
                  {isLoading ? (
                    <IconLoader className="w-4 h-4 animate-spin" />
                  ) : (
                    <IconSearch className="w-4 h-4" />
                  )}{' '}
                  Ver Detalles
                </button>
              </div>

              {inspectedAsset && (
                <div className="pt-6 border-t border-app-line space-y-6 animate-fade-in flex-1 flex flex-col">
                  <div className="flex items-center justify-between p-4 bg-app-inset rounded-md border border-app-line">
                    <div>
                      <span className="text-xs font-bold text-app-text uppercase tracking-wider block">
                        Permisos
                      </span>
                      <p className="text-[8px] text-app-muted uppercase">
                        {isPublic ? 'Visible públicamente' : 'Solo con clave'}
                      </p>
                    </div>
                    <div
                      onClick={() => setIsPublic(!isPublic)}
                      className={`w-12 h-6 rounded-full p-1 cursor-pointer transition-all ${isPublic ? 'bg-emerald-600' : 'bg-app-surface'}`}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-white shadow-lg transition-transform ${isPublic ? 'translate-x-6' : 'translate-x-0'}`}
                      ></div>
                    </div>
                  </div>
                  <div className="space-y-1.5 flex-1 flex flex-col">
                    <label className="text-xs font-bold text-app-muted uppercase tracking-widest ml-1">
                      Metadatos
                    </label>
                    <textarea
                      value={editMeta}
                      onChange={(e) => setEditMeta(e.target.value)}
                      className="w-full flex-1 bg-app-inset border border-app-line rounded-md p-4 text-xs font-mono text-app-success outline-none focus:border-brand-500 resize-none"
                    />
                  </div>
                  <button
                    onClick={commitPatch}
                    disabled={isLoading}
                    className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 text-app-text text-xs font-black uppercase tracking-widest rounded-md shadow-lg transition-all active:scale-95"
                  >
                    Guardar Cambios
                  </button>

                  <div className="pt-6 border-t border-app-line space-y-3">
                    <h4 className="text-xs font-black text-app-accent uppercase tracking-[0.2em] flex items-center gap-2">
                      <IconClock className="w-3.5 h-3.5" /> Enlace Temporal
                    </h4>
                    <button
                      onClick={generateReadUrl}
                      className="w-full py-3 bg-app-surface border border-brand-500/20 text-app-accent text-xs font-bold uppercase rounded-md hover:bg-brand-500/5 transition-all"
                    >
                      Generar Enlace Seguro
                    </button>
                    {readUrl && (
                      <div className="p-4 bg-app-inset rounded-md border border-app-line font-mono text-xs text-app-muted select-all break-all shadow-inner animate-fade-in-up leading-relaxed">
                        {readUrl}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <AnimatePresence>
            {(error || success) && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className={`p-4 rounded-md border flex items-center gap-3 shadow-lg ${error ? 'bg-app-danger/10 border-app-danger/20 text-app-danger' : 'bg-app-success/10 border-app-success/20 text-app-success'}`}
              >
                {error ? <IconAlert className="w-5 h-5" /> : <IconCheck className="w-5 h-5" />}
                <span className="text-xs font-bold uppercase truncate flex-1">
                  {error || success}
                </span>
                <button
                  onClick={clearStatus}
                  className="p-1 hover:bg-app-text/5 rounded-full transition-colors"
                >
                  <IconX className="w-4 h-4" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Previsualización del Activo */}
        <div className="flex flex-col bg-app-surface border border-app-line rounded-md overflow-hidden min-h-[600px] relative shadow-lg">
          {inspectedAsset ? (
            <div className="flex-1 flex flex-col h-full animate-fade-in">
              <div className="p-6 border-b border-app-line bg-app-surface flex justify-between items-center backdrop-blur-sm">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-md bg-app-surface flex items-center justify-center border border-app-line">
                    <IconBox className="w-5 h-5 text-app-muted" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-app-text uppercase tracking-widest truncate block max-w-[200px]">
                      {inspectedAsset.filename}
                    </span>
                    <span className="text-[8px] font-mono text-app-muted uppercase tracking-tighter">
                      ID: {inspectedAsset.id || 'N/A'}
                    </span>
                  </div>
                </div>
                <div
                  className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest border ${inspectedAsset.isPublic ? 'bg-app-success/10 text-app-success border-app-success/20' : 'bg-app-surface text-app-muted border-app-line'}`}
                >
                  {inspectedAsset.isPublic ? 'Público' : 'Privado'}
                </div>
              </div>

              <div className="flex-1 p-8 overflow-y-auto custom-scrollbar space-y-10 bg-app-surface">
                <div className="relative aspect-video bg-app-surface rounded-md overflow-hidden border border-app-line group shadow-lg">
                  {inspectedAsset.contentType?.startsWith('video/') ? (
                    <video
                      src={readUrl || inspectedAsset.publicUrl || inspectedAsset.url}
                      className="w-full h-full object-contain"
                      controls
                    />
                  ) : (
                    <img
                      src={readUrl || inspectedAsset.publicUrl || inspectedAsset.url}
                      alt={`Vista previa de ${inspectedAsset.filename}`}
                      className="w-full h-full object-contain transition-all duration-700 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-0 bg-app-inset opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-4">
                    <a
                      href={readUrl || inspectedAsset.publicUrl || inspectedAsset.url}
                      target="_blank"
                      rel="noreferrer"
                      className="p-4 bg-app-text/5 backdrop-blur-md rounded-full hover:bg-app-text/5 transition-all border border-app-line"
                    >
                      <IconDownload className="w-6 h-6 text-app-text" />
                    </a>
                  </div>
                </div>

                <section className="space-y-4">
                  <h4 className="text-xs font-bold text-app-muted uppercase tracking-[0.3em] ml-1 flex items-center gap-2">
                    <IconTerminal className="w-3.5 h-3.5" /> Información Técnica
                  </h4>
                  <div className="bg-app-inset rounded-md border border-app-line overflow-hidden shadow-inner">
                    <MarkdownRenderer
                      className="p-2"
                      content={`\`\`\`json\n${JSON.stringify(
                        {
                          size: `${(inspectedAsset.size / (1024 * 1024)).toFixed(2)} MB`,
                          contentType: inspectedAsset.contentType,
                          updated: new Date(inspectedAsset.updatedAt).toLocaleString(),
                          isPublic: inspectedAsset.isPublic,
                          metadata: inspectedAsset.metadata,
                        },
                        null,
                        2,
                      )}\n\`\`\``}
                    />
                  </div>
                </section>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center opacity-20 p-12 text-center group">
              <IconPhoto className="w-24 h-24 mb-6 text-app-muted group-hover:text-app-accent/50 transition-colors duration-700" />
              <h4 className="uppercase font-black tracking-[0.4em] text-sm text-app-muted">
                Visualizador
              </h4>
              <p className="text-xs font-mono text-app-muted mt-2 uppercase tracking-widest">
                Selecciona un archivo para ver detalles
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
