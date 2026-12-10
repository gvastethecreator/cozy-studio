import type {
  AgentConnectResponse,
  PickFolderRequest,
  PickFolderResponse,
} from '../../packages/shared/src/systemContracts';
import { request } from './http';

/** Opens the operating system's folder dialog; resolves when the user closes it. */
export async function pickFolder(input: PickFolderRequest) {
  return request<PickFolderResponse>('/api/system/pick-folder', {
    method: 'POST',
    headers: { 'X-Requested-With': 'CozyStudio' },
    body: JSON.stringify(input),
    // The dialog stays open as long as the user needs; the server closes it after five minutes.
    signal: AbortSignal.timeout(6 * 60_000),
  });
}

export async function getAgentConnect(signal?: AbortSignal) {
  return request<AgentConnectResponse>('/api/agents/connect', { signal });
}
