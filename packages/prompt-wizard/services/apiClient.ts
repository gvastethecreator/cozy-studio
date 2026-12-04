import * as monster from '../lib/monster/client';
import { executeBootstrap, getCachedProjectInfo } from '../lib/monster/bootstrap';
import { isMonsterCloudConfigured, MONSTER_CONFIG } from '../lib/monster/config';

// Helper crítico: /api/proto/image exige metadata: Record<string,string>
function toStringRecord(input: Record<string, any>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (value === null) {
      out[key] = 'null';
      continue;
    }
    out[key] = typeof value === 'string' ? value : JSON.stringify(value);
  }
  return out;
}

class ApiClient {
  private isOnline: boolean = navigator.onLine;
  private warmingPromise: Promise<any> | null = null;
  private hasWarmedUp: boolean = false;
  private lastWarmupTime: number = 0;
  private readonly WARMUP_COOLDOWN = 300000; // 5 min (Regla 3)

  constructor() {
    window.addEventListener('online', () => {
      this.isOnline = true;
    });
    window.addEventListener('offline', () => {
      this.isOnline = false;
    });
  }

  async warmupPing(): Promise<any> {
    if (!isMonsterCloudConfigured()) {
      return {
        ok: false,
        disabled: true,
        error: { message: 'Monster Cloud requiere un broker de credenciales del lado servidor.' },
      };
    }
    const now = Date.now();
    if (this.warmingPromise) return this.warmingPromise;
    if (this.hasWarmedUp && now - this.lastWarmupTime < this.WARMUP_COOLDOWN) return { ok: true };
    if (!this.isOnline) return { ok: false };

    this.warmingPromise = (async () => {
      try {
        const start = performance.now();
        await fetch(`${MONSTER_CONFIG.baseUrl}/api/proto/ping`, { method: 'GET' });
        // Regla 2: Verbose=false para ahorrar cuota
        const healthRes = await monster.healthGet({
          checks: 'firestore,storage,write',
          verbose: false,
        });

        this.hasWarmedUp = healthRes.ok;
        this.lastWarmupTime = Date.now();
        return { ok: healthRes.ok, health: healthRes.data, latency: performance.now() - start };
      } catch {
        return { ok: false };
      } finally {
        this.warmingPromise = null;
      }
    })();
    return this.warmingPromise;
  }

  async warmUp() {
    return this.warmupPing();
  }

  async bootstrap(workspaceId: string) {
    if (!this.isOnline) return null;
    await this.warmupPing();
    return executeBootstrap(workspaceId);
  }

  async postData(collection: string, docId: string | undefined, data: any): Promise<any> {
    const enrichedData = {
      ...data,
      projectId: MONSTER_CONFIG.projectId,
      workspaceId: MONSTER_CONFIG.workspaceId,
      updatedAt: Date.now(),
      callerId: MONSTER_CONFIG.caller?.id,
      sessionId: localStorage.getItem('vpa_active_session_id') || 'unknown',
    };
    const res = await monster.dataUpsert({ collection, docId, data: enrichedData });
    if (!res.ok) throw res.error;
    return res.data;
  }

  async deleteData(collection: string, docId: string): Promise<any> {
    await monster.eventCreate({
      type: 'deletion',
      data: { collection, docId, action: 'DELETE_DATA', callerId: MONSTER_CONFIG.caller?.id },
    });
    const res = await monster.dataDelete({ collection, docId });
    if (!res.ok) throw res.error;
    return res.data;
  }

  async uploadImage(
    base64Data: string,
    filename: string,
    folder: string,
    isPublic: boolean,
    mimeType: string,
    metadata: any,
  ) {
    const fullDataUri = base64Data.startsWith('data:')
      ? base64Data
      : `data:${mimeType};base64,${base64Data}`;

    const enrichedMetadata = toStringRecord({
      ...metadata,
      projectId: MONSTER_CONFIG.projectId,
      workspaceId: MONSTER_CONFIG.workspaceId,
      uploadedAt: Date.now(),
    });

    // Regla 4: WebP siempre para ahorrar cuota.
    const res = await monster.imageUpload({
      imageBase64: fullDataUri,
      filename,
      folder,
      makePublic: isPublic,
      convertToWebp: true,
      webpQuality: 85,
      metadata: enrichedMetadata as any,
    });

    if (!res.ok) throw res.error;
    return res.data;
  }

