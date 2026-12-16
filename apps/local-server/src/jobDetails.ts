import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import type {
  Job,
  JobDetailResponse,
  JobEventRecord,
  JobMetricSummary,
  JobTraceSummary,
  JobTokenUsageSummary,
  JobTranscriptEntry,
  CatalogImage,
  CodexTurnRecord,
} from '../../../packages/shared/src';
import { isRecord } from '../../../packages/shared/src/types';

type RecordLike = Record<string, unknown>;

function safeStringify(value: unknown) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function coercePositiveNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

function findNumberByKeys(record: RecordLike, keys: string[]) {
  for (const key of keys) {
    if (key in record) {
      const value = coercePositiveNumber(record[key]);
      if (value !== null) return value;
    }
  }
  return null;
}

function extractTokenUsage(value: unknown, source: string): JobTokenUsageSummary | null {
  if (!isRecord(value)) return null;

  const directInput = findNumberByKeys(value, [
    'inputTokens',
    'input_tokens',
    'promptTokens',
    'prompt_tokens',
  ]);
  const directOutput = findNumberByKeys(value, [
    'outputTokens',
    'output_tokens',
    'completionTokens',
    'completion_tokens',
  ]);
  const directTotal = findNumberByKeys(value, ['totalTokens', 'total_tokens', 'tokens']);

  if (directInput !== null || directOutput !== null || directTotal !== null) {
    return {
      inputTokens: directInput,
      outputTokens: directOutput,
      totalTokens: directTotal ?? (directInput ?? 0) + (directOutput ?? 0),
      source,
    };
  }

  for (const [key, child] of Object.entries(value)) {
    if (/usage|token/i.test(key)) {
      const nested = extractTokenUsage(child, `${source}.${key}`);
      if (nested) return nested;
    }
  }

  for (const [key, child] of Object.entries(value)) {
    if (isRecord(child)) {
      const nested = extractTokenUsage(child, `${source}.${key}`);
      if (nested) return nested;
    }
    if (Array.isArray(child)) {
      for (let index = 0; index < child.length; index += 1) {
        const nested = extractTokenUsage(child[index], `${source}.${key}[${index}]`);
        if (nested) return nested;
      }
    }
  }

  return null;
}

function parseDateMs(value: string | null | undefined) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function durationBetween(start: string | null | undefined, end: string | null | undefined) {
  const startMs = parseDateMs(start);
  const endMs = parseDateMs(end);
  if (startMs === null || endMs === null || endMs < startMs) return null;
  return endMs - startMs;
}

function getEvent(events: JobEventRecord[], type: string) {
  return events.find((event) => event.type === type) ?? null;
}

export function buildJobMetrics(
  job: Job,
  events: JobEventRecord[],
  transcriptEntries: JobTranscriptEntry[],
  context: { afterEventId?: number; transcriptExecutionId?: string; now?: string } = {},
): JobMetricSummary {
  const attemptEvents = events.filter((event) => event.id > (context.afterEventId ?? 0));
  const starts = attemptEvents.filter((event) => event.type === 'job.started');
  const latestStart = starts.at(-1);
  const executionId =
    typeof latestStart?.metadata?.executionId === 'string'
      ? latestStart.metadata.executionId
      : null;
  const spanEvents = executionId
    ? attemptEvents.filter((event) => event.metadata?.executionId === executionId)
    : [];
  const providerStarted =
    getEvent(spanEvents, 'codex.started') ??
    getEvent(spanEvents, 'external.started') ??
    getEvent(spanEvents, 'dry_run.started');
  const providerCompleted =
    getEvent(spanEvents, 'codex.completed') ??
    getEvent(spanEvents, 'external.completed') ??
    getEvent(spanEvents, 'dry_run.completed');
  const importStarted = getEvent(spanEvents, 'asset.import.started');
  const importCompleted = getEvent(spanEvents, 'asset.import.completed');
  const terminalAt =
    job.completedAt ??
    (job.status === 'queued' || job.status === 'running'
      ? (context.now ?? new Date().toISOString())
      : null);
  const firstStart = starts[0];
  const queuedDurationMs = durationBetween(
    job.attemptQueuedAt,
    firstStart?.createdAt ??
      (job.status === 'queued' || job.status === 'cancelled' ? terminalAt : null),
  );
  const tokenUsage =
    spanEvents
      .map((event) => extractTokenUsage(event.metadata, `event.${event.type}`))
      .find(Boolean) ??
    (executionId && context.transcriptExecutionId === executionId
      ? transcriptEntries
          .map((entry) => extractTokenUsage(entry.raw, `transcript.${entry.source}`))
          .find(Boolean)
      : null) ??
    null;
  return {
    attempt: job.attempt,
    executionId,
    transport:
      typeof latestStart?.metadata?.transport === 'string' ? latestStart.metadata.transport : null,
    timings: [
      {
        id: 'total',
        label: 'Attempt elapsed',
        durationMs: durationBetween(job.attemptQueuedAt, terminalAt),
      },
      { id: 'queued', label: 'Initial queue wait', durationMs: queuedDurationMs },
      {
        id: 'provider',
        label: 'Latest provider execution',
        durationMs: durationBetween(providerStarted?.createdAt, providerCompleted?.createdAt),
      },
      {
        id: 'asset_import',
        label: 'Latest asset import',
        durationMs: durationBetween(importStarted?.createdAt, importCompleted?.createdAt),
      },
    ],
    tokenUsage,
    estimatedPromptTokens: Math.ceil((job.finalPromptUsed || job.originalPrompt).length / 4),
  };
}

