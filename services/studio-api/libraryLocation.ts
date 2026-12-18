import type {
  LibraryChoice,
  LibraryLocationStatus,
} from '../../packages/shared/src/libraryLocation';
import { request } from './http';

export function getLibraryLocation(signal?: AbortSignal) {
  return request<LibraryLocationStatus>('/api/library-location', { signal });
}

export function answerLibraryLocation(choice: LibraryChoice, signal: AbortSignal) {
  return request<LibraryLocationStatus>('/api/library-location', {
    method: 'POST',
    signal,
    headers: { 'X-Requested-With': 'CozyStudio' },
    body: JSON.stringify({ choice }),
  });
}

export function dismissLibraryRepairNotice() {
  return request<{ ok: true }>('/api/library-location/notice/dismiss', { method: 'POST' });
}
