import type { ComfyServerState } from '../packages/shared/src/comfyServer';

/** `#comfy`: ComfyUI's interface inside Studio. */
export const COMFY_VIEW_HASH = '#comfy';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
/** The names Studio frames ComfyUI under; ComfyUI listens on IPv4. */
const FRAMED = new Set(['localhost', '127.0.0.1']);

let returnHash = '';

export function openComfyView() {
  if (window.location.hash === COMFY_VIEW_HASH) return;
  returnHash = window.location.hash;
  window.location.hash = COMFY_VIEW_HASH;
}

export function leaveComfyView() {
  if (returnHash) {
    window.location.hash = returnHash;
    return;
  }
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Studio is open on this computer under a name ComfyUI can be framed with. */
export const studioCanFrameComfy = () => FRAMED.has(window.location.hostname);

/**
 * The frame's address: the server Studio found, under the host name of this page. ComfyUI refuses
 * a cross-site frame, and `localhost` and `127.0.0.1` are two sites. Null when Studio must not
 * frame it: another computer, or a page opened from another device.
 */
export function comfyFrameUrl(server: ComfyServerState['server']) {
  if (!server || !studioCanFrameComfy()) return null;
  const url = new URL(server.url);
  if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname)) return null;
  url.hostname = window.location.hostname;
  return url.origin;
}

/** The address for a browser tab; null when it only works on the computer that runs Studio. */
export function comfyTabUrl(server: ComfyServerState['server']) {
  if (!server) return null;
  const frame = comfyFrameUrl(server);
  if (frame) return frame;
  const remote = !LOOPBACK.has(new URL(server.url).hostname);
  return remote || LOOPBACK.has(window.location.hostname) ? server.url : null;
}

export type ComfyStatus = 'off' | 'starting' | 'running' | 'external' | 'failed';

export function comfyStatus(state: ComfyServerState, busy = false): ComfyStatus {
  if (state.launcher?.starting || busy) return 'starting';
  if (state.server) return state.server.handle ? 'running' : 'external';
  return state.launcher?.failure ? 'failed' : 'off';
}
