import { isWorkflowModuleEnabled } from './workflowModuleState';

export const CATALOG_IMAGE_DRAG_TYPE = 'application/x-cozy-catalog-image';

export function writeCatalogImageDrag(event: React.DragEvent, imageId: string) {
  event.stopPropagation();
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(CATALOG_IMAGE_DRAG_TYPE, imageId);
}

/** A catalog image on its way to Prompt Wizard. The Wizard page may not be mounted yet. */
export const WIZARD_ANALYZE_EVENT = 'cozy:wizard-analyze-image';
let pendingWizardImageId: string | null = null;

/** Opens the Prompt Wizard tab and starts an analysis session with this catalog image. */
export function requestWizardAnalysis(imageId: string) {
  if (!isWorkflowModuleEnabled('prompt-wizard')) return;
  pendingWizardImageId = imageId;
  if (window.location.hash !== '#prompt-wizard') window.location.hash = '#prompt-wizard';
  window.dispatchEvent(new Event(WIZARD_ANALYZE_EVENT));
}

/** The Wizard takes the request once it is ready. A second call returns null. */
export function takePendingWizardImage(): string | null {
  const id = pendingWizardImageId;
  pendingWizardImageId = null;
  return id;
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
