import type { JobExecutionOptions } from '../../../../packages/shared/src';
import type { ProviderManifest } from '../../../../packages/shared/src/providers/manifest';
import type { AntigravityRuntimeDoctorReport } from './antigravity/antigravityRuntimeDoctor';
import type { GrokRuntimeDoctorReport } from './grok/grokRuntimeDoctor';
import type { ExternalProviderExecutor } from './externalProvider';
import type { ProviderInputCompiler } from './providerInputCompiler';

/** Worker runtime that runs a provider's jobs. Only Codex keeps its own runtime. */
export type ProviderWorkerTarget = 'codex' | 'external' | 'dry_run';

export interface ProviderBootstrapContext {
  env: Record<string, string | undefined>;
  grokRuntime?: Pick<GrokRuntimeDoctorReport, 'defaultModel'>;
  antigravityRuntime?: Pick<AntigravityRuntimeDoctorReport, 'defaultModel'>;
}

/** Readiness that comes only from backend environment variables (Bootstrap Configuration). */
export interface ProviderEnvRuntime {
  /** Provider Secret sources, in priority order. */
  secretEnvNames: readonly string[];
  localRuntimeEnvNames: readonly string[];
  requiredConfigEnvNames?: readonly string[];
  /** Model the preflight reports as the default. */
  defaultModel?: (env: Record<string, string | undefined>) => string;
}

/** One built-in Generation Provider behind the Provider Boundary (ADR 0017). */
export interface ProviderAdapter {
  manifest: ProviderManifest;
  workerTarget: ProviderWorkerTarget;
  /** Compiles a Generation Task Spec into this provider's Compiled Provider Input. */
  compile: ProviderInputCompiler;
  /** Execution defaults when neither the request nor Studio Settings choose one. */
  defaults(context: ProviderBootstrapContext): JobExecutionOptions;
  /** Executor for the external worker runtime. */
  createExecutor?: () => ExternalProviderExecutor;
  /** Env-only readiness; providers with a sign-in or a CLI keep their own preflight. */
  envRuntime?: ProviderEnvRuntime;
}
