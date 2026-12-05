export const ANALYSIS_PROVIDER_IDS = [
  'claude-code',
  'codex',
  'opencode',
  'ollama',
  'manual',
] as const;

export const DEFAULT_ANALYSIS_PROVIDER_ID: BuiltinAnalysisProviderId = 'claude-code';

export type BuiltinAnalysisProviderId = (typeof ANALYSIS_PROVIDER_IDS)[number];

/** Custom ACP clients use `acp:<slug>`. Built-in ids stay unchanged. */
export type AnalysisProviderId = BuiltinAnalysisProviderId | `acp:${string}`;

const ACP_PROVIDER_ID = /^acp:[a-z](?:[a-z0-9-]{0,39}[a-z0-9])?$/;

export type ProviderTransport = 'local-cli' | 'local-http' | 'acp' | 'manual';
export type ProviderAvailability =
  | 'not-checked'
  | 'detected'
  | 'not-detected'
  | 'unsupported-client';
export type ProviderAuthentication = 'not-checked' | 'succeeded' | 'required';
export type ProviderSupport = 'supported' | 'unsupported' | 'not-checked';
export type ProviderProtocol = 'not-checked' | 'v1' | 'unsupported' | 'error';

export interface AnalysisProviderDefinition {
  id: BuiltinAnalysisProviderId;
  label: string;
  transport: ProviderTransport;
  /** An implemented transport. This is not a claim that the installed client is ready. */
  automaticAnalysis: boolean;
  manualTransfer: boolean;
  detail: string;
}

export const ANALYSIS_PROVIDER_REGISTRY: readonly AnalysisProviderDefinition[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    transport: 'local-cli',
    automaticAnalysis: true,
    manualTransfer: true,
    detail:
      'Envía la imagen a Anthropic mediante la sesión de tu instalación de Claude Code. Wizard comprueba la sesión antes de analizar.',
  },
  {
    id: 'codex',
    label: 'Codex',
    transport: 'manual',
    automaticAnalysis: false,
    manualTransfer: true,
    detail:
      'Usa el Codex que Cozy instala, en modo de solo lectura y sin herramientas. Si Cozy no lo entrega, exporta el paquete e importa el informe a mano.',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    transport: 'acp',
    automaticAnalysis: false,
    manualTransfer: true,
    detail:
      'Transporte ACP con opencode acp --pure. Las herramientas se niegan en la configuración de ese proceso. La imagen se confirma con initialize, sin inferencia, y hasta entonces no está listo.',
  },
  {
    id: 'ollama',
    label: 'Local (privado) · Ollama',
    transport: 'local-http',
    automaticAnalysis: true,
    manualTransfer: false,
    detail:
      'Usa un modelo de visión instalado en este equipo. Wizard bloquea modelos remotos y no descarga modelos.',
  },
  {
    // Its own option: any agent, through an exported package and an imported JSON report.
    id: 'manual',
    label: 'Intercambio manual',
    transport: 'manual',
    automaticAnalysis: false,
    manualTransfer: true,
    detail:
      'Exporta un paquete con la imagen y las instrucciones, analízalo en el agente que quieras e importa su informe JSON. Wizard no ejecuta ningún cliente.',
  },
];

/** Ollama library tags with vision support. Suggested only; never pulled automatically. */
export const OLLAMA_SUGGESTED_VISION_MODELS = [
  'gemma4:12b',
  'qwen3.8:27b',
  'qwen4:35b-a3b',
] as const;
export const OLLAMA_MINIMUM_PRIVATE_VERSION = '0.40.19';
export const OLLAMA_MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

export interface VisualProviderCapability {
  id: AnalysisProviderId;
  label: string;
  transport: ProviderTransport;
  automaticAnalysis: boolean;
  manualTransfer: boolean;
  availability: ProviderAvailability;
  authentication: ProviderAuthentication;
  image: ProviderSupport;
  text: ProviderSupport;
  structuredReport: ProviderSupport;
  protocol: ProviderProtocol;
  version?: string;
  /** Installed local vision models (Ollama only). */
  models?: string[];
}

