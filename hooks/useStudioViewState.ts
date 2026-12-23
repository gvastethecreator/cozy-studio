import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Attachment, AspectRatio, GeneratedImageWithConfig } from '../types';
import { STUDIO_OPEN_SETTINGS_EVENT } from '../lib/studioSettingsDomains';
import type { ImageEditorDraft } from '../components/ImageEditorModal';

interface UseStudioViewStateProps {
  closeOverlay: () => void;
}

interface EditorState {
  isOpen: boolean;
  image: Attachment | null;
  viewer?: GeneratedImageWithConfig | null;
}

const INITIAL_EDITOR_STATE: EditorState = { isOpen: false, image: null };

export interface StudioViewStateController {
  queue: {
    isOpen: boolean;
    setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  };
  editor: {
    drafts: Map<string, ImageEditorDraft>;
    isOpen: boolean;
    setIsOpen: (value: React.SetStateAction<boolean>) => void;
    image: Attachment | null;
    setImage: (value: React.SetStateAction<Attachment | null>) => void;
    viewer: GeneratedImageWithConfig | null;
    open: (
      attachment: Attachment,
      openEditorRoute: () => void,
      viewer?: GeneratedImageWithConfig | null,
    ) => void;
    close: () => void;
    closeState: () => void;
  };
  preview: {
    ratio: AspectRatio | null;
    setRatio: React.Dispatch<React.SetStateAction<AspectRatio | null>>;
  };
  overlays: {
    settings: {
      isOpen: boolean;
      open: () => void;
      close: () => void;
    };
    /** Focuses the Create prompt; the shell's Compose action. */
    compose: {
      open: () => void;
    };
  };
  actions: {
    handleDownloadAndClear: () => Promise<boolean>;
    reset: () => void;
  };
}

export function useStudioViewState({
  closeOverlay,
}: UseStudioViewStateProps): StudioViewStateController {
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [editorState, setEditorState] = useState<EditorState>(INITIAL_EDITOR_STATE);
  const editorDrafts = useRef(new Map<string, ImageEditorDraft>());
  const [previewRatio, setPreviewRatio] = useState<AspectRatio | null>(null);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const settingsOpenRef = useRef(false);

  const openSettings = useCallback(() => {
    settingsOpenRef.current = true;
    setIsSettingsModalOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    settingsOpenRef.current = false;
    setIsSettingsModalOpen(false);
  }, []);

  // Surfaces far from this state, such as the empty style catalog, open settings by event.
  useEffect(() => {
    window.addEventListener(STUDIO_OPEN_SETTINGS_EVENT, openSettings);
    return () => window.removeEventListener(STUDIO_OPEN_SETTINGS_EVENT, openSettings);
  }, [openSettings]);

  useEffect(() => {
    const closeBeforeSettingsMounts = (event: KeyboardEvent) => {
      if (!settingsOpenRef.current || event.key !== 'Escape' || event.defaultPrevented) return;
      const activeDialog = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[aria-modal="true"], dialog[open]:not([aria-modal="false"])',
        ),
      ).some((dialog) => !dialog.closest('[inert]') && dialog.getClientRects().length > 0);
      if (activeDialog) return;
      event.preventDefault();
      closeSettings();
    };
    document.addEventListener('keydown', closeBeforeSettingsMounts);
    return () => document.removeEventListener('keydown', closeBeforeSettingsMounts);
  }, [closeSettings]);

  const openCompose = useCallback(() => {
    document.querySelector<HTMLButtonElement>('[role="tab"][data-configure-tab]')?.click();
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('[data-prompt-input]')?.focus(),
    );
  }, []);

  const openEditor = useCallback(
    (
      attachment: Attachment,
      openEditorRoute: () => void,
      viewer?: GeneratedImageWithConfig | null,
    ) => {
      setEditorState({ isOpen: true, image: attachment, viewer });
      openEditorRoute();
    },
    [],
  );

  const closeEditor = useCallback(() => {
    setEditorState(INITIAL_EDITOR_STATE);
    closeOverlay();
  }, [closeOverlay]);

  const handleDownloadAndClear = useCallback(async () => {
    return false;
  }, []);

  const resetViewState = useCallback(() => {
    settingsOpenRef.current = false;
    setIsQueueOpen(false);
    setEditorState(INITIAL_EDITOR_STATE);
    setPreviewRatio(null);
    setIsSettingsModalOpen(false);
  }, []);

  const setEditorIsOpen = useCallback((value: React.SetStateAction<boolean>) => {
    setEditorState((prev) => ({
      ...prev,
      isOpen: typeof value === 'function' ? value(prev.isOpen) : value,
    }));
  }, []);

  const setEditorImage = useCallback((value: React.SetStateAction<Attachment | null>) => {
    setEditorState((prev) => {
      const image = typeof value === 'function' ? value(prev.image) : value;
      return image === prev.image ? prev : { ...prev, image, viewer: null };
    });
  }, []);

  const closeEditorState = useCallback(() => {
    setEditorState(INITIAL_EDITOR_STATE);
  }, []);

  return {
    queue: {
      isOpen: isQueueOpen,
      setIsOpen: setIsQueueOpen,
    },
    editor: {
      drafts: editorDrafts.current,
      isOpen: editorState.isOpen,
      setIsOpen: setEditorIsOpen,
      image: editorState.image,
      viewer: editorState.viewer ?? null,
      setImage: setEditorImage,
      open: openEditor,
      close: closeEditor,
      closeState: closeEditorState,
    },
    preview: {
      ratio: previewRatio,
      setRatio: setPreviewRatio,
    },
    overlays: {
      settings: {
        isOpen: isSettingsModalOpen,
        open: openSettings,
        close: closeSettings,
      },
      compose: {
        open: openCompose,
      },
    },
    actions: {
      handleDownloadAndClear,
      reset: resetViewState,
    },
  };
}
