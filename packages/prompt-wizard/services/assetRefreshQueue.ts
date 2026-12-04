import { logger } from '../lib/logger';

import { apiClient } from './apiClient';

interface QueueItem {
  oldUrl: string;
  filename: string;
  folder: string;
  resolve: (newUrl: string) => void;
  reject: (err: any) => void;
}

interface CacheEntry {
  url: string;
  timestamp: number;
}

class AssetRefreshQueue {
  private queue: Map<string, QueueItem> = new Map();
  private debounceTimer: any = null;
  private isProcessing: boolean = false;

  // Aumentado a 4s para agrupar masivamente las peticiones iniciales
  private readonly DEBOUNCE_MS = 4000;
  // Procesar 20 a la vez para reducir el número de rondas
  private readonly BATCH_CONCURRENCY = 20;

  // Cache en memoria para evitar llamadas repetidas en la misma sesión
  private successCache: Map<string, CacheEntry> = new Map(); // Key: filename -> url
  private failureCache: Set<string> = new Set(); // Key: filename (para evitar reintentos infinitos de 404s)
  private readonly CACHE_TTL = 1000 * 60 * 60; // 1 Hora

  /**
   * Verifica si un archivo ya ha fallado definitivamente para no volver a intentar.
   */
  public isPermanentlyFailed(filename: string): boolean {
    return this.failureCache.has(filename);
  }

  /**
   * Encola una URL para ser refrescada.
   * Retorna una promesa que se resuelve cuando el batch termina.
   */
  public enqueue(url: string, filename: string, folder: string): Promise<string> {
    // 1. Verificar Cache de Fallos (Circuit Breaker)
    if (this.failureCache.has(filename)) {
      return Promise.reject(new Error('Asset marked as permanently failed'));
    }

    // 2. Verificar Cache de Éxitos (Short Circuit)
    // CRITICAL: Verificar esto ANTES de tocar la cola para responder instantáneamente
    // a componentes que montan tarde (e.g. al hacer scroll)
    const cached = this.successCache.get(filename);
    if (cached) {
      if (Date.now() - cached.timestamp < this.CACHE_TTL) {
        // Devolver inmediatamente si está fresco
        // IMPORTANTE: Disparar el evento también para que el componente que escucha se actualice
        // si es que está esperando el evento global en lugar de la promesa.
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('vpa-assets-batch-updated', {
              detail: { updates: { [url]: cached.url } },
            }),
          );
        }, 0);
        return Promise.resolve(cached.url);
      } else {
        this.successCache.delete(filename); // Expirado
      }
    }

    // 3. Verificar si ya está en cola pendiente
    if (this.queue.has(url)) {
      return new Promise((resolve, reject) => {
        const existingItem = this.queue.get(url);
        if (existingItem) {
          const originalResolve = existingItem.resolve;
          const originalReject = existingItem.reject;

          existingItem.resolve = (newUrl) => {
            originalResolve(newUrl);
            resolve(newUrl);
          };
          existingItem.reject = (err) => {
            originalReject(err);
            reject(err);
          };
        }
      });
    }

    return new Promise((resolve, reject) => {
      this.queue.set(url, { oldUrl: url, filename, folder, resolve, reject });
      this.schedule();
    });
  }

  private schedule() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.processQueue(), this.DEBOUNCE_MS);
  }

  private async processQueue() {
    if (this.isProcessing || this.queue.size === 0) return;
    this.isProcessing = true;

    // Copiar y limpiar la cola actual
    const batch = Array.from(this.queue.values());
    this.queue.clear();

    logger.info(`[AssetQueue] 🔄 Procesando lote MASIVO de ${batch.length} URLs caducadas...`);

    const urlMap: Record<string, string> = {};
    let successCount = 0;
    let failCount = 0;

    // Procesar en chunks controlados
    for (let i = 0; i < batch.length; i += this.BATCH_CONCURRENCY) {
      const chunk = batch.slice(i, i + this.BATCH_CONCURRENCY);

      await Promise.all(
        chunk.map(async (item) => {
          try {
            if (this.isPermanentlyFailed(item.filename)) throw new Error('Permanently failed');

            // Optimización: Re-check cache por si se resolvió en el chunk anterior
            const cachedInBatch = this.successCache.get(item.filename);
            if (cachedInBatch && Date.now() - cachedInBatch.timestamp < this.CACHE_TTL) {
              urlMap[item.oldUrl] = cachedInBatch.url;
              item.resolve(cachedInBatch.url);
              successCount++;
              return;
            }

            // Solicitar firma con expiración extendida (24h)
            const res = await apiClient.getReadUrl(item.filename, item.folder, 86400);

            if (res && res.url) {
              urlMap[item.oldUrl] = res.url;
              this.successCache.set(item.filename, { url: res.url, timestamp: Date.now() });
              item.resolve(res.url);
              successCount++;
            } else {
              throw new Error('No URL returned from API');
            }
          } catch (err: any) {
            logger.warn(`[AssetQueue] ❌ Fallo en ${item.filename}`, err);
            this.failureCache.add(item.filename);
            failCount++;
            item.reject(err);
          }
        }),
      );
    }

    if (Object.keys(urlMap).length > 0) {
      logger.info(
        `[AssetQueue] ✅ Batch completado. Éxitos: ${successCount}, Fallos: ${failCount}.`,
      );
      window.dispatchEvent(
        new CustomEvent('vpa-assets-batch-updated', {
          detail: { updates: urlMap },
        }),
      );
    }

    this.isProcessing = false;

    if (this.queue.size > 0) {
      this.schedule();
    }
  }
}

export const assetRefreshQueue = new AssetRefreshQueue();