export interface VisualProviderDescriptor extends VisualProviderCapability {
  runtimeVerification: 'not-run';
  structuredOutput: 'native-schema' | 'manual-import';
  detail: string;
  doctor?: {
    versionCommand: 'passed' | 'failed' | 'not-run';
    helpCommand: 'passed' | 'failed' | 'not-run';
    advertisedFlags: string[];
    errorCode?: string;
  };
}

const TRANSPORTS = new Set<ProviderTransport>(['local-cli', 'local-http', 'acp', 'manual']);
const AVAILABILITY = new Set<ProviderAvailability>([
  'not-checked',
  'detected',
  'not-detected',
  'unsupported-client',
]);
const AUTHENTICATION = new Set<ProviderAuthentication>(['not-checked', 'succeeded', 'required']);
const SUPPORT = new Set<ProviderSupport>(['supported', 'unsupported', 'not-checked']);
const PROTOCOLS = new Set<ProviderProtocol>(['not-checked', 'v1', 'unsupported', 'error']);
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[A-Za-z0-9.-]{1,40})?$/;

export const parseAnalysisProviderId = (value: unknown): AnalysisProviderId | undefined => {
  if (typeof value !== 'string' || value.length > 48) return undefined;
  if ((ANALYSIS_PROVIDER_IDS as readonly string[]).includes(value))
    return value as BuiltinAnalysisProviderId;
  if (ACP_PROVIDER_ID.test(value)) return value as `acp:${string}`;
  return undefined;
};

export const isAnalysisProviderId = (value: unknown): value is AnalysisProviderId =>
  parseAnalysisProviderId(value) !== undefined;

export const isCustomAcpId = (value: unknown): value is `acp:${string}` =>
  typeof value === 'string' && ACP_PROVIDER_ID.test(value);

/** Clients Wizard no longer analyses with. A stored id from this list reads as the default. */
export const RETIRED_ANALYSIS_PROVIDER_IDS: readonly string[] = ['gemini', 'grok', 'antigravity'];

export const isRetiredAnalysisProviderId = (value: unknown): boolean =>
  typeof value === 'string' && RETIRED_ANALYSIS_PROVIDER_IDS.includes(value);

/**
 * The selection shown in the UI. A stored retired id, or no selection, uses Claude Code.
 * A failed client does not call this to switch providers.
 */
export const selectedAnalysisProviderId = (value: unknown): AnalysisProviderId => {
  if (isRetiredAnalysisProviderId(value) || value === undefined || value === null || value === '')
    return DEFAULT_ANALYSIS_PROVIDER_ID;
  return parseAnalysisProviderId(value) ?? DEFAULT_ANALYSIS_PROVIDER_ID;
};

/** Claude Code, Cozy's Codex, OpenCode, Ollama, and a syntactically valid custom ACP id have a transport. */
export const visualTransportIsAutomatic = (id: AnalysisProviderId): boolean =>
  id === 'claude-code' ||
  id === 'codex' ||
  id === 'opencode' ||
  id === 'ollama' ||
  isCustomAcpId(id);

const choice = <T extends string>(value: unknown, allowed: Set<T>, fallback: T): T =>
  typeof value === 'string' && allowed.has(value as T) ? (value as T) : fallback;

const labelFor = (id: AnalysisProviderId, value: unknown): string => {
  if (typeof value === 'string' && value.trim() && value.length <= 80 && !/\p{Cc}/u.test(value))
    return value.trim();
  return ANALYSIS_PROVIDER_REGISTRY.find((item) => item.id === id)?.label ?? id;
};

