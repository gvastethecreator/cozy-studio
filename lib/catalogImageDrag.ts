import { isWorkflowModuleEnabled } from './workflowModuleState';

export const CATALOG_IMAGE_DRAG_TYPE = 'application/x-cozy-catalog-image';

export function writeCatalogImageDrag(event: React.DragEvent, imageId: string) {
  event.stopPropagation();
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(CATALOG_IMAGE_DRAG_TYPE, imageId);
}

/** A catalog image on its way to Prompt Wizard. The Wizard page may not be mounted yet. */
export const WIZARD_ANALYZE_EVENT = 'cozy:wizard-analyze-image';
export const WIZARD_ORGANIZE_EVENT = 'cozy:wizard-organize-images';
let pendingWizardImageIds: string[] = [];
let pendingWizardSource: { name: string; dataUrl: string } | null = null;
let pendingWizardOrganizerIds: string[] = [];
let pendingWizardOrganizerWorkspaceId: string | null = null;
/** True when the pending images come from a Library selection, which the Wizard analyzes. */
let pendingWizardAnalyzeBatch = false;

/** Opens the Prompt Wizard tab and starts an analysis session with this catalog image. */
export function requestWizardAnalysis(imageId: string) {
  if (!isWorkflowModuleEnabled('prompt-wizard')) return;
  pendingWizardImageIds = [imageId];
  pendingWizardAnalyzeBatch = false;
  pendingWizardSource = null;
  if (window.location.hash !== '#prompt-wizard') window.location.hash = '#prompt-wizard';
  window.dispatchEvent(new Event(WIZARD_ANALYZE_EVENT));
}

/** Queues catalog images for analysis in Prompt Wizard, one at a time, after a confirm there. */
export function requestWizardBatchAnalysis(imageIds: readonly string[]) {
  if (!isWorkflowModuleEnabled('prompt-wizard') || imageIds.length === 0) return;
  pendingWizardImageIds = [...imageIds];
  pendingWizardAnalyzeBatch = true;
  pendingWizardSource = null;
  if (window.location.hash !== '#prompt-wizard') window.location.hash = '#prompt-wizard';
  window.dispatchEvent(new Event(WIZARD_ANALYZE_EVENT));
}

/** Queues selected catalog images for Cozy Organizer preview/plan inside Prompt Wizard. */
export function requestWizardOrganizerBatch(imageIds: readonly string[]) {
  if (!isWorkflowModuleEnabled('prompt-wizard') || imageIds.length === 0) return;
  pendingWizardOrganizerIds = [...imageIds];
  pendingWizardOrganizerWorkspaceId = null;
  if (window.location.hash !== '#prompt-wizard') window.location.hash = '#prompt-wizard';
  window.dispatchEvent(new Event(WIZARD_ORGANIZE_EVENT));
}

/** Opens Cozy Organizer with one workspace as its scope. Nothing runs until the person asks. */
export function requestWizardOrganizerWorkspace(workspaceId: string) {
  if (!isWorkflowModuleEnabled('prompt-wizard') || !workspaceId) return;
  pendingWizardOrganizerIds = [];
  pendingWizardOrganizerWorkspaceId = workspaceId;
  if (window.location.hash !== '#prompt-wizard') window.location.hash = '#prompt-wizard';
  window.dispatchEvent(new Event(WIZARD_ORGANIZE_EVENT));
}

/** Opens the Prompt Wizard tab with an uploaded Create reference image. */
export function requestWizardAnalysisFromSource(name: string, dataUrl: string) {
  if (!isWorkflowModuleEnabled('prompt-wizard') || !dataUrl) return;
  pendingWizardImageIds = [];
  pendingWizardAnalyzeBatch = false;
  pendingWizardSource = { name, dataUrl };
  if (window.location.hash !== '#prompt-wizard') window.location.hash = '#prompt-wizard';
  window.dispatchEvent(new Event(WIZARD_ANALYZE_EVENT));
}

/** The Wizard takes the queued request(s) once ready. A second call returns empty. */
export function takePendingWizardImage(): string | null {
  return pendingWizardImageIds.shift() ?? null;
}

/** `analyze`: a Library selection to analyze; otherwise the image only opens a session. */
export function takePendingWizardBatch(): { imageIds: string[]; analyze: boolean } {
  const next = { imageIds: [...pendingWizardImageIds], analyze: pendingWizardAnalyzeBatch };
  pendingWizardImageIds = [];
  pendingWizardAnalyzeBatch = false;
  return next;
}

export function takePendingWizardOrganizerBatch(): {
  imageIds: string[];
  workspaceId: string | null;
} {
  const next = {
    imageIds: [...pendingWizardOrganizerIds],
    workspaceId: pendingWizardOrganizerWorkspaceId,
  };
  pendingWizardOrganizerIds = [];
  pendingWizardOrganizerWorkspaceId = null;
  return next;
}

export function takePendingWizardSource(): { name: string; dataUrl: string } | null {
  const source = pendingWizardSource;
  pendingWizardSource = null;
  return source;
}

/** Drop target props for the Wizard tab: a catalog image dropped on it opens an analysis. */
export function wizardTabDropProps() {
  const accepts = (event: React.DragEvent) =>
    Array.from(event.dataTransfer.types).includes(CATALOG_IMAGE_DRAG_TYPE);
  return {
    onDragOver: (event: React.DragEvent) => {
      if (!accepts(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    },
    onDrop: (event: React.DragEvent) => {
      if (!accepts(event)) return;
      event.preventDefault();
      const imageId = event.dataTransfer.getData(CATALOG_IMAGE_DRAG_TYPE).trim();
      if (imageId && imageId.length <= 512) requestWizardAnalysis(imageId);
    },
  };
}