  async uploadLargeFile(
    file: File,
    folder: string,
    isPublic: boolean,
    metadata: any,
    onProgress: (p: number) => void,
  ): Promise<{ url: string; path: string; filename: string }> {
    const cleanFilename = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
    const safeMimeType = file.type || 'application/octet-stream';

    const commonMetadata = toStringRecord({
      ...metadata,
      projectId: MONSTER_CONFIG.projectId,
      originalSize: file.size,
      uploadedAt: Date.now(),
    });

    const writeRes = await monster.signedUrlWrite({
      filename: cleanFilename,
      folder,
      contentType: safeMimeType,
      method: 'PUT',
    });
    if (!writeRes.ok) throw writeRes.error;
    const { url: uploadUrl, path } = writeRes.data;

    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', safeMimeType);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve(true);
        else reject(new Error(`Status: ${xhr.status}`));
      };
      xhr.onerror = () => reject(new Error('Network Error'));
      xhr.send(file);
    });

    const finalizeRes = await monster.signedUrlFinalize({
      filename: cleanFilename,
      folder,
      makePublic: isPublic,
      metadata: commonMetadata as any,
    });

    if (!finalizeRes.ok) throw finalizeRes.error;

    return {
      url: finalizeRes.data.publicUrl || finalizeRes.data.url,
      path,
      filename: cleanFilename,
    };
  }

  async uploadMedia(
    base64Data: string,
    filename: string,
    folder: string,
    mimeType: string,
    isPublic = false,
  ): Promise<{ url: string; path: string; filename?: string }> {
    const estimatedSizeBytes = base64Data.length * 0.75;
    const commonMetadata = {
      workspaceId: MONSTER_CONFIG.workspaceId,
      projectId: MONSTER_CONFIG.projectId,
    };

    if (estimatedSizeBytes > 4.2 * 1024 * 1024) {
      const blob = this.base64ToBlob(base64Data, mimeType);
      const file = new File([blob], filename, { type: mimeType });
      return this.uploadLargeFile(file, folder, isPublic, commonMetadata, () => {});
    } else {
      const data = await this.uploadImage(
        base64Data,
        filename,
        folder,
        isPublic,
        mimeType,
        commonMetadata,
      );
      return { url: data.publicUrl || data.url, path: data.path, filename: data.filename };
    }
  }

  async trashAsset(url: string) {
    if (!url || !url.startsWith('http') || !this.isOnline) return;
    try {
      const urlObj = new URL(url);
      let filename = urlObj.searchParams.get('filename');
      let folder = urlObj.searchParams.get('folder') || 'trash';
      if (filename) {
        await monster.eventCreate({
          type: 'deletion',
          data: { action: 'TRASH_ASSET', url, filename, folder },
        });
        await monster.imagePatch({
          filename,
          folder,
          metadata: { status: 'deleted', deletedAt: Date.now() },
        });
      }
    } catch {}
  }

  async getStats() {
    return (await monster.statsGet({ include: 'storage,collections,events' })).data;
  }
  async getData(params: any) {
    return monster.dataGet(params);
  }

  async batchOperations(ops: any[]) {
    // STRATEGY: Client-side throttling with Larger Chunks.
    // Optimizing chunk size to 15 to reduce HTTP overhead while keeping it safe for server processing.
    // This helps significantly when syncing larger datasets (e.g. 70+ items).
    const CHUNK_SIZE = 15;
    const results: any[] = [];
    const DELAY_MS = 800; // 0.8s wait between chunks

    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);

      const promises = chunk.map((op) => {
        if (op.type === 'delete') {
          return monster.dataDelete({ collection: op.collection, docId: op.docId });
        }
        // Treat 'create' as upsert for idempotency
        return monster.dataUpsert({ collection: op.collection, docId: op.docId, data: op.data });
      });

      const chunkResults = await Promise.all(promises);

      // Fail fast on error
      const failure = chunkResults.find((r) => !r.ok);
      if (failure) {
        return {
          ok: false,
          error: failure.error || { message: 'Operation failed during batch processing' },
        };
      }

      results.push(...chunkResults.map((r) => r.data));

      // Throttle if there are more chunks
      if (i + CHUNK_SIZE < ops.length) {
        await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
      }
    }

    return { ok: true, data: results };
  }

  async getProjectInfo(force = false) {
    return getCachedProjectInfo(force);
  }
  async listCollections(counts = true, stats = true) {
    return monster.collectionsList({ includeCounts: counts, includeStats: stats });
  }
  async searchGlobal(q: string, cols: string[], fields: string[]) {
    return monster.dataSearch({ query: q, collections: cols, fields });
  }
  async neuralSearch(q: string, col: string) {
    return monster.semanticSearch({ query: q, collection: col });
  }
  async exportCollection(col: string, limit?: number) {
    return monster.dataExport({ collection: col, limit });
  }
  async runCleanup(dryRun: boolean) {
    return monster.storageCleanup({ dryRun });
  }
  async getImageMetadata(f: string, fold: string) {
    return (await monster.imageGet({ filename: f, folder: fold })).data;
  }
  async getReadUrl(f: string, fold: string, exp: number) {
    return (await monster.signedUrlRead({ filename: f, folder: fold, expiresInSec: exp })).data;
  }
  async patchImage(payload: any) {
    return (await monster.imagePatch(payload)).data;
  }

  private base64ToBlob(base64: string, contentType: string): Blob {
    const cleanBase64 = base64.replace(/^data:.*;base64,/, '').trim();
    const byteCharacters = atob(cleanBase64);
    const byteArrays = [];
    for (let offset = 0; offset < byteCharacters.length; offset += 512) {
      const slice = byteCharacters.slice(offset, offset + 512);
      const byteNumbers = new Uint8Array(slice.length);
      for (let i = 0; i < slice.length; i++) byteNumbers[i] = slice.charCodeAt(i);
      byteArrays.push(new Uint8Array(byteNumbers));
    }
    return new Blob(byteArrays, { type: contentType });
  }
  get onlineStatus(): boolean {
    return this.isOnline;
  }
}

export const apiClient = new ApiClient();
