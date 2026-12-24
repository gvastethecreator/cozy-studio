import type {
  StoreCodePreview,
  StoreConnecting,
  StoreDevice,
  StoreGiftOffer,
  StoreGiftResponse,
  StorePacksResponse,
  StoreSignOutResponse,
  StoreState,
} from '../../packages/shared/src/store';
import { getStudioApiBase, request } from './http';

/** What the person does in the Studio page; the server refuses it from anywhere else. */
function act<T>(path: string, method: 'POST' | 'DELETE', body?: unknown) {
  return request<T>(`/api/store${path}`, {
    method,
    headers: { 'X-Requested-With': 'CozyStudio' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export const getStoreState = () => request<StoreState>('/api/store');

export const connectStore = (language: string) =>
  act<StoreConnecting>('/connect', 'POST', { language });
export const cancelStoreConnect = () => act<void>('/connect', 'DELETE');
export const signOutOfStore = (everywhere: boolean) =>
  act<StoreSignOutResponse>(`/session${everywhere ? '?scope=all' : ''}`, 'DELETE');

export const listStorePacks = (progressOnly = false) =>
  request<StorePacksResponse>(`/api/store/packs${progressOnly ? '?progress=1' : ''}`);
export const installStorePack = (grant: string) =>
  act<StorePacksResponse>(`/packs/${grant}/install`, 'POST');
export const cancelStoreInstall = (grant: string) => act<void>(`/packs/${grant}/install`, 'DELETE');

export const previewStoreCode = (code: string) =>
  act<StoreCodePreview>('/codes/preview', 'POST', { code });
export const redeemStoreCode = (code: string) => act<void>('/codes/redeem', 'POST', { code });

export const listStoreGifts = () => request<StoreGiftOffer[]>('/api/store/gifts');
export const answerStoreGift = (id: string, answer: 'accept' | 'refuse') =>
  act<void>(`/gifts/${id}/${answer}`, 'POST');

export const getStoreAccount = () => act<{ email: string }>('/me', 'POST');
export const listStoreDevices = () => request<StoreDevice[]>('/api/store/devices');
export const removeStoreDevice = (id: string) => act<void>(`/devices/${id}`, 'DELETE');

export const getGift = (mode?: 'state') =>
  request<StoreGiftResponse>(`/api/store/gift${mode ? `?mode=${mode}` : ''}`);
export const lookForGift = () => request<StoreGiftResponse>('/api/store/gift?mode=look');
export const prepareGift = () => act<StoreGiftResponse>('/gift/prepare', 'POST');
export const openGift = () => act<StoreGiftResponse>('/gift/open', 'POST');
export const dismissGift = () => act<void>('/gift/dismiss', 'POST');

/** Pictures come through the local server, so the browser never contacts the store. */
export const storePictureUrl = (path: string) => `${getStudioApiBase()}${path}`;
