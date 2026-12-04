import { MonsterConfig } from './types';

export const MONSTER_CONFIG: MonsterConfig = {
  baseUrl: 'https://monster-cloud-web.vercel.app',
  // Authenticated cloud calls require a server-side credential broker.
  // Never place a shared secret in this browser bundle.
  apiKey: '',
  projectId: 'prompt-wizard-cauldron',
  workspaceId: 'ws_1767066957158',
  timeout: 15000,
  retries: 3,
  retryDelay: 1000,
  debug: false,
  caller: {
    id: 'prompt-wizard-web',
    name: 'Prompt Wizard Client',
    version: '12.2.3',
  },
};

export const isMonsterCloudConfigured = (): boolean =>
  Boolean(
    MONSTER_CONFIG.baseUrl &&
    MONSTER_CONFIG.apiKey &&
    MONSTER_CONFIG.projectId &&
    MONSTER_CONFIG.workspaceId,
  );
