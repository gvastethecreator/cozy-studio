/** Contracts for actions the local server performs on the user's own computer. */

import type { ServerText } from './serverMessages';

export const PICK_FOLDER_PURPOSES = ['images', 'studio-data', 'comfy'] as const;

export type PickFolderPurpose = (typeof PICK_FOLDER_PURPOSES)[number];

export interface PickFolderRequest {
  purpose: PickFolderPurpose;
  /** The dialog opens here when the folder exists. */
  initialPath?: string;
  title?: string;
}

export type PickFolderResponse =
  | { path: string }
  | { cancelled: true }
  | { unavailable: true; reason: string; reasonText?: ServerText };

export const AGENT_CLIENT_IDS = [
  'claude',
  'codex',
  'grok',
  'antigravity',
  'cursor',
  'copilot',
  'opencode',
  'claude-desktop',
  'other',
] as const;

export type AgentClientId = (typeof AGENT_CLIENT_IDS)[number];

/** How to register Studio's MCP server with each agent client, for this installation. */
export interface AgentConnectResponse {
  scriptPath: string;
  bunPath: string;
  /** A terminal command, or the entry for the settings file that `files` names. */
  snippets: Record<AgentClientId, string>;
  /** The user's settings file of a client without a command; null when only the client knows it. */
  files: Partial<Record<AgentClientId, string | null>>;
}
