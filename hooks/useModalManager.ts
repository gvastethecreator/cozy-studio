import { useCallback, useRef, useState } from 'react';
import type { GeneratedImageWithConfig } from '../types';

/**
 * Which image the viewer shows. Opening and closing are one plain state change each: the viewer
 * owns its motion, and the hash router owns the address (`handleOpenModal`, `handleCloseModal`).
 */
export const useModalManager = () => {
  const [modalImage, setModalImage] = useState<GeneratedImageWithConfig | null>(null);
  const [activeCarouselId, setActiveCarouselId] = useState<string | null>(null);
  // An image opened while the viewer still closes gets a new viewer, so the old one cannot close it.
  const [openCount, setOpenCount] = useState(0);
  const latestOpen = useRef(0);

  const openModal = useCallback((image: GeneratedImageWithConfig) => {
    setModalImage(image);
    setActiveCarouselId(image.id);
    latestOpen.current += 1;
    setOpenCount(latestOpen.current);
  }, []);

  /** With the `openCount` of a viewer it closes only that one; returns false when it is replaced. */
  const closeModal = useCallback((viewer?: number) => {
    if (viewer !== undefined && viewer !== latestOpen.current) return false;
    setModalImage(null);
    setActiveCarouselId(null);
    return true;
  }, []);

  return {
    modalImage,
    activeCarouselId,
    openCount,
    setActiveCarouselId,
    openModal,
    closeModal,
    isModalOpen: !!modalImage,
    setModalImage, // Exposed for specific direct updates if needed (e.g. generation finish)
  };
};