export function buildJobTraceSummary(
  job: Job,
  turn: CodexTurnRecord | null,
  catalogImages: CatalogImage[],
  metrics: JobMetricSummary,
): JobTraceSummary {
  return {
    providerId: job.providerId,
    model: job.execution?.model ?? null,
    task: job.sourceSpec?.task ?? job.kind,
    status: job.status,
    durationMs: metrics.timings.find((segment) => segment.id === 'total')?.durationMs ?? null,
    assetCount: catalogImages.length,
    tokenUsage: metrics.tokenUsage,
    transcriptPath: turn?.transcriptPath ?? null,
    completedAt: job.completedAt,
  };
}

function coerceText(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (Array.isArray(value)) {
    return value
      .flatMap((entry) => {
        const text = coerceText(entry);
        return text ? [text] : [];
      })
      .join('\n')
      .trim();
  }

  if (isRecord(value)) {
    const candidates = [
      value.text,
      value.message,
      value.summary,
      value.content,
      value.reasoning,
      value.output,
      value.result,
      value.arguments,
      value.payload,
    ];

    const combined = candidates
      .flatMap((candidate) => {
        const text = coerceText(candidate);
        return text ? [text] : [];
      })
      .join('\n')
      .trim();

    if (combined) return combined;
  }

  return '';
}

function inferTranscriptKind(source: string, itemType: string | null) {
  const normalized = `${source} ${itemType ?? ''}`.toLowerCase();

  if (normalized.includes('reason')) {
    return {
      kind: 'reasoning' as const,
      label: 'Thinking',
    };
  }

  if (normalized.includes('tool')) {
    return {
      kind: 'tool' as const,
      label: 'Tool',
    };
  }

  if (itemType === 'agentMessage') {
    return {
      kind: 'message' as const,
      label: 'Assistant',
    };
  }

  if (source.startsWith('turn/')) {
    return {
      kind: 'event' as const,
      label: source.replace('turn/', 'Turn '),
    };
  }

  return {
    kind: 'event' as const,
    label: itemType || source || 'Event',
  };
}

function parseTranscriptLine(rawLine: string, index: number): JobTranscriptEntry | null {
  const trimmedLine = rawLine.trim();
  if (!trimmedLine) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmedLine);
  } catch {
    return {
      id: `line-${index}`,
      kind: 'event',
      label: 'Transcript',
      text: trimmedLine,
      source: 'raw',
      timestamp: null,
      raw: null,
    };
  }

  const message = isRecord(parsed) ? parsed : null;
  const params = isRecord(message?.params) ? message.params : null;
  const item = isRecord(params?.item) ? params.item : null;
  const source = typeof message?.method === 'string' ? message.method : 'notification';
  const itemType = typeof item?.type === 'string' ? item.type : null;
  const meta = inferTranscriptKind(source, itemType);
  const timestamp =
    typeof params?.timestamp === 'string'
      ? params.timestamp
      : typeof item?.createdAt === 'string'
        ? item.createdAt
        : null;

  let text = coerceText(item) || coerceText(params);
  if (!text && source === 'turn/completed') {
    const turn = isRecord(params?.turn) ? params.turn : null;
    text = typeof turn?.status === 'string' ? `Turn ${turn.status}` : 'Turn completed';
  }

  if (!text) {
    text = safeStringify(parsed);
  }

  return {
    id: `line-${index}`,
    kind: meta.kind,
    label: meta.label,
    text,
    source,
    timestamp,
    raw: message,
  };
}

