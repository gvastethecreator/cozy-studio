import { CODEX_HTTP_MAX_INPUT_IMAGES } from '../codexExecutionContract';
import {
  defineProviderManifest,
  GENERIC_DEFAULTS_FIELDS,
  STUDIO_MAX_INPUT_IMAGES,
} from './manifest';

export const codexProviderManifest = defineProviderManifest({
  id: 'codex',
  label: 'Codex app-server',
  shortLabel: 'Codex',
  runtimeKind: 'codex_app_server',
  auth: { cliLogin: true },
  requiresLocalRuntime: true,
  facts: {
    maxInputImages: Math.min(STUDIO_MAX_INPUT_IMAGES, CODEX_HTTP_MAX_INPUT_IMAGES),
    controls: ['ratio', 'count', 'model', 'negative', 'reasoning', 'speed'],
    features: ['multi_reference', 'exact_layout'],
  },
  readiness: {
    activeDetail: 'Codex Product Runtime adapter is available.',
    plannedDetail: 'Codex adapter is available.',
    missingDetail: 'Start Codex Product Runtime and sign in through Codex.',
  },
  order: 1,
  ui: { settings: { kind: 'fields', fields: GENERIC_DEFAULTS_FIELDS }, composer: 'codex' },
});
