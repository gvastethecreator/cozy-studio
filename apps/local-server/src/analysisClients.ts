import { neonAnalysisClient, executeNeonAnalysis } from './providers/neon/analysis';
import { readAcpAgents } from '../../../packages/analysis/acpConfig';
import { isCustomAcpId } from '../../../packages/analysis/clients';
import type { ChatgptChatAccess } from '../../../packages/analysis/chatgptVisual';
import {
  checkCodexExec,
  executeVisualAnalysis,
  inspectVisualProviders,
} from '../../../packages/analysis/providers';
import { resolveAnalysisCodexExecutable } from './providers/codex/codexRuntimeDoctor';
import type { AnalysisClients } from './analysisJobIntake';

/** Keep paths, command lines, credentials and raw probe output on the host. */
export function createAnalysisClients(
  agentsFile: string,
  chatgpt: ChatgptChatAccess,
): AnalysisClients {
  return {
    async list(signal) {
      const clients = await inspectVisualProviders({
        signal,
        agents: await readAcpAgents(agentsFile),
        chatgpt,
        codexExecutable: resolveAnalysisCodexExecutable(),
      });
      return [...clients, await neonAnalysisClient()].map(
        ({
          id,
          label,
          availability,
          authentication,
          image,
          text,
          protocol,
          models,
          automaticAnalysis,
        }) => ({
          id,
          label,
          availability,
          authentication,
          image,
          text,
          protocol,
          models,
          automaticAnalysis,
        }),
      );
    },
    async execute(request, signal, onPhase) {
      const agents = isCustomAcpId(request.providerId)
        ? await readAcpAgents(agentsFile)
        : undefined;
      const codexExecutable =
        request.providerId === 'codex' ? resolveAnalysisCodexExecutable() : undefined;
      if (codexExecutable) await checkCodexExec(codexExecutable, signal);
      signal.throwIfAborted();
      if (request.providerId === 'neon') return executeNeonAnalysis(request, signal);
      return executeVisualAnalysis(request, {
        signal,
        onPhase,
        agents,
        chatgpt,
        codexExecutable,
      });
    },
  };
}
