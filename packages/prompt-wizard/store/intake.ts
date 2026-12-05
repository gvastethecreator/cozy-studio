import { getCatalogImageDetail } from '../../../services/studio-api/catalog';
import { materializeCatalogEntryImage } from '../../../lib/studioCatalogImageAdapter';
import { SessionMode, type UploadedMedia } from '../types';
import { mediaFromFile } from '../utils/mediaFromFile';
import { runViewTransition } from '../utils/viewTransition';
import { measureSessionImage } from './index';
import { navigateWizard, readWizardNavigation } from './navigation';
import { useWorkspaceStore } from './workspaceStore';

/** Creates a session in the open project and goes to it. */
export async function openNewSession(): Promise<string | undefined> {
  const project = useWorkspaceStore.getState().activeWorkspaceId;
  if (!project) return undefined;
  const session = await useWorkspaceStore.getState().createNewSession();
  if (session && readWizardNavigation().project === project)
    runViewTransition(() => navigateWizard({ project, session, view: SessionMode.ANALYZER }));
  return session;
}

/**
 * Opens a session with the image already loaded. It goes to the open project, or to the
 * "No project" tray. `catalogImageId` is kept as `media.catalogImageId`: the link to the Cozy
 * catalog image, not a copy of its bytes.
 */
export async function startAnalysisWithMedia(
  media: UploadedMedia,
  catalogImageId?: string,
): Promise<string | undefined> {
  const store = useWorkspaceStore.getState();
  const project = store.activeWorkspaceId ?? (await store.ensureInboxWorkspace());
  if (project !== useWorkspaceStore.getState().activeWorkspaceId)
    useWorkspaceStore.getState().setActiveWorkspaceId(project);
  const session = await useWorkspaceStore.getState().createNewSession();
  if (!session) return undefined;
  const linked = catalogImageId ? { ...media, catalogImageId } : media;
  await useWorkspaceStore.getState().updateSessionById(session, (current) => ({
    ...current,
    media: linked,
    name: media.name.replace(/\.[^.]+$/, '') || current.name,
    updatedAt: Date.now(),
  }));
  void measureSessionImage(session, linked);
  runViewTransition(() => navigateWizard({ project, session, view: SessionMode.ANALYZER }));
  return session;
}

export async function startAnalysisWithFile(file: File): Promise<string | undefined> {
  return startAnalysisWithMedia(await mediaFromFile(file, file.name));
}

/** Reads a Cozy catalog image by id and opens a session with it. */
export async function startAnalysisWithCatalogImage(imageId: string): Promise<string | undefined> {
  const entry = await getCatalogImageDetail(imageId);
  if (entry.sourceExists === false) throw new Error('The original image is unavailable.');
  const image = materializeCatalogEntryImage(entry);
  const response = await fetch(image.sourceUrl ?? image.src);
  if (!response.ok) throw new Error('Could not read the catalog image.');
  const blob = await response.blob();
  const extension = blob.type.split('/')[1]?.split('+')[0] ?? 'png';
  const name = entry.styleName ? `${entry.styleName}.${extension}` : `${imageId}.${extension}`;
  return startAnalysisWithMedia(await mediaFromFile(blob, name), imageId);
}
