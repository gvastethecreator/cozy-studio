import type {
  ChatgptUsageStatus,
  CodexExecutionTransport,
  CreateJobRequest,
  EditableStudioSettings,
  GenerationTaskSpec,
  Job,
  JobExecutionOptions,
} from '../../../../packages/shared/src';
import type { ServerText } from '../../../../packages/shared/src/serverMessages';
import type { ProviderSecretStore } from './secretStore';
import type { ProviderManifest } from '../../../../packages/shared/src/providers/manifest';
import type { AntigravityRuntimeDoctorReport } from './antigravity/antigravityRuntimeDoctor';
import type { GrokRuntimeDoctorReport } from './grok/grokRuntimeDoctor';
import type { ExternalProviderExecutor } from './externalProvider';
import type { ProviderInputCompiler } from './providerInputCompiler';
import type { TurnResult } from '../codex/turn';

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
  /** The endpoint saved in Studio Settings, used when no `localRuntimeEnvNames` is set. */
  savedLocalRuntimeUrl?: () => string | null;
  configurationIssue?: (
    env: ProviderBootstrapContext['env'],
  ) => { message: string; text: ServerText } | null;
  requiredConfigEnvNames?: readonly string[];
  /** Model the preflight reports as the default. */
  defaultModel?: (env: Record<string, string | undefined>) => string;
  /** Needs a saved key even without `secretEnvNames`, as custom providers with auth do. */
  secretRequired?: boolean;
  /** Extension keys must all be bound to this approval, with no environment fallback. */
  approvedKeysReady?: () => boolean;
  /** Models the preflight lists, for a provider whose models are declared, not discovered. */
  availableModels?: readonly string[];
}

/** A job intake rejection: the HTTP status and the JSON body. */
export interface ProviderIntakeError {
  status: 400 | 409;
  body: Record<string, unknown>;
}

/** Readers that job intake passes to the provider hooks; tests replace them. */
export interface ProviderIntakeServices {
  readEditableSettings: () => EditableStudioSettings;
  readCodexTransportAvailability?: () => Partial<Record<CodexExecutionTransport, boolean>>;
  readChatgptUsageStatus?: () => Promise<ChatgptUsageStatus>;
  /** Models a provider's runtime reports, when the caller injects a reader. */
  readLiveModels?: (providerId: string) => string[] | undefined;
}

export interface ProviderIntakeInput {
  workspaceId?: string;
  /** Digests of the uploads actually persisted by this intake, never read from the request. */
  preparedInputHashes?: ReadonlyMap<string, string>;
  request: CreateJobRequest;
  execution: JobExecutionOptions;
  sourceSpec: GenerationTaskSpec | null;
  services: ProviderIntakeServices;
}

/**
 * Provider checks during job intake, in the order intake runs them. Each hook sees only jobs for
 * its own provider; generic fact checks stay in `persistentJobIntake.ts`.
 */
export interface ProviderIntakeHooks {
  /** Rejection message when another provider's job carries this provider's options. */
  foreignOptionsIssue?: { error: string; code: string };
  /** First provider check, before the transparent output check. */
  checkExecution?(input: ProviderIntakeInput): ProviderIntakeError | null;
  /** Native transparent output for this execution. */
  supportsTransparentOutput?(execution: JobExecutionOptions): boolean;
  /**
   * Spend check before references are saved, so a stopped job leaves nothing behind. Retries and
   * batch retries run it too.
   */
  checkSpend?(input: {
    confirmed: boolean;
    services: ProviderIntakeServices;
  }): Promise<ProviderIntakeError | null>;
  /** Reference processing options, when the provider keeps original reference files. */
  referenceOptions?(
    execution: JobExecutionOptions,
  ): { preserveOriginals: boolean; maxCount?: number } | undefined;
  /** Provider options to store on the job, after the task spec validates. */
  resolveProviderOptions?(
    input: ProviderIntakeInput,
  ):
    | { ok: true; providerOptions: JobExecutionOptions['providerOptions'] }
    | { ok: false; error: ProviderIntakeError }
    | null;
  /** Last provider check, after the generic GIF check. */
  checkPreparedExecution?(input: ProviderIntakeInput): ProviderIntakeError | null;
}

/** Provider checks when a stored job is retried. */
export interface ProviderRetryHooks {
  /** A retry needs the provider options that intake stored on the job. */
  requiresStoredProviderOptions?: boolean;
  /** The provider whose readiness and spend checks gate a retry of this job. */
  gateProviderId?(job: Job): string;
  /** Re-checks a job that has no saved output yet. */
  checkRetry?(input: {
    job: Job;
    readLiveModels: (providerId: string) => string[] | undefined;
  }): ProviderIntakeError | null;
}

/** One Generation Provider behind the Provider Boundary: a built-in or a custom one (ADR 0017). */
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
  /**
   * An API key the user can save in Settings (slot `api_key` of the Provider Secret store). The
   * listed environment variables win over the saved key.
   */
  apiKey?: {
    label: string;
    envNames: readonly string[];
    address?: { envNames: readonly string[]; normalize: (value: string) => string | null };
    test?: (
      env: ProviderBootstrapContext['env'],
      store: ProviderSecretStore,
    ) => Promise<{ ok: boolean; message: ServerText }>;
  };
  intake?: ProviderIntakeHooks;
  retry?: ProviderRetryHooks;
  /** Provider facts the Library keeps with the images of this provider's jobs. */
  catalogMetadata?(job: Job): Record<string, unknown>;
  /** Extra fields on the `external.completed` job event. */
  completedEventFields?(result: TurnResult): Record<string, unknown>;
  /**
   * A stopped job whose request was already sent has no remote job to cancel or read back, so
   * the worker closes the submission and cancels the job instead of asking for review.
   */
  stopClosesSubmission?: boolean;
  /** Jobs of this provider that may run at once when no worker limit names it. */
  maxConcurrentJobs?: number;
  /** Runs after a job of this provider saved its image. */
  onJobSucceeded?(job: Job): void;
}
