import { readNeonCatalog } from './catalog';
import type { VisualAnalysisRequest } from '../../../../../packages/analysis/clients';
import {
  assertLocalImageRequest,
  visualPromptText,
} from '../../../../../packages/analysis/localImage';
import { VisualProviderError } from '../../../../../packages/analysis/claudeCode';
import { parseReportText } from '../../../../../packages/analysis/ollamaVisual';
import type { AnalysisClient } from '../../../../../packages/shared/src/extensionApi/analysis';
import { neonConnection, neonIssue, type NeonIssue } from './connection';

export class NeonAnalysisError extends Error {
  constructor(readonly issue: NeonIssue) {
    super('Neon analysis failed.');
  }
}

export async function neonAnalysisClient(): Promise<AnalysisClient> {
  const { catalog } = await readNeonCatalog();
  const models = catalog.vision.filter((m) => !m.locked).map((m) => m.id);
  let ready = false;
  try {
    neonConnection(process.env);
    ready = true;
  } catch {
    /* Settings needs a token and a valid branch. */
  }
  return {
    id: 'neon',
    label: 'Neon AI Gateway',
    availability: 'detected',
    authentication: ready ? 'succeeded' : 'required',
    image: 'supported',
    text: 'supported',
    protocol: 'v1',
    models,
    automaticAnalysis: models.length > 0,
  };
}

export async function executeNeonAnalysis(request: VisualAnalysisRequest, signal: AbortSignal) {
  assertLocalImageRequest(request, 'neon');
  const { catalog } = await readNeonCatalog();
  if (!catalog.vision.some((m) => m.id === request.model && !m.locked))
    throw new NeonAnalysisError('model');
  const { origin, headers, echoesToken } = neonConnection(process.env);
  const content = [
    { type: 'text', text: visualPromptText(request.systemInstruction, !!request.image) },
    ...[request.image, request.referenceImage].flatMap((image) =>
      image
        ? [
            {
              type: 'image_url',
              image_url: { url: `data:${image.mimeType};base64,${image.base64}` },
            },
          ]
        : [],
    ),
  ];
  const response = await fetch(origin + '/v1/chat/completions', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    signal,
    redirect: 'error',
    body: JSON.stringify({
      model: request.model,
      messages: [{ role: 'user', content }],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'visual_report', schema: request.outputSchema },
      },
    }),
  });
  if (!response.ok) throw new NeonAnalysisError(neonIssue(response.status, await response.text()));
  const data = (await response.json()) as {
    choices?: { message?: { content?: string | { type: string; text?: string }[] } }[];
  };
  const reply = data.choices?.[0]?.message?.content;
  const text = Array.isArray(reply)
    ? reply
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('')
    : reply;
  if (!text || echoesToken(text)) throw new VisualProviderError('CLIENT_REPORT_MISSING');
  return parseReportText(text);
}
