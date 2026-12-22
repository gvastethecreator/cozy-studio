import { createHash } from 'node:crypto';
import {
  neonModels,
  neonImageFacts,
  type NeonAccess,
  type NeonModel,
  type NeonCatalog,
} from '../../../../../packages/shared/src/providers/neon';
import { serverText, type ServerText } from '../../../../../packages/shared/src/serverMessages';
import type { ProviderSecretStore } from '../secretStore';
import { neonConnection, NeonConnectionError, neonIssue } from './connection';

// Released models with image input, text output and structured_output in neon.com/models.json.
// USD for equal input and output token counts (one million each), used only to rank choices
// when /v1/models omits pricing. Branch permissions and explicit feature flags take priority.
const structuredVision = new Map(
  Object.entries({
    'deepseek-v4-1-flash-1017': 0,
    'deepseek-v4-1-flash-1017-fast': 0,
    'deepseek-v4-1-flash-1214-fast': 0,
    'gemini-helium': 0,
    'glm-5-4': 0,
    'kimi-k3-1-pro-fast': 0,
    'gpt-6-luna': 0.6,
    'gemma-3-12b': 0.65,
    'glm-5-3-flash': 0.65,
    'gpt-5-6-luna': 1.4,
    'gpt-5-4-nano': 1.45,
    'gemini-3-1-flash-lite': 1.75,
    'llama-4-maverick': 2.0,
    'gemini-3-5-flash-lite': 2.8,
    'gemini-3-1-flash-image': 3.5,
    'gemini-3-flash': 3.5,
    'gpt-5-4-mini': 5.25,
    'claude-haiku-4-5': 6,
    'gpt-6-1-terra': 6,
    'grok-4-6': 8,
    'gemini-3-6-flash': 9.0,
    'gemini-3-7-flash': 9.0,
    'gemini-3-8-flash': 9.0,
    'gemini-nano-banana-2-1': 9.0,
    'gemini-3-5-flash': 10.5,
    'gpt-5-1': 11.25,
    'claude-sonnet-5': 12,
    'gpt-6-1-sol': 12,
    'gpt-6-2-sol': 12,
    'gpt-6-sol': 12,
    'kimi-k3-1-pro': 12,
    'gemini-3-1-pro': 14,
    'gemini-3-pro-image': 14,
    'gpt-5-6-terra': 14,
    'gpt-5-2': 15.75,
    'gpt-5-3-codex': 15.75,
    'gpt-5-4': 17.5,
    'claude-sonnet-4-5': 18,
    'claude-sonnet-4-6': 18,
    'gemini-4-neon': 18,
    'kimi-k3': 18,
    'gemini-4-argon': 24,
    'gemini-4-carbon': 24,
    'claude-opus-4-5': 30,
    'claude-opus-4-6': 30,
    'claude-opus-4-7': 30,
    'claude-opus-4-8': 30,
    'claude-opus-5': 30,
    'gpt-5-5': 35,
    'gpt-5-6-sol': 35,
    'gpt-6-2-astra': 48,
    'gpt-6-3-astra': 48,
    'claude-fable-5': 60,
    'gpt-6-astra': 60,
    'claude-opus-4-1': 90,
    'gpt-5-5-pro': 210,
  }),
);
const builtin: NeonCatalog = {
  source: 'built-in',
  images: neonModels,
  vision: Array.from(structuredVision.keys())
    .slice(0, 10)
    .map((id) => ({ id })),
};
const knownHosts = new Set([
  'gpt-6-luna',
  'gpt-6-sol',
  'gpt-6-1-terra',
  'gpt-6-2-sol',
  'gpt-6-3-astra',
]);
const reasons: Record<string, ServerText> = {
  billing_country_required: serverText('neon.country'),
  account_verification_pending: serverText('neon.verify'),
  verification_pending: serverText('neon.verify'),
  daily_spend_limit: serverText('neon.daily'),
  daily_limit: serverText('neon.daily'),
  model_not_available_to_account: serverText('neon.unavailable'),
  not_available_to_account: serverText('neon.unavailable'),
  credits_required: serverText('neon.credits'),
  paid_plan_required: serverText('neon.plan'),
  account_verification_required: serverText('neon.verify'),
  verification_required: serverText('neon.verify'),
  daily_limit_exceeded: serverText('neon.daily'),
  daily_spend_limit_exceeded: serverText('neon.daily'),
  daily_spend_limit_reached: serverText('neon.daily'),
  daily_limit_reached: serverText('neon.daily'),
  restricted: serverText('neon.restricted'),
  account_restricted: serverText('neon.restricted'),
  model_restricted: serverText('neon.restricted'),
  not_available: serverText('neon.unavailable'),
  model_not_available: serverText('neon.unavailable'),
  unavailable: serverText('neon.unavailable'),
};
function lock(reason: unknown, echoes: (text: string) => boolean) {
  if (typeof reason !== 'string' || !reason || echoes(reason))
    return serverText('neon.unavailable');
  const code = reason.toLowerCase();
  if (Object.hasOwn(reasons, code)) return reasons[code];
  return serverText('neon.unknown', {
    reason:
      /^[A-Za-z0-9_]{1,32}$/.test(reason) && !code.includes('nt_live_') && !code.startsWith('nt_')
        ? reason
        : 'unknown',
  });
}
type Row = {
  id: string;
  enabled?: boolean;
  released?: boolean;
  owned_by?: string;
  unavailable_reason?: unknown;
  architecture?: { input_modalities?: unknown; output_modalities?: unknown };
  pricing?: { prompt?: string; completion?: string; image_output?: string | number };
  structured_output?: boolean;
  image_generation?: boolean;
  supported_parameters?: string[];
  capabilities?: { image_generation?: boolean; structured_output?: boolean };
};
const has = (list: unknown, feature: string) => Array.isArray(list) && list.includes(feature);
function price(m: Row) {
  const cost = Number(m.pricing?.prompt) + Number(m.pricing?.completion);
  return Number.isFinite(cost) && cost >= 0
    ? cost * 1e6
    : (structuredVision.get(m.id.replace(/^databricks-/, '')) ?? Infinity);
}
function pricedModel(id: string, rate?: string | number): NeonModel {
  const model = neonImageFacts(id);
  if (typeof rate !== 'number' && (typeof rate !== 'string' || !rate.trim())) return model;
  const usdPerToken = Number(rate);
  if (!Number.isFinite(usdPerToken) || usdPerToken < 0 || usdPerToken === model.usdPerToken)
    return model;
  // The branch can start charging a previously free model.
  const usd = Object.fromEntries(
    Object.entries(model.outputTokens ?? {}).map(([size, count]) => [
      size,
      Number((count * usdPerToken).toPrecision(8)),
    ]),
  );
  return { ...model, usdPerToken, usd };
}
function parse(rows: Row[], echoes: (text: string) => boolean): NeonCatalog {
  const images: NeonModel[] = [],
    vision: NeonAccess[] = [],
    hosts: NeonAccess[] = [];
  const seen = new Set<string>();
  let tool: NeonModel | undefined;
  for (const row of rows
    .filter(
      (m) =>
        typeof m?.id === 'string' &&
        /^[a-z0-9][a-z0-9._-]{0,99}$/.test(m.id) &&
        !echoes(m.id) &&
        !m.id.includes('nt_live_') &&
        !m.id.startsWith('nt_') &&
        m.released !== false,
    )
    .sort((a, b) => price(a) - price(b) || a.id.localeCompare(b.id))) {
    const id = row.id.replace(/^databricks-/, '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const access: NeonAccess =
      row.enabled === true ? { id } : { id, locked: lock(row.unavailable_reason, echoes) };
    if (id === 'gpt-image-2') {
      tool = { ...pricedModel(id, row.pricing?.image_output), ...access };
      continue;
    }
    const inputs = row.architecture?.input_modalities,
      outputs = row.architecture?.output_modalities;
    const image = has(outputs, 'image');
    const openai = row.owned_by === 'openai' || id.startsWith('gpt-');
    if (openai) {
      // A Responses host is not a standalone image model. A generic tool_call flag is insufficient.
      const capable =
        row.image_generation ?? row.capabilities?.image_generation ?? (image || knownHosts.has(id));
      if (capable && (!outputs || has(outputs, 'text'))) hosts.push(access);
    } else if (
      (image || (!outputs && neonModels.some((m) => m.id === id))) &&
      (!inputs || has(inputs, 'text'))
    ) {
      images.push({ ...pricedModel(id, row.pricing?.image_output), ...access });
    }
    const structured =
      row.structured_output ??
      row.capabilities?.structured_output ??
      (Array.isArray(row.supported_parameters)
        ? has(row.supported_parameters, 'structured_outputs') ||
          has(row.supported_parameters, 'json_schema')
        : structuredVision.has(id));
    if (structured && has(inputs, 'image') && has(outputs, 'text')) vision.push(access);
  }
  const host =
    hosts.find((h) => h.id === 'gpt-6-luna' && !h.locked) ??
    hosts.find((h) => !h.locked) ??
    hosts[0];
  if (host || tool)
    images.push({
      ...(tool ?? neonImageFacts('gpt-image-2')),
      host: host?.id,
      locked: tool?.locked ?? host?.locked ?? (!host ? serverText('neon.host') : undefined),
    });
  return { images, vision, source: 'branch' };
}
type Result = { catalog: NeonCatalog; message: ServerText; ok: boolean };
const fallback = (message: ServerText): Result => ({ catalog: builtin, message, ok: false });
let cache: { key: string; expires: number; result: Promise<Result> } | undefined;
async function read({
  origin,
  headers,
  echoesToken,
}: ReturnType<typeof neonConnection>): Promise<Result> {
  try {
    const response = await fetch(origin + '/v1/models', {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      const body = await response.text();
      if (response.status === 403) {
        let reason: unknown;
        try {
          const detail = JSON.parse(body);
          reason = detail?.unavailable_reason ?? detail?.error?.unavailable_reason;
        } catch {
          /* Non-JSON errors use the status mapping. */
        }
        if (reason) return fallback(lock(reason, echoesToken));
      }
      return fallback(serverText(`neon.${neonIssue(response.status, body)}`));
    }
    const { data } = (await response.json()) as { data: Row[] };
    if (!Array.isArray(data)) return fallback(serverText('neon.failed'));
    const catalog = parse(data, echoesToken);
    const ok = catalog.images.some((m) => !m.locked);
    return {
      ok,
      catalog,
      message: ok
        ? serverText('neon.ok', { count: catalog.images.filter((m) => !m.locked).length })
        : (catalog.images[0]?.locked ?? serverText('neon.absent')),
    };
  } catch {
    return fallback(serverText('neon.failed'));
  }
}
export async function readNeonCatalog(
  env: Record<string, string | undefined> = process.env,
  store?: ProviderSecretStore,
  force = false,
): Promise<Result> {
  try {
    const connection = neonConnection(env, store);
    const key = createHash('sha256')
      .update(connection.origin)
      .update(connection.headers.Authorization)
      .digest('hex');
    if (!force && cache?.key === key && cache.expires > Date.now()) return cache.result;
    const result = read(connection);
    cache = { key, expires: Date.now() + 60000, result };
    return result;
  } catch (e) {
    cache = undefined;
    return fallback(
      serverText(e instanceof NeonConnectionError ? `neon.${e.issue}` : 'neon.failed'),
    );
  }
}
