import { create } from 'zustand';

/**
 * The piece in focus, shared by the image overlay and the Elements section.
 * They talk only through this store. Not persisted.
 */
export interface ReportFocusState {
  sessionId: string | null;
  elementId: string | null;
  /** Where the focus came from, so the other side can scroll or highlight without echoing back. */
  source: 'overlay' | 'elements' | null;
  focusElement: (sessionId: string, elementId: string, source: 'overlay' | 'elements') => void;
  clearFocus: () => void;
}

export const useReportFocus = create<ReportFocusState>((set) => ({
  sessionId: null,
  elementId: null,
  source: null,
  focusElement: (sessionId, elementId, source) => set({ sessionId, elementId, source }),
  clearFocus: () => set({ sessionId: null, elementId: null, source: null }),
}));
