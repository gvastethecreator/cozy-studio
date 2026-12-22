import type {
  ComfyLaunchStateResponse,
  ComfyLauncherSummary,
  ExtensionComfyStartResult,
} from '../../packages/shared/src/extensionApi/comfyLauncher';
import type { ComfyServerState } from '../../packages/shared/src/comfyServer';
import { request } from './http';

// The ComfyUI launcher of code extensions (Extension API 1.6.0). Allow, Not now and Revoke are the
// user's clicks; Create's Start ComfyUI asks the enabled launcher extension.

export function getComfyLaunchState() {
  return request<ComfyLaunchStateResponse>('/api/ext-host/comfy');
}

export function answerComfyLaunchRequest(requestId: string, allow: boolean) {
  const path = `/api/ext-host/comfy/requests/${encodeURIComponent(requestId)}`;
  return request<ComfyLaunchStateResponse>(allow ? `${path}/allow` : path, {
    method: allow ? 'POST' : 'DELETE',
  });
}

export function revokeComfyLaunchGrant(extensionId: string, installId: string) {
  return request<ComfyLaunchStateResponse>(
    `/api/ext-host/extensions/${encodeURIComponent(extensionId)}/comfy/grants/${encodeURIComponent(installId)}`,
    { method: 'DELETE' },
  );
}

export function getComfyLauncher() {
  return request<{ launcher: ComfyLauncherSummary | null }>('/api/comfy/launcher');
}

export function stopComfyLauncherStart() {
  return request<{ launcher: ComfyLauncherSummary | null }>('/api/comfy/launcher/start', {
    method: 'DELETE',
  });
}

/** `installId` continues the start of the install the user just allowed. */
export function startComfyLauncher(installId?: string) {
  return request<{ result: ExtensionComfyStartResult }>('/api/comfy/launcher/start', {
    method: 'POST',
    ...(installId ? { body: JSON.stringify({ installId }) } : {}),
  });
}

export function getComfyServer(detect: boolean) {
  return request<ComfyServerState>(`/api/comfy/server${detect ? '?detect=1' : ''}`);
}

/** Fails with code `comfy_busy` while ComfyUI has work, until `force`. */
export function stopComfyServer(handle: string, force: boolean) {
  return request<{ launcher: ComfyLauncherSummary | null }>(
    `/api/comfy/launcher/servers/${encodeURIComponent(handle)}${force ? '?force=1' : ''}`,
    { method: 'DELETE' },
  );
}

export function holdComfyServer(handle: string) {
  return request<{ launcher: ComfyLauncherSummary | null }>(
    `/api/comfy/launcher/servers/${encodeURIComponent(handle)}/hold`,
    { method: 'POST' },
  );
}

/** Opens the failed start's log on this computer; the server knows which file. */
export function openComfyStartLog() {
  return request<{ ok: true }>('/api/comfy/launcher/open-log', {
    method: 'POST',
    headers: { 'X-Requested-With': 'CozyStudio' },
  });
}
