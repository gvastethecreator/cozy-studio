import type { WizardMessageKey as MessageKey } from '../i18n';
import { StudioApiError } from '../../../services/studio-api/http';
import { t } from '../../../lib/i18n';
import { AnalysisContractError, type AnalysisRouteErrorCode } from '../domain/analysis/contracts';
import { analysisContractErrorText } from '../i18n/labels';

type ErrorGroup =
  | 'timeout'
  | 'cancelled'
  | 'launch'
  | 'process'
  | 'signIn'
  | 'authUnverified'
  | 'rateLimited'
  | 'imageRejected'
  | 'imageTooLarge'
  | 'imageMissing'
  | 'toolActivity'
  | 'protocol'
  | 'acpImage'
  | 'noReport'
  | 'codex'
  | 'ollamaDown'
  | 'ollamaModel'
  | 'engineFailed'
  | 'engineNoMemory'
  | 'busy'
  | 'manual'
  | 'invalid'
  | 'shuttingDown';

/** Each route code reads as one cause and one thing to do. Unlisted codes read as generic. */
const GROUPS: Partial<Record<AnalysisRouteErrorCode, ErrorGroup>> = {
  analysis_timeout: 'timeout',
  analysis_cancelled: 'cancelled',
  executable_not_found: 'launch',
  executable_unsupported: 'launch',
  process_start_failed: 'launch',
  process_failed: 'process',
  process_termination_unconfirmed: 'process',
  client_analysis_failed: 'process',
  analysis_failed: 'process',
  client_auth_required: 'signIn',
  client_auth_unverified: 'authUnverified',
  client_rate_limited: 'rateLimited',
  client_image_rejected: 'imageRejected',
  image_too_large: 'imageTooLarge',
  image_missing: 'imageMissing',
  client_tool_activity: 'toolActivity',
  client_protocol_invalid: 'protocol',
  acp_protocol_unsupported: 'protocol',
  acp_image_unsupported: 'acpImage',
  client_report_missing: 'noReport',
  report_invalid: 'noReport',
  output_rejected: 'noReport',
  output_too_large: 'noReport',
  codex_not_provided: 'codex',
  local_service_unavailable: 'ollamaDown',
  local_model_missing: 'ollamaModel',
  local_engine_failed: 'engineFailed',
  local_engine_no_memory: 'engineNoMemory',
  analysis_busy: 'busy',
  manual_transport: 'manual',
  invalid_request: 'invalid',
  shutting_down: 'shuttingDown',
};

const KEYS: Record<ErrorGroup, MessageKey> = {
  timeout: 'promptWizard.flow.error.timeout',
  cancelled: 'promptWizard.flow.error.cancelled',
  launch: 'promptWizard.flow.error.launch',
  process: 'promptWizard.flow.error.process',
  signIn: 'promptWizard.flow.error.signIn',
  authUnverified: 'promptWizard.flow.error.authUnverified',
  rateLimited: 'promptWizard.flow.error.rateLimited',
  imageRejected: 'promptWizard.flow.error.imageRejected',
  imageTooLarge: 'promptWizard.flow.error.imageTooLarge',
  imageMissing: 'promptWizard.flow.error.imageMissing',
  toolActivity: 'promptWizard.flow.error.toolActivity',
  protocol: 'promptWizard.flow.error.protocol',
  acpImage: 'promptWizard.flow.error.acpImage',
  noReport: 'promptWizard.flow.error.noReport',
  codex: 'promptWizard.flow.error.codex',
  ollamaDown: 'promptWizard.flow.error.ollamaDown',
  ollamaModel: 'promptWizard.flow.error.ollamaModel',
  engineFailed: 'promptWizard.flow.error.engineFailed',
  engineNoMemory: 'promptWizard.flow.error.engineNoMemory',
  busy: 'promptWizard.flow.error.busy',
  manual: 'promptWizard.flow.error.manual',
  invalid: 'promptWizard.flow.error.invalid',
  shuttingDown: 'promptWizard.flow.error.shuttingDown',
};

export interface AnalysisErrorInfo {
  code?: string;
  message: string;
  /** The error's own text when it is not a route error: a failed check of the report, for one. */
  detail?: string;
  timedOut: boolean;
}

/** The code of a failed call, from the Studio API error or from the attempt's own deadline. */
export function analysisErrorCode(error: unknown): string | undefined {
  return error instanceof StudioApiError && error.code ? error.code : undefined;
}

/** The text of a route code stored without its error, such as a failed Organizer run's code. */
export function analysisCodeText(code: string, agent: string): string {
  const group = GROUPS[code as AnalysisRouteErrorCode];
  return group ? t(KEYS[group], { agent }) : t('promptWizard.analysis.error.generic');
}

/** The text a person reads for a failed analysis: the cause and what to do, in Cozy's language. */
export function describeAnalysisError(error: unknown, agent: string): AnalysisErrorInfo {
  const code = analysisErrorCode(error);
  const group = code ? GROUPS[code as AnalysisRouteErrorCode] : undefined;
  if (group) {
    return { code, message: t(KEYS[group], { agent }), timedOut: group === 'timeout' };
  }
  // No known code: a network failure reads as such. A route error's own text is an English
  // fallback and stays out of the screen; any other error keeps its text as the detail.
  if (error instanceof TypeError) {
    return { code, message: t('promptWizard.flow.error.network'), timedOut: false };
  }
  // A request that could not be built, or a report that failed its check, reads in Cozy's language.
  if (error instanceof AnalysisContractError) {
    return {
      code,
      message: t('promptWizard.analysis.error.generic'),
      detail: analysisContractErrorText(error, t),
      timedOut: false,
    };
  }
  const detail =
    !(error instanceof StudioApiError) && error instanceof Error && error.message
      ? error.message.slice(0, 300)
      : undefined;
  return {
    code,
    message: t('promptWizard.analysis.error.generic'),
    ...(detail ? { detail } : {}),
    timedOut: false,
  };
}

/** The attempt's own deadline passed before the route answered. */
export function timeoutErrorInfo(agent: string): AnalysisErrorInfo {
  return {
    code: 'analysis_timeout',
    message: t(KEYS.timeout, { agent }),
    timedOut: true,
  };
}
