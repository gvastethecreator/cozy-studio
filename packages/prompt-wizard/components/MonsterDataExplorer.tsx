import React, { useState, useCallback } from 'react';
import { apiClient } from '../services/apiClient';
import {
  IconDatabase,
  IconPlus,
  IconSearch,
  IconTrash,
  IconLoader,
  IconSave,
  IconAlert,
  IconHistory,
  IconCode,
  IconCheck,
  IconX,
} from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';
import { motion, AnimatePresence } from 'motion/react';

export const MonsterDataExplorer: React.FC = () => {
  const [collection, setCollection] = useState('workspaces');
  const [docs, setDocs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Query State
  const [where, setWhere] = useState('');
  const [orderBy, setOrderBy] = useState('updatedAt');
  const [orderDir, setOrderDir] = useState<'asc' | 'desc'>('desc');
  const [limit, setLimit] = useState(10);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  // Form State
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [payload, setPayload] = useState(
    '{\n  "name": "Nuevo Documento",\n  "status": "active",\n  "tags": ["test"]\n}',
  );
  const [isValidJson, setIsValidJson] = useState(true);

  const validateJson = (json: string) => {
    try {
      JSON.parse(json);
      setIsValidJson(true);
    } catch {
      setIsValidJson(false);
    }
    setPayload(json);
  };

  const fetchDocs = useCallback(
    async (append = false) => {
      setIsLoading(true);
      setError(null);
      setSuccess(null);
      try {
        const cursor = append ? nextPageToken : undefined;

        const res = await apiClient.getData({
          collection,
          where: where || undefined,
          orderBy: orderBy || undefined,
          orderDir,
          limit: limit + 1, // Pedimos uno más para saber si hay página siguiente
          startAfter: cursor,
        });

        if (!res.ok && res.error) throw new Error(res.error.message);

        let rawResults = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];

        // Lógica de paginación
        const moreAvailable = rawResults.length > limit;
        const pageData = moreAvailable ? rawResults.slice(0, limit) : rawResults;

        setHasMore(moreAvailable);

        if (append) {
          setDocs((prev) => [...prev, ...pageData]);
        } else {
          setDocs(pageData);
        }

        if (pageData.length > 0) {
          setNextPageToken(pageData[pageData.length - 1].id);
        } else {
          setNextPageToken(null);
        }
      } catch (err: any) {
        const msg = err.message || 'Error en la consulta';
        if (msg.includes('requires an index')) {
          setError(
            'Falta Índice Compuesto en Firestore. Intenta simplificar la consulta o crear el índice en GCP.',
          );
        } else {
          setError(msg);
        }
        if (!append) setDocs([]);
      } finally {
        setIsLoading(false);
      }
    },
    [collection, where, orderBy, orderDir, limit, nextPageToken],
  );

  const handleUpsert = async () => {
    if (!isValidJson) return;
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const data = JSON.parse(payload);
      await apiClient.postData(collection, selectedDocId || undefined, data);
      setSuccess(selectedDocId ? 'Documento actualizado (Merge)' : 'Documento creado exitosamente');

      // Limpiar si era nuevo, mantener si era edición
      if (!selectedDocId) {
        setPayload('{\n  "name": "Nuevo Documento",\n  "status": "active"\n}');
      }

      void fetchDocs();
    } catch (err: any) {
      setError(err.message || 'Error en operación de escritura');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async (docId: string) => {
    if (!confirm(`¿Eliminar permanentemente el documento ${docId}?`)) return;
    setIsLoading(true);
    setError(null);
    try {
      await apiClient.deleteData(collection, docId);
      setSuccess(`Documento eliminado: ${docId}`);
      setDocs((prev) => prev.filter((d) => d.id !== docId));
    } catch (err: any) {
      setError(err.message || 'Error al eliminar');
    } finally {
      setIsLoading(false);
    }
  };

  const loadIntoEditor = (doc: any) => {
    setSelectedDocId(doc.id);
    const { id: _id, projectId: _projectId, updatedAt: _updatedAt, ...cleanData } = doc;
    setPayload(JSON.stringify(cleanData, null, 2));
    setIsValidJson(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setSuccess('Datos cargados en el editor para modificación.');
  };

  return (
    <div className="flex flex-col h-full animate-fade-in space-y-6 pb-20">
      <AnimatePresence>
        {(error || success) && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className={`p-4 rounded-2xl border-2 flex items-center gap-4 shadow-xl ${error ? 'bg-app-danger/10 border-app-danger/20 text-app-danger' : 'bg-app-success/10 border-app-success/20 text-app-success'}`}
          >
            <div className={`p-2 rounded-lg ${error ? 'bg-app-danger/20' : 'bg-app-success/20'}`}>
              {error ? <IconAlert className="w-5 h-5" /> : <IconCheck className="w-5 h-5" />}
            </div>
            <div className="flex-1">
              <span className="text-xs font-black uppercase tracking-widest block">
                {error ? 'Fallo de Protocolo' : 'Operación Exitosa'}
              </span>
              <p className="text-xs font-medium opacity-90">{error || success}</p>
            </div>
            <button
              onClick={() => {
                setError(null);
                setSuccess(null);
              }}
              className="p-2 hover:bg-app-text/5 rounded-full transition-colors"
            >
              <IconX className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 h-full min-h-0">
        {/* Panel de Control de Consultas y Editor */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <section className="bg-app-surface p-6 rounded-3xl border-2 border-app-line shadow-2xl space-y-6">
            <div className="flex items-center gap-3">
              <IconSearch className="w-5 h-5 text-app-accent" />
              <h3 className="text-xs font-black text-app-text uppercase tracking-[0.2em]">
                Constructor de Queries
              </h3>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-black text-app-muted uppercase tracking-widest ml-1 mb-1.5 block">
                  Colección Destino
                </label>
                <div className="flex gap-2">
                  <input
                    value={collection}
                    onChange={(e) => setCollection(e.target.value)}
                    className="flex-1 bg-app-inset border-2 border-app-line rounded-xl px-4 py-2.5 text-xs text-app-accent outline-none focus:border-brand-500 inset-panel font-mono"
                  />
                  <select
                    onChange={(e) => setCollection(e.target.value)}
                    className="bg-app-surface border-2 border-app-line rounded-xl px-2 text-xs font-bold text-app-muted"
                  >
                    <option value="">Presets...</option>
                    <option value="workspaces">Workspaces</option>
                    <option value="sessions">Sessions</option>
                    <option value="media">Media</option>
                    <option value="events">Events</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-black text-app-muted uppercase tracking-widest ml-1 mb-1.5 block">
                    Filtro (Where)
                  </label>
                  <input
                    value={where}
                    onChange={(e) => setWhere(e.target.value)}
                    placeholder="field,==,value"
                    className="w-full bg-app-inset border-2 border-app-line rounded-xl px-4 py-2.5 text-xs text-app-text outline-none focus:border-brand-500 inset-panel font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-black text-app-muted uppercase tracking-widest ml-1 mb-1.5 block">
                    Límite
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={limit}
                    onChange={(e) => setLimit(parseInt(e.target.value))}
                    className="w-full bg-app-inset border-2 border-app-line rounded-xl px-4 py-2.5 text-xs text-app-text outline-none focus:border-brand-500 inset-panel font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-black text-app-muted uppercase tracking-widest ml-1 mb-1.5 block">
                    Ordenar por
                  </label>
                  <input
                    value={orderBy}
                    onChange={(e) => setOrderBy(e.target.value)}
                    className="w-full bg-app-inset border-2 border-app-line rounded-xl px-4 py-2.5 text-xs text-app-text outline-none focus:border-brand-500 inset-panel font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-black text-app-muted uppercase tracking-widest ml-1 mb-1.5 block">
                    Dirección
                  </label>
                  <div className="flex p-1 bg-app-inset rounded-xl border-2 border-app-line">
                    <button
                      onClick={() => setOrderDir('desc')}
                      className={`flex-1 py-1.5 text-xs font-black uppercase rounded-lg transition-all ${orderDir === 'desc' ? 'bg-app-surface text-app-text' : 'text-app-muted hover:text-app-muted'}`}
                    >
                      DESC
                    </button>
                    <button
                      onClick={() => setOrderDir('asc')}
                      className={`flex-1 py-1.5 text-xs font-black uppercase rounded-lg transition-all ${orderDir === 'asc' ? 'bg-app-surface text-app-text' : 'text-app-muted hover:text-app-muted'}`}
                    >
                      ASC
                    </button>
                  </div>
                </div>
              </div>

              <button
                onClick={() => fetchDocs(false)}
                disabled={isLoading}
                className="w-full py-3.5 bg-zinc-100 hover:bg-white text-black text-xs font-black uppercase tracking-[0.2em] rounded-2xl transition-all shadow-xl flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50"
              >
                {isLoading ? (
                  <IconLoader className="w-4 h-4 animate-spin" />
                ) : (
                  <IconSearch className="w-4 h-4" />
                )}{' '}
                Ejecutar Consulta
              </button>
            </div>
          </section>

          <section className="bg-app-surface p-6 rounded-3xl border-2 border-app-line shadow-2xl flex-1 flex flex-col space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <IconCode className="w-5 h-5 text-app-success" />
                <h3 className="text-xs font-black text-app-text uppercase tracking-[0.2em]">
                  Editor de Carga
                </h3>
              </div>
              <span
                className={`text-[8px] font-black uppercase px-2 py-1 rounded-full border-2 ${isValidJson ? 'bg-app-success/10 border-app-success/30 text-app-success' : 'bg-app-danger/10 border-app-danger/30 text-app-danger'}`}
              >
                {isValidJson ? 'Sintaxis OK' : 'Error de JSON'}
              </span>
            </div>

            <div className="space-y-4 flex-1 flex flex-col">
              <div>
                <label className="text-xs font-black text-app-muted uppercase tracking-widest ml-1 mb-1.5 block">
                  ID del Documento (Merge)
                </label>
                <div className="relative group">
                  <input
                    value={selectedDocId}
                    onChange={(e) => setSelectedDocId(e.target.value)}
                    placeholder="Dejar vacío para nuevo auto-ID"
                    className="w-full bg-app-inset border-2 border-app-line rounded-xl px-4 py-3 text-xs text-app-accent outline-none focus:border-brand-500 inset-panel font-mono transition-all"
                  />
                  {selectedDocId && (
                    <button
                      onClick={() => setSelectedDocId('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-app-muted hover:text-app-danger transition-colors"
                    >
                      <IconX className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 flex flex-col min-h-[300px]">
                <label className="text-xs font-black text-app-muted uppercase tracking-widest ml-1 mb-1.5 block">
                  Cuerpo de Datos (Payload)
                </label>
                <textarea
                  value={payload}
                  onChange={(e) => validateJson(e.target.value)}
                  className={`w-full flex-1 bg-app-inset border-2 rounded-2xl p-5 text-xs font-mono leading-relaxed outline-none inset-panel resize-none custom-scrollbar transition-colors ${isValidJson ? 'border-app-line text-app-text focus:border-app-success/50' : 'border-app-danger/40 text-app-danger'}`}
                  spellCheck={false}
                />
              </div>

              <button
                onClick={handleUpsert}
                disabled={isLoading || !isValidJson}
                className="w-full py-4 bg-[var(--wb-accent-fill)] hover:bg-[var(--wb-accent-fill)] disabled:opacity-30 disabled:grayscale text-[var(--wb-on-fill)] text-xs font-black uppercase tracking-[0.3em] rounded-2xl shadow-xl transition-all flex items-center justify-center gap-3 active:scale-95"
              >
                {isLoading ? <IconLoader className="w-5 h-5" /> : <IconSave className="w-5 h-5" />}{' '}
                {selectedDocId ? 'Actualizar Documento' : 'Sincronizar Nuevo'}
              </button>
            </div>
          </section>
        </div>

        {/* Stream de Datos Remotos */}
        <div className="lg:col-span-7 flex flex-col bg-app-inset border-2 border-app-line rounded-[2.5rem] overflow-hidden shadow-2xl relative">
          <div className="px-8 py-6 border-b-2 border-app-line bg-app-surface flex justify-between items-center backdrop-blur-xl sticky top-0 z-10">
            <div className="flex items-center gap-4">
              <div className="w-3 h-3 rounded-full bg-brand-500 shadow-[0_0_12px_#14b8a6] animate-pulse"></div>
              <div>
                <h3 className="text-sm font-black text-app-text uppercase tracking-widest">
                  Registros en Vivo: <span className="text-app-accent">{collection}</span>
                </h3>
                <p className="text-xs font-mono text-app-muted uppercase mt-0.5">
                  Mostrando {docs.length} documentos remotos
                </p>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-8 space-y-6 bg-app-surface shadow-inner">
            {docs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center opacity-20 text-center py-20 grayscale">
                <IconDatabase className="w-24 h-24 mb-6 text-app-muted" />
                <h4 className="text-lg font-black uppercase tracking-[0.4em] text-app-muted italic">
                  No Data Payload
                </h4>
                <p className="text-xs font-mono text-app-muted mt-2">
                  Inicia una consulta o crea un nuevo registro.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {docs.map((doc, i) => (
                  <motion.div
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.05 }}
                    key={doc.id || i}
                    className="group bg-app-surface border-2 border-app-line rounded-3xl overflow-hidden hover:border-brand-500/30 transition-all shadow-lg hover:shadow-brand-500/5"
                  >
                    <div className="px-5 py-3 border-b-2 border-app-line flex justify-between items-center bg-app-surface">
                      <div className="flex items-center gap-4">
                        <span className="text-xs font-black font-mono text-app-accent select-all">
                          {doc.id}
                        </span>
                        <span className="w-1 h-1 rounded-full bg-app-surface"></span>
                        <span className="text-xs text-app-muted font-mono uppercase">
                          Update: {new Date(doc.updatedAt || Date.now()).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-all">
                        <button
                          onClick={() => loadIntoEditor(doc)}
                          className="p-2 bg-app-surface hover:bg-[var(--wb-accent-fill)] text-app-muted hover:text-[var(--wb-on-fill)] rounded-xl transition-all shadow-md"
                          title="Editar este documento"
                        >
                          <IconHistory className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(doc.id)}
                          className="p-2 bg-app-surface hover:bg-red-500 text-app-muted hover:text-app-text rounded-xl transition-all shadow-md"
                          title="Borrar permanentemente"
                        >
                          <IconTrash className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="p-5 max-h-60 overflow-y-auto custom-scrollbar relative bg-app-inset">
                      <MarkdownRenderer
                        className="text-xs !bg-transparent !p-0 leading-relaxed"
                        content={`\`\`\`json\n${JSON.stringify(doc, null, 2)}\n\`\`\``}
                      />
                    </div>
                  </motion.div>
                ))}
              </div>
            )}

            {hasMore && (
              <div className="pt-8 flex justify-center">
                <button
                  onClick={() => fetchDocs(true)}
                  disabled={isLoading}
                  className="px-10 py-3.5 bg-app-surface hover:bg-app-surface border-2 border-app-line text-app-muted hover:text-app-text text-xs font-black uppercase tracking-[0.2em] rounded-2xl transition-all shadow-2xl flex items-center gap-3 active:scale-95"
                >
                  {isLoading ? (
                    <IconLoader className="w-4 h-4 animate-spin" />
                  ) : (
                    <IconPlus className="w-4 h-4" />
                  )}{' '}
                  Cargar Siguiente Página
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
