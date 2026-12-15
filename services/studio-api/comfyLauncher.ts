import type {
  ComfyLaunchStateResponse,
  ComfyLauncherSummary,
  ExtensionComfyStartResult,
} from '../../packages/shared/src/extensionApi/comfyLauncher';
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

export function startComfyLauncher() {
  return request<{ result: ExtensionComfyStartResult }>('/api/comfy/launcher/start', {
    method: 'POST',
  });
}
