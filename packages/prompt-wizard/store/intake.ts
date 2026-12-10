import { t } from '../../../lib/i18n';
import { getCatalogImageDetail } from '../../../services/studio-api/catalog';
import { sessionNameFor } from '../domain/session/createDefaultSession';
import { MediaType, SessionMode, type UploadedMedia } from '../types';
import { findClosestAspectRatio } from '../utils/imageUtils';
import { mediaFromFile } from '../utils/mediaFromFile';
import { runViewTransition } from '../utils/viewTransition';
import { measureSessionImage } from './index';
import { navigateWizard, readWizardNavigation } from './navigation';
import { sessionImageUrl, useWorkspaceStore } from './workspaceStore';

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
 * "No project" tray. `catalogImageId` is kept as `media.catalogImageId`; an uploaded or pasted
 * image enters Cozy's catalog when the session saves. The session is named by the
 * first sentence of the Cozy prompt, else by the file name, never by an id.
 */
export interface IntakeOptions {
  /** Go to the new session. A batch goes only to its first one. Default true. */
  navigate?: boolean;
  /** Measure the image now. A batch measures each image when its analysis starts. Default true. */
  measure?: boolean;
}

export async function startAnalysisWithMedia(
  media: UploadedMedia,
  catalogImageId?: string,
  prompt?: string | null,
  { navigate = true, measure = true }: IntakeOptions = {},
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
    name: sessionNameFor({ prompt, fileName: media.name }) || current.name,
    updatedAt: Date.now(),
  }));
  if (measure) void measureSessionImage(session, linked);
  if (navigate)
    runViewTransition(() => navigateWizard({ project, session, view: SessionMode.ANALYZER }));
  return session;
}

export async function startAnalysisWithFile(file: File): Promise<string | undefined> {
  return startAnalysisWithMedia(await mediaFromFile(file, file.name));
}

/**
 * Opens a session on a Cozy Library image. The session keeps only the catalog id; the
 * Wizard reads the bytes from the Library by that id and never copies them.
 */
export async function startAnalysisWithCatalogImage(
  imageId: string,
  options?: IntakeOptions,
): Promise<string | undefined> {
  const entry = await getCatalogImageDetail(imageId);
  if (entry.isDeleted || entry.sourceExists === false)
    throw new Error(t('promptWizard.generate.imageMissing'));
  const size =
    entry.width && entry.height
      ? {
          width: entry.width,
          height: entry.height,
          aspectRatio: findClosestAspectRatio(entry.width, entry.height),
        }
      : {};
  const media: UploadedMedia = {
    name: entry.filePath.split(/[\\/]/).pop() || entry.styleName || imageId,
    mimeType: entry.mimeType,
    type: MediaType.IMAGE,
    catalogImageId: imageId,
    previewUrl: sessionImageUrl(imageId),
    ...size,
  };
  return startAnalysisWithMedia(media, imageId, entry.prompt, options);
}