export function parseJobTranscript(transcriptText: string) {
  return transcriptText
    .split(/\r?\n/)
    .map((line, index) => parseTranscriptLine(line, index))
    .filter((entry): entry is JobTranscriptEntry => Boolean(entry));
}

function readLastTranscriptLines(
  transcriptPath: string,
  lineLimit: number,
  options: { chunkSize?: number; maxBytes?: number } = {},
) {
  const chunkSize = options.chunkSize ?? 64 * 1024;
  const maxBytes = options.maxBytes ?? 512 * 1024;
  const handle = openSync(transcriptPath, 'r');

  try {
    const fileSize = fstatSync(handle).size;
    if (fileSize <= 0) return '';

    const chunks: string[] = [];
    let cursor = fileSize;
    let bytesReadTotal = 0;
    let newlineCount = 0;

    while (cursor > 0 && newlineCount <= lineLimit && bytesReadTotal < maxBytes) {
      const bytesToRead = Math.min(chunkSize, cursor);
      cursor -= bytesToRead;

      const buffer = Buffer.allocUnsafe(bytesToRead);
      const readCount = readSync(handle, buffer, 0, bytesToRead, cursor);
      if (readCount <= 0) break;

      const textChunk = buffer.toString('utf8', 0, readCount);
      chunks.unshift(textChunk);
      bytesReadTotal += readCount;
      newlineCount += textChunk.match(/\n/g)?.length ?? 0;
    }

    return chunks.join('').split(/\r?\n/).slice(-lineLimit).join('\n');
  } finally {
    closeSync(handle);
  }
}

export async function getJobDetail(jobId: string): Promise<JobDetailResponse | null> {
  const [
    { queryCatalogDetails },
    { getCodexTurnByJobId },
    { getJob, listJobAttempts },
    { listJobEvents },
    { getLibraryForFilePath },
    { toPublicAssetUrl },
  ] = await Promise.all([
    import('./catalog'),
    import('./db/codexTurns'),
    import('./db/jobs'),
    import('./db/events'),
    import('./libraries'),
    import('./library'),
  ]);
  const job = getJob(jobId);
  if (!job) return null;
  const detailJob = job.sourceSpec
    ? {
        ...job,
        sourceSpec: {
          ...job.sourceSpec,
          assets: job.sourceSpec.assets.map((asset) => {
            if (!asset.localPath) return asset;
            const library = getLibraryForFilePath(asset.localPath);
            return library
              ? {
                  ...asset,
                  sourceUrl: toPublicAssetUrl(asset.localPath, {
                    libraryId: library.id,
                    rootPath: library.path,
                  }),
                }
              : asset;
          }),
        },
      }
    : job;

  const turn = getCodexTurnByJobId(jobId);
  const events = listJobEvents(jobId);
  const catalogImages = queryCatalogDetails({
    jobId,
    isDeleted: false,
    limit: 24,
  }).images;
  const transcriptEntries =
    turn?.transcriptPath && existsSync(turn.transcriptPath)
      ? parseJobTranscript(readLastTranscriptLines(turn.transcriptPath, 180)).slice(-120)
      : [];
  const attempts = listJobAttempts(job.id);
  const afterEventId = attempts.at(-1)?.eventEndId ?? 0;
  const currentStart = events.findLast(
    (event) => event.id > afterEventId && event.type === 'codex.started',
  );
  const transcriptExecutionId =
    currentStart?.metadata?.turnRecordId === turn?.id &&
    typeof currentStart?.metadata?.executionId === 'string'
      ? currentStart.metadata.executionId
      : undefined;
  const metrics = buildJobMetrics(job, events, transcriptEntries, {
    afterEventId,
    transcriptExecutionId,
  });

  return {
    job: detailJob,
    attempts: attempts.map((attempt, index) => ({
      ...attempt,
      metrics: buildJobMetrics(
        attempt.job,
        events.filter((event) => event.id <= attempt.eventEndId),
        [],
        { afterEventId: attempts[index - 1]?.eventEndId ?? 0 },
      ),
    })),
    events,
    turn,
    transcriptEntries,
    catalogImages,
    // "No image" would be false for a job whose images are all in Trash.
    ...(catalogImages.length === 0 && {
      trashedImageCount: queryCatalogDetails({ jobId, isDeleted: true, limit: 1 }).total,
    }),
    metrics,
    traceSummary: buildJobTraceSummary(job, turn, catalogImages, metrics),
  };
}
