import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  optionalMcpFeatures,
  studioMcpTools,
  catalogFileTools,
} from '../packages/shared/src/studioMcp';
import { advertisedMcpSchema } from '../packages/shared/src/mcpSchemaPatterns';
import { COMFY_START_TIMEOUT_SECONDS } from '../packages/shared/src/extensionApi/comfyLauncher';
import { resolveStudioDataRoot } from '../apps/local-server/src/config';
import { readStudioServerDiscovery } from '../apps/local-server/src/serverDiscovery';

const configured = process.env.COZY_STUDIO_API_URL
  ? new URL(process.env.COZY_STUDIO_API_URL)
  : null;
if (
  configured &&
  (configured.protocol !== 'http:' ||
    !['127.0.0.1', '[::1]', 'localhost'].includes(configured.hostname) ||
    configured.username ||
    configured.password ||
    configured.pathname !== '/' ||
    configured.search ||
    configured.hash)
) {
  throw new Error('COZY_STUDIO_API_URL must be a loopback HTTP origin.');
}
// Without COZY_STUDIO_API_URL, each call reads the port the running Studio wrote, so a Studio that
// restarted on another port is found without reloading the connection.
const studioBase = () => {
  if (configured) return Object.assign(configured, { source: 'COZY_STUDIO_API_URL' });
  const discovered = readStudioServerDiscovery(resolveStudioDataRoot());
  return Object.assign(new URL(`http://127.0.0.1:${discovered?.port ?? 17223}`), {
    source: discovered ? `server.json (pid ${discovered.pid})` : 'the default port 17223',
  });
};

// Pack downloads, git fetches, storage audits and duplicate hashing can outlast an ordinary call.
const slowTools = new Set([
  'studio_run',
  'studio_install_extension',
  'studio_updates',
  'studio_apply_update',
  'studio_library_health',
]);
const networkTools = new Set([
  'studio_run',
  'studio_generate',
  'studio_retry_batch',
  'studio_available_extensions',
  'studio_install_extension',
  'studio_updates',
  'studio_apply_update',
]);
const destructiveTools = new Set([
  'studio_cancel',
  'studio_remove_extension',
  'studio_apply_update',
]);
// These tools replay an accepted requestId, so a timed-out call is safe to repeat as is.
const requestIdTools = new Set([
  'studio_generate',
  'studio_import_reference',
  'studio_import_reference_file',
]);

// studio_guide is answered here, so it works while Studio is offline and when Agent access is Off.
const appRoot = fileURLToPath(new URL('..', import.meta.url));
const portable = existsSync(new URL('../portable.json', import.meta.url));
const guideRoot = new URL('../skills/cozy-studio-mcp/', import.meta.url);
const guideReferences = new URL('references/', guideRoot);
// Topics resolve at call time, so a reference added by an update works before a reconnect.
// A plain lowercase name keeps the read inside references/.
const guideFile = (topic: string) =>
  topic === 'overview'
    ? new URL('SKILL.md', guideRoot)
    : topic === 'contract'
      ? new URL('../docs/mcp/contract.md', import.meta.url)
      : /^[a-z-]+$/.test(topic)
        ? new URL(`${topic}.md`, guideReferences)
        : null;
const guideInput = z.strictObject({ topic: z.string().default('overview') });
const guideTopics = [
  'overview',
  'contract',
  ...(existsSync(guideReferences) ? readdirSync(guideReferences) : [])
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -3)),
];

// Tools of enabled code extensions (ADR 0016), from their manifests. None while Studio is offline.
interface ExtensionToolListing {
  name: string;
  comfyStart?: boolean;
  access: 'read' | 'organize' | 'write';
  description: string;
  inputSchema: { type: 'object' };
}
interface StudioListing {
  tools: ExtensionToolListing[];
  /** Optional parts of this Studio, such as the pack store. Without them nothing names one. */
  features: string[];
}
const readListing = async (): Promise<StudioListing> => {
  try {
    const response = await fetch(new URL('/api/mcp/extension-tools', studioBase()), {
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
    });
    const body = (await response.json()) as { tools?: unknown; features?: unknown };
    if (response.ok && Array.isArray(body.tools))
      return {
        tools: body.tools as ExtensionToolListing[],
        features: Array.isArray(body.features) ? (body.features as string[]) : [],
      };
  } catch {
    /* Offline or an older Studio: no extension tools. */
  }
  return { tools: [], features: [] };
};

const failure = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true });

