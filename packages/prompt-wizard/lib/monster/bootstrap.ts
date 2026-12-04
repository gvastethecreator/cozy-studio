import * as monster from './client';
import { monsterCache } from './cache';
import { logger } from '../logger';

/**
 * Bootstrap Logic (Step 4/10): Carga lo mínimo indispensable al iniciar.
 */
export async function executeBootstrap(workspaceId: string) {
  if (!workspaceId) return null;

  logger.info(`Iniciando Bootstrap para Workspace: ${workspaceId}`);

  try {
    // 1. Obtener datos del Workspace
    const wsRes = await monster.dataGet({ collection: 'workspaces', docId: workspaceId });

    // Si el documento no existe (404), no tiene sentido pedir sesiones o media
    if (!wsRes.ok) {
      if (wsRes.status === 404) {
        logger.info(`Workspace ${workspaceId} no encontrado en la nube (Document not found).`);
        return { workspace: null, sessions: [], media: [] };
      }
      throw new Error(wsRes.error?.message || 'Error desconocido en bootstrap');
    }

    const wsData = wsRes.data;

    // 2. Obtener sesiones recientes (limite 20)
    const sessRes = await monster.dataGet({
      collection: 'sessions',
      where: `workspaceId,==,${workspaceId}`,
      limit: 20,
    });

    // 3. Obtener media reciente vinculada
    const mediaRes = await monster.dataGet({
      collection: 'media',
      where: `workspaceId,==,${workspaceId}`,
      limit: 10,
    });

    const sessions = sessRes.ok && Array.isArray(sessRes.data) ? sessRes.data : [];
    sessions.sort((a: any, b: any) => (b.updatedAt || 0) - (a.updatedAt || 0));

    const media = mediaRes.ok && Array.isArray(mediaRes.data) ? mediaRes.data : [];

    return {
      workspace: wsData,
      sessions: sessions,
      media: media,
    };
  } catch (e) {
    logger.warn('Bootstrap remoto incompleto (operando en modo local-first)', e);
    return null;
  }
}

/**
 * Carga info del proyecto con caché de 24h.
 */
export async function getCachedProjectInfo(force = false) {
  if (!force) {
    const cached = monsterCache.get('project_info');
    if (cached) return cached;
  }

  try {
    const res = await monster.projectInfoGet();
    if (res.ok && res.data) {
      monsterCache.set('project_info', res.data, 24);
      return res.data;
    }
  } catch {
    return null;
  }
  return null;
}