export const readProviderCapability = (value: unknown): VisualProviderCapability | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const id = parseAnalysisProviderId(record.id);
  if (!id) return undefined;
  const version =
    typeof record.version === 'string' && VERSION.test(record.version) ? record.version : undefined;
  const models = Array.isArray(record.models)
    ? record.models
        .filter((name): name is string => typeof name === 'string' && OLLAMA_MODEL_NAME.test(name))
        .slice(0, 20)
    : undefined;
  return {
    id,
    label: labelFor(id, record.label),
    transport: choice(record.transport, TRANSPORTS, 'manual'),
    automaticAnalysis: record.automaticAnalysis === true,
    manualTransfer: record.manualTransfer !== false,
    availability: choice(record.availability, AVAILABILITY, 'not-checked'),
    authentication: choice(record.authentication, AUTHENTICATION, 'not-checked'),
    image: choice(record.image, SUPPORT, 'not-checked'),
    text: choice(record.text, SUPPORT, 'not-checked'),
    structuredReport: choice(record.structuredReport, SUPPORT, 'not-checked'),
    protocol: choice(record.protocol, PROTOCOLS, 'not-checked'),
    ...(version ? { version } : {}),
    ...(models ? { models } : {}),
  };
};

let capabilities: readonly VisualProviderCapability[] = [];
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of listeners) listener();
};

export const getProviderCapabilities = (): readonly VisualProviderCapability[] => capabilities;

export const subscribeProviderCapabilities = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const replaceProviderCapabilities = (records: readonly unknown[]): void => {
  const next: VisualProviderCapability[] = [];
  for (const record of records) {
    const capability = readProviderCapability(record);
    if (capability && !next.some((item) => item.id === capability.id)) next.push(capability);
    if (next.length >= 20) break;
  }
  capabilities = next;
  emit();
};

let pendingLoad: Promise<void> | undefined;

export const loadProviderCapabilities = (
  load: () => Promise<readonly unknown[]>,
): Promise<void> => {
  pendingLoad ??= load()
    .then((records) => replaceProviderCapabilities(records))
    .catch(() => undefined)
    .finally(() => {
      pendingLoad = undefined;
    });
  return pendingLoad;
};

export const noteProviderAuthentication = (
  id: AnalysisProviderId,
  authentication: ProviderAuthentication,
): void => {
  const index = capabilities.findIndex((item) => item.id === id);
  if (index < 0) return;
  const next = capabilities.slice();
  next[index] = { ...next[index], authentication };
  capabilities = next;
  emit();
};

/**
 * Inspected transport readiness. Claude also requires a verified native session.
 */
export const providerReadyForAnalysis = (
  id: string,
  items: readonly VisualProviderCapability[] = capabilities,
): boolean => {
  const capability = items.find((item) => item.id === id);
  if (!capability || capability.availability !== 'detected') return false;
  if (id === 'ollama') {
    return (
      capability.automaticAnalysis &&
      capability.protocol === 'v1' &&
      capability.image === 'supported' &&
      Boolean(capability.models?.length)
    );
  }
  if (capability.transport === 'acp' || isCustomAcpId(id) || id === 'opencode') {
    return (
      capability.automaticAnalysis &&
      capability.protocol === 'v1' &&
      capability.image === 'supported'
    );
  }
  if (id === 'claude-code' && capability.authentication !== 'succeeded') return false;
  return capability.automaticAnalysis && capability.transport === 'local-cli';
};

const authLabel = (authentication: ProviderAuthentication): string =>
  authentication === 'required'
    ? 'necesita iniciar sesión'
    : authentication === 'succeeded'
      ? 'sesión verificada'
      : 'sesión sin verificar';

/** Keep the user's explicit choice when it still identifies an available local vision model. */
export const ollamaModelFor = (
  saved: unknown,
  capability: VisualProviderCapability | undefined,
): string | undefined =>
  typeof saved === 'string' && capability?.models?.includes(saved) ? saved : undefined;

