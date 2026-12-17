import type {
  EditableStudioSettings,
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
  StudioRuntimeSnapshotResponse,
} from '../packages/shared/src';
import type { StudioMcpHealthStatus } from '../packages/shared/src/studioMcp';

let bootstrapSettings: EditableStudioSettings | null = null;
let bootstrapCapabilities: GenerationProviderCapabilitiesResponse | null = null;
let bootstrapRuntimePreflight: GenerationProviderRuntimePreflightResponse | null = null;
let bootstrapRuntimeSnapshot: StudioRuntimeSnapshotResponse | null = null;
let bootstrapMcpStatus: StudioMcpHealthStatus | null = null;

export function setBootstrapSettings(value: EditableStudioSettings) {
  bootstrapSettings = value;
}

export function getBootstrapSettings() {
  return bootstrapSettings;
}

export function setBootstrapCapabilities(value: GenerationProviderCapabilitiesResponse) {
  bootstrapCapabilities = value;
}

export function getBootstrapCapabilities() {
  return bootstrapCapabilities;
}

export function setBootstrapRuntimePreflight(value: GenerationProviderRuntimePreflightResponse) {
  bootstrapRuntimePreflight = value;
}

export function getBootstrapRuntimePreflight() {
  return bootstrapRuntimePreflight;
}

export function setBootstrapRuntimeSnapshot(value: StudioRuntimeSnapshotResponse) {
  bootstrapRuntimeSnapshot = value;
}

export function getBootstrapRuntimeSnapshot() {
  return bootstrapRuntimeSnapshot;
}

export function setBootstrapMcpStatus(value: StudioMcpHealthStatus) {
  bootstrapMcpStatus = value;
}

export function getBootstrapMcpStatus() {
  return bootstrapMcpStatus;
}
