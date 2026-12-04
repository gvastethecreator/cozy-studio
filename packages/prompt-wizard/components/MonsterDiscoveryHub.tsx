import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../services/apiClient';
import {
  IconSearch,
  IconGrid,
  IconDatabase,
  IconBrain,
  IconLoader,
  IconAlert,
  IconCheck,
  IconTerminal,
  IconNetwork,
  IconLayers,
  IconChevronRight,
  IconX,
  IconZap,
  IconActivity,
} from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';
import { motion, AnimatePresence } from 'motion/react';

export const MonsterDiscoveryHub: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'collections' | 'search' | 'neural'>('collections');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Collections Data
  const [collections, setCollections] = useState<any[]>([]);

  // Search Configuration
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCollections, setSelectedCollections] = useState<string[]>(['workspaces']);
  const [targetFields, setTargetFields] = useState<string>('name, description, content');
  const [searchResults, setSearchResults] = useState<any[]>([]);

  // Semantic Data
  const [neuralQuery, setNeuralQuery] = useState('');
  const [neuralCollection, setNeuralCollection] = useState('workspaces');
  const [neuralResults, setNeuralResults] = useState<any[]>([]);

  const fetchCollections = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiClient.listCollections(true, true);
      const collectionsData = res.ok
        ? res.data?.collections || (Array.isArray(res.data) ? res.data : [])
        : [];
      setCollections(collectionsData);
    } catch (err: any) {
      setError(err.message || 'Error al recuperar inventario');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchCollections();
  }, [fetchCollections]);

  const renderCollectionName = (col: any): string => {
    if (!col) return 'N/A';
    if (typeof col === 'string') return col;
    return col.name || col.id || 'Unknown';
  };

  const toggleCollection = (name: string) => {
    setSelectedCollections((prev) =>
      prev.includes(name) ? prev.filter((c) => c !== name) : [...prev, name],
    );
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setIsLoading(true);
    setError(null);
    try {
      const fieldsArray = targetFields
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiClient.searchGlobal(searchQuery, selectedCollections, fieldsArray);
      if (res.ok) {
        setSearchResults(res.data?.results || res.data || []);
      } else {
        throw new Error(res.error?.message || 'Error en búsqueda');
      }
    } catch (err: any) {
      setError(err.message || 'Fallo en la consulta');
    } finally {
      setIsLoading(false);
    }
  };

  const handleNeuralSearch = async () => {
    if (!neuralQuery.trim()) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiClient.neuralSearch(neuralQuery, neuralCollection);
      if (res.ok) {
        setNeuralResults(res.data?.results || res.data || []);
      } else {
        throw new Error(res.error?.message || 'Error semántico');
      }
    } catch (err: any) {
      setError(err.message || 'Fallo en búsqueda inteligente');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full animate-fade-in space-y-10">
      {/* Context Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end border-b border-app-line pb-8 gap-6">
        <div className="flex items-center gap-5">
          <div className="p-4 rounded-md bg-brand-500/10 text-app-accent border border-brand-500/20 shadow-sm">
            <IconNetwork className="w-10 h-10" />
          </div>
          <div>
            <h2 className="text-3xl font-black text-app-text uppercase italic tracking-tighter leading-none mb-2">
              Explorador de Datos
            </h2>
            <div className="flex items-center gap-3">
              <div className="w-1.5 h-1.5 rounded-full bg-brand-500 animate-pulse"></div>
              <p className="text-xs text-app-muted font-mono uppercase tracking-[0.2em]">
                Conexión Remota Activa
              </p>
            </div>
          </div>
        </div>

        <div className="flex p-1.5 bg-app-surface rounded-md border border-app-line shadow-sm">
          {[
            { id: 'collections', label: 'Colecciones', icon: <IconGrid className="w-4 h-4" /> },
            { id: 'search', label: 'Buscar Texto', icon: <IconSearch className="w-4 h-4" /> },
            { id: 'neural', label: 'Buscar Conceptos', icon: <IconBrain className="w-4 h-4" /> },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as any)}
              className={`px-6 py-2.5 rounded-sm text-xs font-black uppercase tracking-widest transition-all flex items-center gap-2.5 ${activeTab === t.id ? 'bg-[var(--wb-accent-fill)] text-[var(--wb-on-fill)] shadow-md' : 'text-app-muted hover:text-app-text'}`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="p-5 bg-app-danger/10 border border-app-danger/20 rounded-md flex items-center gap-4 shadow-lg"
          >
            <IconAlert className="w-6 h-6 text-app-danger" />
            <span className="text-xs font-black text-app-danger uppercase tracking-widest flex-1">
              {error}
            </span>
            <button
              onClick={() => setError(null)}
              className="p-2 hover:bg-app-text/5 rounded-full transition-colors"
            >
              <IconX className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 overflow-hidden min-h-0">
        {activeTab === 'collections' && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 animate-fade-in h-full overflow-y-auto custom-scrollbar pr-2 pb-20">
            {collections.map((c, idx) => (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
                key={renderCollectionName(c) || idx}
                className="group bg-app-surface border border-app-line rounded-md p-8 transition-all hover:border-brand-500/20 hover:bg-app-surface shadow-lg relative overflow-hidden flex flex-col h-full"
              >
                <div className="absolute top-0 right-0 p-6 opacity-[0.03] group-hover:opacity-10 transition-opacity rotate-12">
                  <IconDatabase className="w-40 h-40 text-app-text" />
                </div>
                <div className="relative z-10 flex flex-col h-full">
                  <div className="flex justify-between items-start mb-8">
                    <div className="p-3 bg-brand-500/10 rounded-md text-app-accent border border-brand-500/10">
                      <IconDatabase className="w-6 h-6" />
                    </div>
                    <div className="flex flex-col items-end">
                      <span className="text-xs font-black text-app-text font-mono">{c.count}</span>
                      <span className="text-[8px] font-black text-app-muted uppercase tracking-widest">
                        Documentos
                      </span>
                    </div>
                  </div>
                  <h3 className="text-xl font-black text-app-text uppercase tracking-tighter mb-4 group-hover:text-app-accent transition-colors">
                    {renderCollectionName(c)}
                  </h3>

                  {c.stats && (
                    <div className="mt-auto pt-6 border-t border-app-line space-y-5">
                      <div className="flex justify-between items-center text-xs font-black text-app-muted uppercase tracking-widest">
                        <span>Peso Estimado</span>
                        <span className="text-app-muted font-mono">
                          {Math.round(((c.stats.avgSize || 0) * c.count) / 1024)} KB
                        </span>
                      </div>
                      <div className="h-1.5 bg-app-inset rounded-full overflow-hidden border border-app-line">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(100, (c.count / 100) * 100)}%` }}
                          className="h-full bg-brand-500 transition-all duration-300"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        )}

        {activeTab === 'search' && (
          <div className="flex flex-col h-full space-y-8 animate-fade-in">
            <div className="bg-app-surface border border-app-line rounded-md p-8 space-y-8 shadow-lg backdrop-blur-sm relative overflow-hidden">
              <div className="absolute top-0 right-0 p-8 opacity-[0.02] text-app-accent pointer-events-none">
                <IconSearch className="w-48 h-48" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-10 relative z-10">
                <div className="space-y-4">
                  <label className="text-xs font-black text-app-muted uppercase tracking-[0.2em] ml-1 flex items-center gap-2">
                    <IconLayers className="w-3.5 h-3.5" /> Dónde buscar
                  </label>
                  <div className="flex flex-wrap gap-2.5 p-4 bg-app-inset rounded-md border border-app-line">
                    {collections.map((c, idx) => {
                      const name = renderCollectionName(c);
                      const isSelected = selectedCollections.includes(name);
                      return (
                        <button
                          key={name || idx}
                          onClick={() => toggleCollection(name)}
                          className={`px-4 py-2 rounded-sm text-xs font-black uppercase transition-all flex items-center gap-2 border ${isSelected ? 'bg-[var(--wb-accent-fill)] border-brand-500 text-[var(--wb-on-fill)] shadow-sm' : 'bg-app-surface border-app-line text-app-muted hover:text-app-text'}`}
                        >
                          {isSelected && <IconCheck className="w-3 h-3" />}
                          {name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-4">
                  <label className="text-xs font-black text-app-muted uppercase tracking-[0.2em] ml-1 flex items-center gap-2">
                    <IconTerminal className="w-3.5 h-3.5" /> Campos Específicos
                  </label>
                  <input
                    value={targetFields}
                    onChange={(e) => setTargetFields(e.target.value)}
                    className="w-full bg-app-inset border border-app-line rounded-md px-6 py-4 text-xs text-app-text outline-none focus:border-brand-500/50 font-mono transition-all"
                  />
                  <p className="text-[8px] text-app-muted font-mono uppercase pl-1">
                    Ejemplo: name, description, tags
                  </p>
                </div>
              </div>

              <div className="flex gap-6 relative z-10">
                <div className="flex-1 relative group">
                  <IconSearch className="absolute left-6 top-1/2 -translate-y-1/2 w-6 h-6 text-app-muted group-focus-within:text-app-accent transition-colors" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                    placeholder="Escribe para buscar en la nube..."
                    className="w-full bg-app-inset border border-app-line rounded-md pl-16 pr-6 py-5 text-sm text-app-text outline-none focus:border-brand-500/60 transition-all shadow-inner font-mono"
                  />
                </div>
                <button
                  onClick={handleSearch}
                  disabled={isLoading || !searchQuery.trim() || selectedCollections.length === 0}
                  className="px-12 bg-[var(--wb-accent-fill)] hover:bg-[var(--wb-accent-fill)] disabled:opacity-30 text-[var(--wb-on-fill)] text-xs font-black uppercase rounded-md transition-all shadow-lg active:scale-95 flex items-center gap-3"
                >
                  {isLoading ? (
                    <IconLoader className="w-5 h-5 animate-spin" />
                  ) : (
                    <IconActivity className="w-5 h-5" />
                  )}{' '}
                  Consultar
                </button>
              </div>
            </div>

            <div className="flex-1 bg-app-inset border border-app-line rounded-md overflow-y-auto custom-scrollbar p-8 space-y-6 shadow-inner relative pb-20">
              {searchResults.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center opacity-20 text-center space-y-6 py-20 grayscale">
                  <IconLayers className="w-24 h-24 text-app-muted" />
                  <div className="space-y-1">
                    <p className="uppercase font-black text-sm tracking-[0.4em]">Sin resultados</p>
                    <p className="text-xs font-mono text-app-muted">Intenta con otros términos.</p>
                  </div>
                </div>
              ) : (
                searchResults.map((res, i) => (
                  <motion.div
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.05 }}
                    key={i}
                    className="bg-app-surface border border-app-line rounded-md p-6 hover:bg-app-surface transition-all group relative overflow-hidden"
                  >
                    <div className="flex justify-between items-center mb-5 relative z-10">
                      <div className="flex items-center gap-3">
                        <div className="px-3 py-1 bg-brand-500/10 text-app-accent text-xs font-black uppercase tracking-widest rounded-sm border border-brand-500/20">
                          {renderCollectionName(res.collection)}
                        </div>
                        {res.matchedFields && (
                          <div className="flex gap-2">
                            {res.matchedFields.slice(0, 2).map((f: string) => (
                              <span
                                key={f}
                                className="text-xs font-black text-app-muted uppercase tracking-widest px-2 py-0.5 bg-app-surface rounded-sm border border-app-line"
                              >
                                {f}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <span className="text-xs font-mono text-app-muted group-hover:text-app-muted transition-colors uppercase select-all bg-app-inset px-3 py-1 rounded-full border border-app-line">
                        {String(res.id || i)}
                      </span>
                    </div>
                    <div className="opacity-80 group-hover:opacity-100 transition-opacity bg-app-inset rounded-md overflow-hidden border border-app-line">
                      <MarkdownRenderer
                        className="p-3 text-xs"
                        content={`\`\`\`json\n${JSON.stringify(res.data, null, 2)}\n\`\`\``}
                      />
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'neural' && (
          <div className="flex flex-col h-full space-y-10 animate-fade-in">
            <div className="bg-app-surface p-10 rounded-md border border-purple-500/10 relative overflow-hidden shadow-xl">
              <IconBrain className="absolute -right-16 -bottom-16 w-80 h-80 text-purple-500/5 rotate-[-15deg] pointer-events-none" />

              <div className="relative z-10">
                <div className="flex items-center gap-6 mb-10">
                  <div className="w-16 h-16 bg-purple-500/10 rounded-md text-purple-400 border border-purple-500/20 flex items-center justify-center">
                    <IconBrain className="w-8 h-8 animate-pulse" />
                  </div>
                  <div>
                    <h3 className="text-3xl font-black text-app-text uppercase italic tracking-tighter mb-1">
                      Búsqueda Inteligente
                    </h3>
                    <p className="text-xs text-app-muted font-mono uppercase tracking-[0.2em]">
                      Encuentra conceptos similares, no solo palabras
                    </p>
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="flex gap-4 items-center pl-1">
                    <label className="text-xs font-black text-purple-400 uppercase tracking-[0.3em]">
                      Colección:
                    </label>
                    <div className="flex gap-2">
                      {collections.slice(0, 3).map((c) => {
                        const name = renderCollectionName(c);
                        const isSel = neuralCollection === name;
                        return (
                          <button
                            key={name}
                            onClick={() => setNeuralCollection(name)}
                            className={`px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-widest transition-all ${isSel ? 'bg-[var(--wb-accent-fill)] text-[var(--wb-on-fill)] shadow-md' : 'bg-app-inset text-app-muted border border-purple-500/20 hover:text-purple-400'}`}
                          >
                            {name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex gap-6">
                    <div className="flex-1 relative">
                      <input
                        value={neuralQuery}
                        onChange={(e) => setNeuralQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleNeuralSearch()}
                        placeholder="Describe un concepto (ej: 'ciudad futurista con lluvia')..."
                        className="w-full bg-app-inset border border-purple-500/20 rounded-md px-8 py-5 text-sm text-purple-100 outline-none focus:border-purple-500/60 transition-all font-mono"
                      />
                      <div className="absolute right-6 top-1/2 -translate-y-1/2 pointer-events-none opacity-20">
                        <IconZap className="w-6 h-6 text-purple-400" />
                      </div>
                    </div>
                    <button
                      onClick={handleNeuralSearch}
                      disabled={isLoading || !neuralQuery.trim()}
                      className="px-14 bg-[var(--wb-accent-fill)] hover:bg-[var(--wb-accent-fill)] disabled:opacity-30 text-[var(--wb-on-fill)] text-xs font-black uppercase tracking-[0.3em] rounded-md transition-all shadow-lg active:scale-95 flex items-center gap-3"
                    >
                      {isLoading ? (
                        <IconLoader className="w-5 h-5 animate-spin" />
                      ) : (
                        <IconLayers className="w-5 h-5" />
                      )}{' '}
                      Analizar
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-8 overflow-y-auto custom-scrollbar pr-3 pb-20 min-h-0">
              {neuralResults.length === 0 ? (
                <div className="col-span-full py-20 flex flex-col items-center justify-center opacity-10 uppercase font-black text-sm tracking-[0.5em] border-2 border-dashed border-purple-500/20 rounded-md">
                  <IconBrain className="w-20 h-20 mb-4" />
                  Esperando análisis
                </div>
              ) : (
                neuralResults.map((res, i) => (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: i * 0.05 }}
                    key={i}
                    className="bg-app-surface border border-app-line rounded-md p-8 transition-all hover:border-purple-500/30 hover:bg-app-surface group flex flex-col shadow-lg"
                  >
                    <div className="flex justify-between items-center mb-6">
                      <div className="flex items-center gap-3">
                        <div className="w-3 h-3 rounded-full bg-emerald-500 shadow-[0_0_15px_#10b981] animate-pulse"></div>
                        <span className="text-xs font-black text-app-text uppercase tracking-widest">
                          Similitud: {Math.round(res.score * 100)}%
                        </span>
                      </div>
                      <div className="p-2 bg-app-inset rounded-sm text-app-muted group-hover:text-purple-400 transition-colors border border-app-line">
                        <IconChevronRight className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="flex-1 space-y-4">
                      <p className="text-xs text-app-muted font-mono leading-relaxed line-clamp-4 italic">
                        {res.data?.description ||
                          res.data?.content ||
                          res.data?.name ||
                          'Sin resumen disponible...'}
                      </p>
                      <div className="pt-6 border-t border-app-line flex justify-between items-center">
                        <span className="px-3 py-1 bg-purple-500/10 rounded-full text-xs font-black text-purple-400 uppercase border border-purple-500/20">
                          {renderCollectionName(res.collection)}
                        </span>
                        <span className="text-[8px] font-mono text-app-muted uppercase">
                          ID: {String(res.id).slice(-8)}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