/** Not installed, not running, no vision model, ready. */
const ollamaStatusLabel = (capability: VisualProviderCapability): string => {
  if (providerReadyForAnalysis('ollama', [capability])) {
    const count = capability.models?.length ?? 0;
    return `${count} ${count === 1 ? 'modelo de visión local' : 'modelos de visión locales'}${capability.version ? ` · Ollama ${capability.version}` : ''}`;
  }
  if (capability.availability === 'not-detected') return 'Ollama no instalado';
  if (capability.protocol === 'error') return 'Ollama no está en ejecución';
  if (capability.protocol === 'unsupported')
    return `Actualiza a Ollama ${OLLAMA_MINIMUM_PRIVATE_VERSION} o superior`;
  if (capability.protocol === 'v1') return 'Sin modelo de visión local compatible';
  return 'Sin comprobar';
};

export const providerSelectionLabel = (
  id: AnalysisProviderId,
  label: string,
  capability: VisualProviderCapability | undefined,
): string => {
  if (!capability) return `${label} · sin comprobar`;
  if (id === 'ollama') return `${label} · ${ollamaStatusLabel(capability)}`;
  const version = capability.version ? ` · ${capability.version}` : '';
  if (id === 'claude-code' && capability.automaticAnalysis)
    return `${label}${version} · ${authLabel(capability.authentication)}`;
  if (providerReadyForAnalysis(id, [capability]))
    return `${label} · automático${version} · ${authLabel(capability.authentication)}`;
  if (capability.availability === 'not-detected') return `${label} · no detectado`;
  if (capability.transport === 'acp' && capability.protocol === 'error')
    return `${label} · ACP sin respuesta válida`;
  if (capability.availability === 'unsupported-client') return `${label} · ejecutable no admitido`;
  if (capability.transport === 'acp' && capability.image === 'unsupported')
    return `${label} · ACP sin imagen${version}`;
  if (capability.availability === 'detected') return `${label} · intercambio manual${version}`;
  return `${label} · sin comprobar`;
};

export const providerStatusLabel = (capability: VisualProviderCapability): string => {
  if (capability.id === 'ollama') return ollamaStatusLabel(capability);
  const version = capability.version ? ` · ${capability.version}` : '';
  if (capability.id === 'claude-code' && capability.automaticAnalysis)
    return `Detectado${version} · ${authLabel(capability.authentication)}`;
  if (providerReadyForAnalysis(capability.id, [capability])) {
    return `Detectado${version} · automático · ${authLabel(capability.authentication)}`;
  }
  if (capability.availability === 'detected' && capability.image === 'unsupported')
    return `Detectado${version} · sin imagen`;
  if (capability.availability === 'detected') return `Detectado${version} · intercambio manual`;
  if (capability.availability === 'not-detected') return 'No detectado';
  if (capability.transport === 'acp' && capability.protocol === 'error')
    return 'ACP sin respuesta válida';
  if (capability.availability === 'unsupported-client') return 'Ejecutable no admitido';
  return 'Sin comprobar';
};

export interface AnalysisClientChoice {
  id: AnalysisProviderId;
  label: string;
}

export const analysisClientChoices = (
  current: unknown,
  items: readonly VisualProviderCapability[] = capabilities,
): AnalysisClientChoice[] => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const choices: AnalysisClientChoice[] = ANALYSIS_PROVIDER_REGISTRY.map((definition) => ({
    id: definition.id,
    label: providerSelectionLabel(definition.id, definition.label, byId.get(definition.id)),
  }));
  for (const capability of items) {
    if (!isCustomAcpId(capability.id) || choices.some((choice) => choice.id === capability.id))
      continue;
    choices.push({
      id: capability.id,
      label: providerSelectionLabel(capability.id, capability.label, capability),
    });
  }
  const parsed = parseAnalysisProviderId(current);
  if (parsed && !choices.some((choice) => choice.id === parsed)) {
    choices.push({ id: parsed, label: providerSelectionLabel(parsed, parsed, byId.get(parsed)) });
  }
  return choices;
};