const server = new Server(
  { name: 'cozy-studio-mcp', version: '1.0.0' },
  {
    capabilities: { tools: { listChanged: true } },
    instructions: [
      "Cozy Studio is the user's local image studio. Call studio_status first; its server.dataFolder names the Studio that answered. Before multi-step work, read studio_guide (topic overview, then the topic for the task). It works while Studio is offline. For advice on what to use, read topic recommend before suggesting a download.",
      'Organize while generating. Every studio_generate sets the workspace (workspaceId, or workspaceName to find or create one), tags and collection. Reuse the names from studio_workspaces with workspaceId. Send tags: [] or collection: null only when the user asks for that. Tell the user where the results are. Keeping each Library organized is a standing recommendation. When studio_status returns organizeNotice, offer once after the task to organize one workspace at a time from unorganized.workspaces.',
      'To organize existing images, read the whole workspace with studio_catalog and its workspace_id before the first write. Look at each thumbnailPath, or filePath when there is no thumbnail. Propose one scheme of tags and collections. Apply it with studio_organize_images only after the user confirms, at most 100 images per call; undo with studio_undo_organize using operationId. Never delete images or move them to the Trash. Move images to another existing workspace with studio_move_images only when the user asks for that move. Undo a requested move with studio_undo_move. Rename images (file name and title) only when the user asks: preview with studio_preview_rename, confirm, then studio_rename_images; undo with studio_undo_rename.',
      "studio_generate and studio_retry_batch use the user's provider account. A direct request for exactly these images or this retry is consent. Do not ask again. Preview and ask only for open choices or paid credits. Use studio_plan_generation for new work and studio_batch for retryable jobs. Paid credits always need separate approval. After a studio_generate timeout check what Studio accepted, then repeat with the same requestId and identical input if needed. After a retry timeout read studio_batch. Never retry a failed job automatically.",
      'The user sets Agent access in Studio Settings > Agents: Read only, Organize (adds studio_organize_images, studio_undo_organize, studio_save_smart_collection, studio_set_appearance, studio_create_workspace, studio_import_wildcards, studio_save_wildcards, studio_add_starter_wildcards, studio_save_prompt_template, studio_restore_images, studio_request_extension_runtime and studio_request_comfy_setup (only ask; the user confirms the download or removal in Settings), and, when the Organizer extension is enabled, the Organizer tools organizer_propose_plan, organizer_suggest_plan, organizer_apply_plan, organizer_undo_run and organizer_update_settings; organizer_get_plan and organizer_get_settings only read) or Full control (mcpAccess "write": generation, imports (also from External Output Sources such as ComfyUI), moves between workspaces, settings, packs, updates). A 403 names the level a tool needs: tell the user. Use these tools, not raw HTTP. Ask before studio_remove_extension and studio_apply_update. Provider sign-in, provider settings, secrets, Agent access, import folders, moving images to Trash, emptying the Trash and reset are for the user to do.',
    ].join('\n\n'),
  },
);
// Clients may list tools before Studio starts. Watch only while a client has a listing.
let listed: string | undefined;
let checking = false;
const refresh = setInterval(async () => {
  if (listed === undefined || checking) return;
  checking = true;
  const previous = listed;
  try {
    const current = JSON.stringify(await readListing());
    if (listed === previous && current !== previous) {
      listed = current;
      await server.sendToolListChanged();
    }
  } catch {
    /* The client may have disconnected during the request. */
  } finally {
    checking = false;
  }
}, 10000);
refresh.unref();
server.onclose = () => clearInterval(refresh);
server.setRequestHandler(ListToolsRequestSchema, async () => {
  const listing = await readListing();
  const { tools: extensionTools, features } = listing;
  listed = JSON.stringify(listing);
  const absent = Object.entries(optionalMcpFeatures).flatMap(([feature, parts]) =>
    features.includes(feature) ? [] : [parts],
  );
  const inputSchema = (name: string, schema: z.ZodType) => {
    const input = z.toJSONSchema(schema, { io: 'input' }) as {
      type: 'object';
      properties?: Record<string, unknown>;
    };
    if (name === 'studio_update_settings')
      for (const { setting } of absent) delete input.properties?.[setting];
    return input;
  };
  return {
    tools: [
      ...extensionTools
        .filter((tool) => !Object.hasOwn(studioMcpTools, tool.name))
        .map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: { readOnlyHint: tool.access === 'read', openWorldHint: false },
        })),
      ...Object.entries(studioMcpTools)
        .filter(([name]) => !absent.some(({ tool }) => tool === name))
        .map(([name, tool]) => ({
          name,
          description: tool.description,
          inputSchema: inputSchema(name, tool.schema),
          annotations: {
            readOnlyHint: tool.access === 'read',
            destructiveHint: destructiveTools.has(name),
            idempotentHint: name !== 'studio_apply_update',
            openWorldHint: networkTools.has(name),
          },
        })),
      {
        name: 'studio_guide',
        description:
          'Read the Cozy Studio agent guide. topic "overview" (the default) is the main guide and names the Studio application folder; "contract" is the full tool contract; the other topics are its references. Works while Studio is offline and when Agent access is Off.',
        inputSchema: z.toJSONSchema(
          guideInput.extend({ topic: z.enum(guideTopics).default('overview') }),
          { io: 'input' },
        ) as { type: 'object' },
        annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      },
      // Every advertised schema, core or extension, leaves without patterns RE2 cannot compile: Go
      // clients reject the whole list over one. Calls still go through unchanged.
    ].map((tool) => ({ ...tool, inputSchema: advertisedMcpSchema(tool.inputSchema).schema })),
  };
});
server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
  const { name } = params;
  if (name === 'studio_guide') {
    const input = guideInput.safeParse(params.arguments ?? {});
    if (!input.success)
      return failure(`Expected only a topic string. Topics: ${guideTopics.join(', ')}.`);
    const { topic } = input.data;
    const file = guideFile(topic);
    const text = file && (await readFile(file, 'utf8').catch(() => null));
    if (!text)
      return failure(
        `Unknown guide topic. Topics: ${guideTopics.join(', ')}. After a Studio update, reload the MCP connection.`,
      );
    return {
      content: [
        {
          type: 'text',
          text:
            topic === 'overview'
              ? `${portable ? 'Portable app' : 'Studio checkout'}: ${appRoot}\n\n${text}`
              : text,
        },
      ],
    };
  }
  // A client can call a tool without listing it first. Check the active manifest, not the name alone.
  const launching =
    name.endsWith('_start') &&
    !Object.hasOwn(studioMcpTools, name) &&
    (await readListing()).tools.some((tool) => tool.name === name && tool.comfyStart);
  const fileOperation = catalogFileTools.has(name);
  const seconds = launching ? COMFY_START_TIMEOUT_SECONDS : slowTools.has(name) ? 120 : 30;
  const base = studioBase();
  const clientName = server.getClientVersion()?.name;
  const progressToken = extra._meta?.progressToken;
  const started = Date.now();
  const progress =
    (launching || fileOperation) && progressToken !== undefined
      ? setInterval(() => {
          void extra
            .sendNotification({
              method: 'notifications/progress',
              params: {
                progressToken,
                progress: Math.floor((Date.now() - started) / 1000),
                message: launching
                  ? 'Waiting for ComfyUI to answer…'
                  : `Waiting for Studio to finish ${name}. Do not repeat the request.`,
              },
            })
            .catch(() => undefined);
        }, 20_000)
      : undefined;
  try {
    const response = await fetch(new URL('/api/mcp/call', base), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(clientName ? { 'X-Cozy-Mcp-Client': clientName.slice(0, 80) } : {}),
      },
      body: JSON.stringify({ name, arguments: params.arguments ?? {} }),
      signal: fileOperation
        ? extra.signal
        : launching
          ? AbortSignal.any([extra.signal, AbortSignal.timeout(seconds * 1000)])
          : AbortSignal.timeout(seconds * 1000),
      redirect: 'error',
    });
    const text = await response.text();
    if (response.headers.get('content-type')?.includes('application/json')) {
      return { content: [{ type: 'text', text }], isError: !response.ok };
    }
    return failure(
      response.status === 413
        ? 'The request is larger than Studio accepts. Import local images with studio_import_reference_file instead of base64.'
        : `Something other than this Studio answered at ${base.origin}, found from ${base.source} (HTTP ${response.status}). Restart Studio from the updated installation, or check COZY_STUDIO_API_URL.`,
    );
  } catch (error) {
    if (fileOperation && !requestIdTools.has(name))
      return failure(
        `Lost the answer to ${name}. Studio may still be working. Check studio_catalog or studio_output_sources before continuing. Do not repeat the request automatically.`,
      );
    if (launching)
      return failure('ComfyUI start was interrupted. Check studio_comfy before starting again.');
    if (!(error instanceof Error && error.name === 'TimeoutError')) {
      const start = portable
        ? `Ask the user to open the Cozy Studio launcher in ${fileURLToPath(new URL('../../', import.meta.url))}`
        : `Ask the user to open Cozy Studio, or run \`bun run dev\` in ${appRoot}`;
      return failure(
        `Cozy Studio is not running at ${base.origin}, found from ${base.source}. ${start}, then call studio_status. studio_guide works while Studio is offline.`,
      );
    }
    // A replayed retry finds its jobs already queued and retries nothing, so check the batch.
    return failure(
      name === 'studio_retry_batch'
        ? `${name} did not answer within ${seconds}s. Studio may have accepted it: call studio_batch; queued or running jobs mean the retry was accepted.`
        : requestIdTools.has(name)
          ? `${name} did not answer within ${seconds}s. Studio may have accepted it: retry with the same requestId and identical input; Studio returns the accepted result instead of a duplicate.`
          : name === 'studio_run'
            ? 'Read studio_plan_run before retrying. Studio may have accepted this step.'
            : `Studio did not answer ${name} within ${seconds}s. Call studio_status, then retry.`,
    );
  } finally {
    clearInterval(progress);
  }
});
await server.connect(new StdioServerTransport());
