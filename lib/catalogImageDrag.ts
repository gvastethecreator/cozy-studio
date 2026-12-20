import { isWorkflowModuleEnabled } from './workflowModuleState';

export const CATALOG_IMAGE_DRAG_TYPE = 'application/x-cozy-catalog-image';

export function writeCatalogImageDrag(event: React.DragEvent, imageId: string) {
  event.stopPropagation();
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(CATALOG_IMAGE_DRAG_TYPE, imageId);
}

export function catalogDropProps(open: (imageId: string) => void) {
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
      if (imageId && imageId.length <= 512) open(imageId);
    },
  };
}
