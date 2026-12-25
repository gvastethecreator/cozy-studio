# ADR 0017: Modular providers

## Status

Accepted (2026-12-10). Amended 2026-12-11: `comfy-workflow` workflow files, output node and exposed inputs (see [Amendment: ComfyUI workflow inputs in Create](#amendment-comfyui-workflow-inputs-in-create)); provider presets, model files and requirements (see [Amendment: provider presets and model files](#amendment-provider-presets-and-model-files)). Builds on [ADR 0016](0016-code-extensions.md) (code extensions), [ADR 0011](0011-declarative-extensions-and-style-pack-sources.md) and [ADR 0009](0009-grok-imagine-provider.md).

## Context

Studio has ten Generation Providers: `chatgpt`, `codex`, `grok`, `google`, `antigravity`, `fal`, `openai`, `replicate`, `comfy` and `dry_run`. Each one is spread over about ten files: id lists in shared code, a facts record, a preflight function, a compiler table, an executor switch, a worker routing list, an execution-defaults branch, intake branches, MCP branches, UI branches and i18n copy. Adding a provider today means editing all of them. A user cannot add one at all: hosted API keys come only from environment variables, and endpoints and models are fixed in code.

Providers change often (new models, new vendors, local servers with OpenAI-compatible APIs). The user wants to:

1. add a provider by adding one folder;
2. add their own provider in Settings, as data, without code;
3. later, install a provider as a code extension that uses a credential without seeing it.

`CONTEXT.md` **Provider Capability Catalog** says the catalog is fixed and lists "runtime plugin registry" under _Avoid_. ADR 0016 says Extension API v1 never adds a Generation Provider and defers modular providers to a later ADR. This is that ADR.

Studio runs on Windows, macOS and Linux. Every rule below must hold on all three.

Grafana (data source `secureJsonData` and plugin proxy routes), VS Code (`SecretStorage`, authentication providers), LiteLLM (declarative `model_list`), Raycast (password preferences, OAuth helper) and ComfyUI (API nodes) informed the choices below. Their incident history shows that the risk is code that can read credentials, not the declarative data.

## Decision

### Three levels

| Level                     | What it is                                                                                                       | Who adds it                                              | Runs vendor code                            | Sees the secret        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------- | ---------------------- |
| **1. Built-in provider**  | One provider folder in Studio with a manifest and an adapter.                                                    | Studio developers                                        | Yes, in the Studio process                  | Yes (Studio code)      |
| **2. Custom provider**    | A descriptor of a known kind (`openai-images`, `fal`, `replicate`, `comfy-workflow`), saved in Settings.         | The user                                                 | No; Studio's executor for that kind runs it | Only Studio's executor |
| **3. Provider extension** | A code extension (ADR 0016) that contributes a provider and calls its vendor through Studio's credential broker. | First-party extension, installed and enabled by the user | Yes, in the extension's child process       | No                     |

All three produce the same thing for the rest of Studio: a provider id, a descriptor the UI and MCP read, and an executor the worker calls with a Compiled Provider Input. Jobs, intake, the queue, finalization, the catalog and the Library do not know which level a provider came from.

### Level 1: the Provider Adapter contract

Each built-in provider has two parts:

- **Manifest** (data, shared): `packages/shared/src/providers/<id>.ts`. The UI and the MCP read it synchronously.
- **Adapter** (code, server): `apps/local-server/src/providers/<id>/index.ts`, with its helpers in the same folder.

Two registries list them: `packages/shared/src/providers/registry.ts` and `apps/local-server/src/providers/registry.ts`. A unit test checks that both registries hold the same ids. Adding a built-in provider is one manifest file, one adapter folder and one line in each registry.

The contract grows in steps. The first step carries what the code already knows; each later field arrives with the step that uses it.

```ts
// packages/shared/src/providers/manifest.ts
export interface ProviderManifest {
  id: BuiltInGenerationProvider; // built-ins use bare ids
  label: string; // 'Codex app-server'
  shortLabel: string; // brand name next to the mark
  compactLabel: string; // narrow chrome
  runtimeKind: ProviderRuntimeKind; // hosted_api, subscription_http, agent_cli, local_workflow, codex_app_server, dry_run
  auth: ProviderAuth;
  requiresSecret: boolean;
  requiresLocalRuntime: boolean;
  facts: {
    maxInputImages: number;
    maxOutputCount: number;
    supportsTransparentBackground: boolean;
    imageSizes: readonly StudioImageSize[];
    controls: readonly ComposerControlId[];
    features: readonly ProviderFeature[]; // workflow features (ADR 0019 → requires); default none
  };
  readiness: {
    activeDetail: string;
    plannedDetail: string;
    missingDetail: string;
    subscriptionReadyDetail?: string;
  };
  tested: boolean; // replaces UNTESTED_GENERATION_PROVIDERS
  order: number | null; // replaces GENERATION_PROVIDER_PRESENTATION_ORDER; null = not listed
}

export interface ProviderAuth {
  apiKey?: boolean; // takes an API key (backend env var, later the Provider Secret store)
  signIn?: 'codex' | 'xai' | 'google'; // Studio sign-in store
  cliLogin?: boolean; // a local CLI owns its sign-in; Studio never reads it
}
```

Later steps add `origin` (`built-in`, `custom`, `extension`), `tasks`, `models`, `settings` (non-secret fields stored in `providerDefaults[id]`), `options` (per-job options, today `googleOptions` and `antigravityOptions`), `hosts` (shown in Settings) and secret slots (`{ id, labelKey, header, format }`, for example `Bearer {secret}`).

```ts
// apps/local-server/src/providers/adapter.ts
export interface ProviderAdapter {
  manifest: ProviderManifest;
  workerTarget: 'external' | 'codex' | 'dry_run'; // only Codex keeps its own worker runtime
  compile(job: GenerationProviderJob): CompiledProviderInput;
  defaults(ctx: ProviderBootstrapContext): JobExecutionOptions;
  createExecutor?(): ExternalProviderExecutor; // every 'external' provider
  envRuntime?: ProviderEnvRuntime; // readiness read from backend env vars only
  // Later steps, only for providers that need them:
  preflight?(ctx: ProviderContext): Promise<GenerationProviderRuntimePreflight>;
  validateIntake?(request: ProviderIntakeRequest): ProviderIntakeIssue[];
  resume?(ctx: ProviderExecutionContext, remote: JobRemoteExecution): ProviderEffect<TurnResult>;
  usage?(opts: { force?: boolean }): Promise<ProviderUsageStatus>;
  liveModels?(ctx: ProviderContext): Promise<{ id: string; label: string }[]>;
}
```

- `ProviderContext` gives the adapter its non-secret settings, `env`, and `secrets.get(slot)` for its own slots only. Adapters never read another provider's secret.
- `ProviderUsageStatus` is one shared shape (`available`, `window`, `credits`, `summary`, `blocksGeneration`, `costPerImage?`). ChatGPT credits and Antigravity usage move behind it, and `/api/providers/:id/usage` replaces the two vendor routes.
- Every provider id list and switch becomes a registry read: `BUILT_IN_GENERATION_PROVIDERS`, `PROVIDER_FACTS`, `BUILT_IN_PROVIDER_CAPABILITIES`, `ExternalExecutableProviderId`, `workerRouting.ts`, `PROVIDER_INPUT_COMPILERS`, `createDefaultExecutor`, `resolveBootstrapProviderExecutionOptions`, `UNTESTED_GENERATION_PROVIDERS` and `GENERATION_PROVIDER_PRESENTATION_ORDER`.
- Per-id intake rules move into `validateIntake`. Generic checks (input count, output count, transparent background, sizes, task support) run from `facts` for every provider.
- The UI renders provider settings and per-job options from the manifest. Built-ins with sign-in keep their bespoke panels (such as `GoogleProviderAuthControls`), chosen by `auth`.
- MCP: `studio_providers` and `studio_plan_generation` read the registry and the `usage` hook. `studio_generate` keeps `googleOptions` and `antigravityOptions` (agents and the skill use them) and adds a generic `providerOptions` validated by the manifest's `options`.
- ChatGPT, Codex, Grok, Google and Antigravity stay built-in at level 1. Their sign-in flows, token stores, credit policies and submission markers do not change.
- **Built-in API keys get a Settings field.** fal, OpenAI, Replicate, Google and the xAI key can be entered in Settings and are stored in the Provider Secret store. The environment variable still wins when it is set, as Google does today, and Settings shows the source ("from FAL_KEY", "saved in Studio"). Normal users no longer need `.env.local`, and development and CI keep their overrides.
- **Comfy endpoint has one source.** The executor reads the same connection that Settings detects and edits (`comfy_manual_settings`, then detection), with `COMFY_API_URL` as override. Today execution reads env only. This changes behavior, so it ships with the Provider Secret store step, not with the first registry step.

### Provider Secret store

One store holds every Provider Secret that Studio saves: built-in API keys, custom provider keys and provider extension keys.

- **Where.** The OS credential store through `Bun.secrets` (Windows Credential Manager, macOS Keychain, Linux libsecret), under service `Cozy Studio` and name `provider/<providerId>/<slot>`. If the OS store is not available (headless Linux without a Secret Service, a locked keychain), Studio falls back to a private `provider-secrets.json` in the private state root with the existing `atomicWrite`, `0600` file and `0700` folder, and Settings says "saved in a private file". The OS store protects keys at rest and in backups with the same code on all three OS; it does not stop a process running as the same user (see Level 3).
- **Existing stores stay.** The subscription auth store, `google-credentials.json` and `extension-hub.json` keep their files in this ADR. Moving them is a later, separate migration.
- **Interface.** `ProviderSecretStore.get(providerId, slot)`, `set`, `delete`, `status(providerId) → { slot, configured, source: 'env' | 'os_store' | 'file', hint }`. `hint` is the masked form (`maskSecretHint`). No route, MCP tool, log, event, job record, export or archive returns a secret value.
- **Write path.** Only the Settings UI writes secrets, through one route with the existing JSON content-type CSRF guard. The MCP has no secret tool at any access level.
- **Delete.** Removing a custom provider deletes its keys after confirmation. Disabling or uninstalling a provider extension retires its slots. The user can delete those keys separately in Settings.

### Level 2: declarative custom providers

A custom provider is a descriptor the user creates in Settings → Providers → **Your own…**. It holds no code and no secret. Studio runs it with the executor of its kind.

#### Kinds

| Kind             | Runs with                            | Required fields                              | Auth                                          | Notes                                                                                                                                           |
| ---------------- | ------------------------------------ | -------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `openai-images`  | A generalized `openaiImagesExecutor` | `baseUrl`, `model`                           | Bearer key, a named header, or none           | `POST {baseUrl}/images/generations`, and `/images/edits` when `tasks` has `image_edit`. Covers hosted OpenAI-compatible APIs and local servers. |
| `fal`            | A generalized `falExecutor`          | `model` (a fal model id)                     | `Key` header                                  | Fixed host `fal.run` (queue host allowed).                                                                                                      |
| `replicate`      | A generalized `replicateExecutor`    | `model` (`owner/name` or a version id)       | Bearer token                                  | Fixed host `api.replicate.com`.                                                                                                                 |
| `comfy-workflow` | `comfyExecutor`                      | `serverUrl`, a workflow template, a node map | none (optional bearer for a protected remote) | The template is copied into Studio data. Partner nodes (`api_node`) stay rejected.                                                              |

`openai-images` and `comfy-workflow` ship first, because both can be proved for free against a local server. `fal` and `replicate` follow after one paid smoke run each, approved by the user; they are still Untested as built-ins.

New kinds need an amendment to this ADR. Each kind has one fixed request mapping: renamed fields and constant `extraInput` values only. There are no templates, placeholders, expressions or scripts, so there is no expression language to secure or support.

#### Amendment: ComfyUI workflow inputs in Create

Accepted 2026-12-11. The fixed node map covers the inputs every image job has. A ComfyUI workflow often has others the user wants to change per run, such as steps, a LoRA strength or a style word. ComfyUI's App Mode already marks those inputs. This amendment lets a `comfy-workflow` provider expose them in Create. It changes only that kind.

- **Workflow file.** The file is an API-format workflow (`Export (API)`) or a PNG that ComfyUI saved. From a PNG, Studio keeps the API workflow in its `prompt` text chunk. From the editor workflow in the `workflow` chunk it reads only App Mode's `extra.linearData` and keeps nothing else. Before Studio keeps a workflow, it blanks text inputs whose name or value looks like a key (`api_key`, `token`, `secret`, `password`, and known key formats). The server repeats this on save. The UI says how many values it blanked.
- **App Mode data.** `extra.linearData` is internal to the ComfyUI frontend and has changed shape once. Studio reads it defensively: each input is a tuple whose first item names the node (a node id, or a widget id that starts with it) and whose second item is the input name. It must match a scalar input of the API workflow. Anything else is ignored. When nothing is readable, Studio uses its own detection, as before. App Mode only suggests choices. The user confirms them, and the descriptor stores plain references.
- **Output node.** `outputNode` is an optional node id of the saved workflow. Studio keeps the first image that node returns, and the job fails when that node returns none. App Mode's first output, or the only Save Image node, is suggested. Without `outputNode`, Studio keeps the first image any node returns.
- **Exposed inputs.** `controls` lists up to 8 inputs of the saved workflow. Each one has a `key` (`[a-z0-9_]`, up to 32 characters), a `nodeId.inputName` reference, a label of up to 40 characters, a `type` (`number`, `text`, `boolean` or `choice`) and a `default`. The saved value fixes the type and the default. A control cannot target an input that the node map sets, a linked input, or an input whose name looks like a key.
- **Values.** Create shows one field per control. A job carries the values in `execution.providerOptions.workflowControls`, keyed by `key`. Intake checks them against the saved descriptor. It rejects unknown keys and values of the wrong type. Numbers must be finite, and text a single string of up to 2000 characters. A missing value keeps the saved default. Studio writes each value into its input after the node map. ComfyUI checks ranges and choices against its node definitions when it accepts the job. Studio does not parse a value, so there are still no templates, placeholders, expressions or scripts.
- **No spending nodes.** Partner nodes (`api_node`) stay rejected at preflight. A control cannot make a workflow spend ComfyUI credits.
- **Agents.** `studio_providers` lists each control's `key`, `label`, `type` and `default`. `studio_plan_generation` and `studio_generate` accept `workflowControls`. Agents never see the workflow, its node ids or the references.

#### Amendment: provider presets and model files

Accepted 2026-12-11. A ComfyUI workflow only runs when the server has its model files, and users should not have to wire a workflow by hand to try a good local model. Extensions now ship ready `comfy-workflow` setups ([ADR 0016 amendment](0016-code-extensions.md#amendment-provider-presets-extension-api-140)); core turns one into an ordinary custom provider and checks its files. Decision A of the ComfyUI case study stands: core keeps detection, connection and these checks (parsing, name matching and HTTP).

- **Preset file.** The `.cozy-provider.json` shape of a `comfy-workflow` provider with its workflow, without `id` and `origin`, plus `preset: { id, version, task, profile, minVramGb, license, licenseUrl?, commercial }`. `profile` is `tiny`, `classic`, `quality` or `low-vram`. A zero `minVramGb` means the minimum has not been measured. Its `modelFiles` name catalog files by name.
- **Add from preset.** **ComfyUI models**, in Create's provider menu and in Settings → Providers, lists the presets of enabled extensions with their task, memory, download size and license; a non-commercial license is flagged. **Download** (or **Use**, when the files are there) creates a provider with an id from its label, the running ComfyUI's address (else the saved one, else the preset's), the graph copied into `.studio/providers/<id>/workflow.json`, the model files with their pins, and `origin: { extensionId, presetId, presetVersion }`. The user edits it on the provider page like any other; saving without a new workflow file keeps `modelFiles`, `requires` and `origin`, and a new workflow file drops them. Offering **Update** when a newer preset version arrives is later work.
- **Model files.** `modelFiles` lists up to 8 loader inputs (`nodeId.inputName`, a text input outside the node map, optionally exposed as a `choice`), each with a ComfyUI models folder and 1 to 6 accepted files in order of preference. Each file carries its name and, from a catalog, size, sha256, URL, license and `commercial`. `offer` names the file Studio suggests when none is present.
- **Model check.** A loader with a `choice` control uses its own `/object_info` COMBO, since loaders can see different formats in the same folder. Other loaders use `GET /models/{folder}`, or their own COMBO if the route is absent. Studio matches by file name, ignoring subfolders. The first listed file of each input wins, and Studio writes the name the server lists, subfolder included, into the input before it checks the nodes and submits.
- **Choice inputs.** A text input can use a `choice` control. Create and `studio_comfy` get the current COMBO list for that exact class and input from the saved provider’s `/object_info`. The descriptor stores no option list. Intake and offline planning reject absolute paths and traversal. The executor checks explicit values against a fresh list before any reference upload. An explicit choice overrides only the corresponding loader for that run. The model pins, automatic selection and download offer stay unchanged.
- **Downloads.** An exception to "Studio never writes into ComfyUI folders", for new model files only. **Set up** (the provider row in Settings, and next to the missing-files notice in Create) opens a dialog that names the exact target: the models folder of a ComfyUI install Studio detected on this computer (`modelsDir`: `ComfyUI/models` of a portable build, `models` of a git checkout, the first of Comfy Desktop's `modelsDirs`), the one that serves the provider's loopback address first. It lists each missing file with its folder, size and license (non-commercial flagged), the total, and the drive's free space. Nothing starts without the user's **Download** click. The server takes only the provider id and the install id: the folder, URLs, sizes and sha256 come from detection and the provider's own pins. It downloads one file at a time from `huggingface.co` (redirects only to its CDN) into `<file>.cozy-part`, hashes while it streams, and puts the file in place under a free name only (a hard link, so a file that appeared meanwhile is never replaced). Studio never replaces, renames or deletes a file there and hashes only what it downloads. A sha256 mismatch deletes only its own partial file and reports the file; cancel deletes it too; an interrupted transfer keeps it, and the next download resumes it. A file already in the folder that the server does not list is reported, not touched. A remote server, or one Studio found no folder for, gets **Copy links** only; **Open folder** opens the models folder.
- **Requirements.** `requires.customNodes` names node classes from custom node packs; Studio checks each in `/object_info` and installs nothing. `requires.comfyMin` is the oldest ComfyUI version, checked against `/system_stats`.
- **Errors.** The check answers `ready`, `comfy_models_missing` (each missing file with its folder and size), `comfy_nodes_missing`, `comfy_too_old` or `comfy_not_running`. **Test** reports them, the provider row lists the missing files with **Copy links**, Create blocks Generate while files or nodes are missing, and a job fails with the same message before it queues a prompt.
- **Agents.** `studio_comfy` (read) returns the server, detected installs, presets and each ComfyUI provider's missing files and nodes, plus the model download's progress and the pending setup request; never a folder path. Adding from a preset and downloading stay user-only. `studio_request_comfy_setup` (Organize) only asks: with `providerId`, or `extensionId` and `presetId`, it stores one pending request that Settings shows as a card; **Review** adds the preset if needed and opens the dialog, where the user still clicks **Download**, as `studio_request_extension_runtime` does for runtime models.

#### Descriptor schema (v1)

```json
{
  "schemaVersion": 1,
  "id": "custom.local-flux",
  "kind": "openai-images",
  "label": "Local Flux server",
  "baseUrl": "http://127.0.0.1:8080/v1",
  "model": "flux-dev",
  "models": ["flux-dev", "flux-schnell"],
  "auth": { "type": "bearer" },
  "tasks": ["image_generation"],
  "capabilities": {
    "maxInputImages": 0,
    "maxOutputCount": 4,
    "imageSizes": ["1K"],
    "aspectRatios": ["1:1", "16:9", "9:16"],
    "negativePrompt": false,
    "transparentBackground": false,
    "features": []
  },
  "request": { "sizeMode": "pixels", "responseFormat": "b64_json", "extraInput": { "steps": 4 } },
  "cost": { "perImage": 0.01, "currency": "USD" },
  "limits": { "concurrency": 1, "timeoutSeconds": 180 }
}
```

- `id` is `custom.<slug>`, chosen once from the label and never changed, because jobs and the catalog store it.
- `comfy-workflow` uses `baseUrl` for the ComfyUI server and adds `nodeMap` (`prompt`, `negativePrompt`, `seed`, `width`, `height`, `batchSize`, `inputImage`: each a `nodeId.inputName` reference checked against the template). The template is a Studio-managed copy whose path follows from the id, so the descriptor holds no path; the provider file carries the template as `workflow`.
- `fal` and `replicate` add `inputNames` with defaults for that kind (`prompt`, `image_size` or `aspect_ratio`, `num_images`, `seed`, `image_url`); the user can only rename these fields and add constant `extraInput` values.
- `auth.type` is `bearer`, `header` (with `headerName`) or `none`. The value goes in the Provider Secret store as slot `api_key`. `none` is allowed for any host, including a remote `https` endpoint that needs no key.
- `cost` is optional and is the user's own estimate.

#### Validation

On save, and again on load:

- Schema parse with bounded sizes (label ≤ 60 characters, ≤ 20 models, `extraInput` ≤ 4 KB of JSON scalars, no keys that the mapping owns).
- `baseUrl` and `serverUrl`: `https:` for any host; `http:` only for loopback (`127.0.0.0/8`, `::1`, `localhost`) and, with a visible warning, private LAN ranges. No user info, query or fragment in the URL (a key must never sit in a URL). `fal` and `replicate` have fixed hosts and no URL field.
- Result images: Studio downloads a returned URL only over `https`, or from the same origin as `baseUrl`, with `redirect: 'error'` (as `externalProviderResults.ts` does today), an image MIME check and a size cap. A remote provider cannot make Studio fetch a loopback or private address unless its own `baseUrl` is one.
- `comfy-workflow`: the template must be an API-format workflow; node map targets must exist; partner nodes are rejected; the runtime check against `/object_info` runs at preflight, as today.
- A provider never reads a secret of another id. Secret headers are set by the executor after any `extraInput` merge, so a descriptor cannot overwrite them.
- `baseUrl` comes only from the saved descriptor. No job, MCP call or plan input can set or override it.

#### Storage

- Descriptors live in a new SQLite table `custom_generation_providers` (id, kind, schema version, descriptor JSON, created and updated times). They are not secrets, so they follow the normal migration and pre-migration copy rules.
- Comfy templates live in `.studio/providers/<id>/workflow.json` in the Studio data folder.
- **Export and import.** Settings can export one descriptor as a `.cozy-provider.json` file without its secret, and import one. Import shows the kind, the hosts and the fields, then asks for the key. This is how users share setups.

#### Jobs

- Intake captures a non-secret snapshot of the descriptor (`execution.providerOptions.custom`) in the job, like the captured transport of ChatGPT jobs. Editing a provider does not change jobs already queued. The secret is read at run time, so a rotated key applies to queued jobs.
- A removed provider keeps its id and captured label on old jobs and catalog entries. Retry of such a job answers `provider_not_registered`.
- Custom providers are `tested: false` until one job finishes, then Settings shows the date of the last good run.

#### Where it shows

- **Settings → Providers.** Every provider is one row, under **In use**, **Connected** or **To connect**. A custom provider's row holds Test, Edit, Export and Remove; **Your own…**, beside **To connect**, creates or imports one. The form is generated from the kind's schema, with the key field from the secret store (masked hint, source, Replace, Remove). **Test** runs a check that spends nothing: `GET {baseUrl}/models` for `openai-images` when the server answers it, `/object_info` for Comfy, and format checks only for `fal` and `replicate`, which have no free call. It never generates.
- **Provider picker.** Custom providers appear after the built-ins with their label, a generic mark (first letter on the kind's colour), and the Untested chip until they have run. Controls come from `capabilities`.
- **MCP.** `studio_providers` lists them with `origin: "custom"`, `kind`, `label`, `models`, `tested`, the host of `baseUrl` and `costEstimate`. It never lists keys or full URLs with paths. `studio_plan_generation` and `studio_generate` accept `providerId: "custom.<slug>"`; the plan returns `costEstimate: { source: "user_declared", perImage, currency, total }` when `cost` is set, else `null` with the note "no price known". Agents cannot create, edit or remove custom providers, at any access level.
- **Usage and cost.** Studio counts finished images per custom provider from the jobs table (today, this month). With a declared `cost` it shows "≈ 0.40 USD this month, your estimate". Without it, only the count. Studio does not read vendor billing.

### Level 3: provider extensions and the credential broker

API 1.17.0 added **review only**. API 1.18.0 adds activation, the worker protocol and credential broker. Studio requires the user to approve the destinations and configure every slot before a job can run. Approval never transfers from a review-only package.

#### Manifest

```json
"code": {
  "studioApi": "^1.18.0",
  "server": "server/index.js",
  "permissions": ["providers.contribute", "credentials.broker"],
  "contributes": {
    "providers": [
      {
        "id": "example.vendor/image",
        "manifest": "providers/image.json",
        "credentials": [
          {
            "slot": "apiKey",
            "labelKey": "ext.example-vendor.apiKey",
            "hosts": ["api.vendor.example"],
            "pathPrefixes": ["/v1/images/"],
            "methods": ["GET", "POST"],
            "inject": { "header": "Authorization", "format": "Bearer {secret}" }
          }
        ]
      }
    ]
  }
}
```

- Provider ids from extensions are `<extensionId>/<name>`, so they never collide with built-ins or `custom.*`.
- Use a dedicated server with just those two permissions, no UI, runtime, tools or other contributions. A package declares one to four providers. Each has a distinct descriptor in `providers/<name>.json` (32 KiB maximum) with the same `id`, `origin: "extension"`, `label`, `shortLabel`, `compactLabel` and `facts` from the static part of `ProviderManifest`. Controls are limited to `ratio`, `count`, `size`, `background` and `negative`. Studio owns authentication, readiness and execution.
- The review shows every slot (one to four per provider), method, host, path prefix and header. Each slot allows one to eight exact lowercase DNS names over HTTPS on port 443 and one to eight literal directory prefixes. Only `GET` and `POST` are accepted. The alternative to bearer injection is `{"header":"x-api-key","format":"{secret}"}`.
- Studio checks the source, publisher, archive record, version and installed files. A local archive or development folder does not qualify. A change to the descriptor or credential policy invalidates previous approval even when the permission names stay the same.

#### Approving a destination and its keys

Studio requires a provider built for API 1.18.0 or newer and explicit confirmation of its destinations. The review includes an opaque `approvalId` bound to the publisher, source, installation and policy. Settings sends this as `providerApprovalId` when enabling the extension. An approval from the review-only API grants no execution rights.

Settings reads `GET /api/providers/secrets` and sends the quoted approval id in `If-Match` on every extension key update or removal. Encode the full provider id, including the slash, as one path segment. A stale form receives HTTP 412. Keys use printable ASCII without spaces. Studio records the slot, approval id and selected store in its private trust file before writing. Only the selected credential store receives the value. A failed replacement never switches stores.

Disabling, changing the policy or uninstalling preserves the receipt. Settings lists that slot with `retired: true` and no hint. It only accepts explicit removal with `?retired=true` and the previous approval id. Studio keeps `receipt: true` until it verifies removal. This lets the user retry even if the store cannot confirm a key. Enabling the same installation and policy again restores access. A new installation or a changed policy needs a separate key entry.

#### Host flow

Each Studio instance builds its own list of approved providers. The picker, `studio_providers` and `studio_plan_generation` use the static manifest without starting the extension or contacting its service. A missing key leaves the provider visible but unavailable. Providers start with `tested: false` and support the Default workflow only. Since API 1.28.0, a provider with `model_output` can also run `model_generate` and return a GLB ([ADR 0023](0023-3d-model-attachments.md)). Model `default` delegates model selection to the provider. A request for multiple images uses separate jobs.

The provider manifest's `approvalId` is an opaque execution revision, separate from the installation approval used for key management. Studio requires this value as `expectedProviderApprovalId` at job intake. Reactivation and key changes invalidate prepared and queued work for that provider. An unchanged revision survives restart. Studio checks it at dispatch and before each broker request.

Studio records the revision and descriptor itself. It resolves each Catalog Entry in the job's workspace and retains the digests of uploads prepared for that job. The worker checks those inputs again before sending bytes. A path supplied by the client cannot authorize a file. Unsupported controls, hard masks and provider-specific options are rejected at intake.

1. The user enters the key in Studio's own Settings form for that slot. The extension's UI never renders or receives the key field.
2. The worker projects one image request for `<extensionId>/<name>` and calls `providers[providerId].execute(input, signal)` over IPC. The 120 second deadline includes startup. The server receives the task, prompt, supported controls, model and authorized reference bytes, up to the provider's limit, 16 MiB each and 32 MiB in total. Job records, paths and credentials stay in Studio.
3. The extension calls `ctx.credentials.fetch(slot, request)` for each vendor request.
4. The extension downloads any remote result through the same broker and returns one `Uint8Array`. Studio accepts one decodable static PNG, JPEG or WebP up to 16 MiB and 8192 pixels per side. URLs and paths are refused. Broker access expires when the call returns, stops or times out. Only Studio finalizes the asset in the Library.

Studio records submission before the first network call. If the result is uncertain, cancellation or restart leaves the job in `needs_review`. The worker can resume a saved local result, but cannot repeat a recorded submission. The user must review it before creating a new job.

#### `ctx.credentials.fetch(slot, request)`

| Rule           | Detail                                                                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permission     | `credentials.broker`, and the slot must be declared in the manifest.                                                                                                                                                                                                                        |
| Host allowlist | Require an exact host in `hosts`, HTTPS on port 443, a literal path under a `pathPrefixes` directory, and a method in `methods`. Reject query strings, fragments, escapes and wildcards. Studio uses the policy the user approved, never a per-call override.                               |
| Address check  | Resolve once per call. Reject the entire answer if any address is private, local, reserved or a metadata address. Connect directly to the approved IP, preserving the host for HTTP, SNI and certificate checks.                                                                            |
| Redirects      | Handle up to three redirects manually. Check the new path and method on each hop and keep the original host and pinned address.                                                                                                                                                             |
| Injection      | Discard caller-supplied `Authorization` and `x-api-key`. Only `Accept` and `Content-Type` may pass through. Inject the slot secret in its approved header.                                                                                                                                  |
| Response       | Return the status, content type and bounded bytes. Reject compressed responses and literal secret echoes in the returned header or body. Cancel the stream on refusal.                                                                                                                      |
| Limits         | Each call has 60 seconds, including DNS and redirects. Request and response limits are 8 MiB and 16 MiB. Allow 30 requests per extension per minute including redirects. Require a live worker job for this provider and attempt. Recheck permission and key on each hop and while reading. |
| Logs           | Record only extension id, slot, method, status and duration. Omit URLs, headers, bodies and job data.                                                                                                                                                                                       |
| Other calls    | `ctx.credentials.status(slot)` returns `configured` and `hint`. There is no `get`.                                                                                                                                                                                                          |

Unauthenticated network calls from the extension are not covered by this API and stay as ADR 0016 leaves them.

#### What the broker does not do

Bun has no sandbox (ADR 0016). The broker keeps secrets out of the extension's API, environment, IPC messages, logs and responses, and it stops a buggy extension from sending a key to the wrong host. It does **not** stop a malicious extension that reads the user's files or calls the OS credential store itself: the child runs as the same user. So:

- Level 3 is for first-party extensions only, like the rest of ADR 0016.
- Third-party provider extensions need a later ADR with a real boundary (an OS sandbox, or the planned `iframe`/separate-user model) and publisher signing.
- The OS credential store raises the bar a little over a plain file, mainly on macOS, where Keychain items carry an access list.

### What never moves

- Job intake, the queue, worker limits, finalization, asset files, Catalog Entries and the Library stay in Studio core for every level.
- Generation Task kinds stay provider-independent. No level adds a task kind (AGENTS.md, ADR 0009).
- Sign-in providers stay built-in: ChatGPT, Codex, Antigravity, Grok (xAI sign-in and Grok Build CLI) and Google OAuth, with their token stores and sign-in routes.
- The Provider Secret store and the Settings UI that writes it. Agents can list approved capabilities and submit jobs with the usual access. They cannot manage extensions, approvals or keys.
- Spend rules: the ChatGPT credit policy, `confirmCreditSpend`, the "plan before you spend" rule of the MCP skill, submission markers and `needs_review`.
- The style compiler and Workflow Provider Directives. Every level receives a Compiled Provider Input; none receives raw workflow text.
- Comfy partner-node rejection.

### ComfyUI: core or extension (case study)

**Today (as of the commit "feat(comfy): detect Desktop ports and older Desktop, add manual setup").** ComfyUI support is in core and has four parts:

- Install and port detection: `comfyInstallDetection.ts` (Desktop, older Electron Desktop, portable, `~/ComfyUI`), `comfyConnection.ts` (manual URL and folder in `comfy_manual_settings`, server probe), `PUT /api/output-sources/comfy`, `SettingsOutputSourcesPanel.tsx`.
- Output folders: `outputSources.ts` adds detected Comfy output folders to External Output Source candidates.
- Metadata: `comfyPngMetadata.ts` parses the PNG `prompt` chunk into prompt, negative prompt, model and seed when Studio imports a Comfy image.
- Provider: the `comfy` executor (untested), which reads its endpoint and template from env only.

There is no models-folder scan yet.

**The proposal tested.** Core keeps generic contracts (External Output Sources, an image-metadata reader seam, a local model source contract); the Comfy-specific parts become a first-party extension that is on by default; the move waits for the ADR 0016 loader and level 3.

**Checked against ADR 0016 Extension API v1:**

| Need                                                                                                               | v1 today                                                                                                                         | What the API would need                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read Comfy config and install folders (`%APPDATA%\ComfyUI`, `extra_models_config.yaml`, output and models folders) | Refused: "never read a path outside its code folder and its data folder"                                                         | A new `fs.userFolders` permission: read-only access to folders the user picked in a host dialog, plus a fixed list of known config paths. Bun cannot enforce it; it holds by API design only. |
| Probe loopback ports, call the Comfy API                                                                           | Not covered (`ctx.runtime` starts helpers on loopback, it does not call other servers)                                           | A `net.loopback` permission, or the level-3 broker extended to unauthenticated loopback hosts.                                                                                                |
| Parse metadata during an import                                                                                    | No hook; imports are a core operation                                                                                            | A `contributes.imageMetadataReaders` hook: core calls the extension per imported file over IPC, with a deadline, and falls back to no metadata.                                               |
| Offer shared models to other features                                                                              | No registry                                                                                                                      | A core `LocalModelSource` registry and a `contributes.modelSources` hook.                                                                                                                     |
| Submit jobs as a provider                                                                                          | v1 is jobs-only; providers are refused                                                                                           | Level 3 `providers.contribute`. Comfy needs no secret, so it does not need the broker.                                                                                                        |
| On by default                                                                                                      | Not allowed: code extensions release separately, Studio never bundles them, and every extension is off until the user enables it | An amendment to ADR 0016 for bundled, default-on first-party extensions.                                                                                                                      |

**What breaks for users if Comfy detection becomes optional** (extension not installed, disabled or crashed):

- Auto-detect no longer finds ComfyUI output folders; users add them by hand. Folders already registered keep working, because External Output Sources are generic.
- Newly imported Comfy PNGs lose their prompt, negative prompt, model and seed; they import as "Imported from …". Entries already imported keep their metadata.
- The Comfy section in Settings → Output sources disappears, and so does the provider's endpoint detection.
- Each Comfy user pays for one more Bun child process (about 30–50 MB, ADR 0016) for a few hundred lines of parsing and path checks.

**Options considered.**

- **A. Keep Comfy in core as a level-1 provider folder** (chosen). `providers/comfy/` owns the executor, the connection (one endpoint source), install detection and the metadata parser. Level 1 adds two small generic seams that Comfy registers into first: an `ImageMetadataReader` registry (Comfy first; the common `parameters` text chunk later) and an `OutputSourceDetector` registry. The `comfy-workflow` kind of level 2 reuses the same executor for extra workflows.
- **B. First-party default-on extension** (the proposal). Needs the four API additions above and an ADR 0016 amendment, and waits for ADR 0016 phases 1–3 and level 3.
- **C. Split.** Core keeps detection and metadata (A); a later extension adds heavy Comfy features if they appear (managing the ComfyUI process, a workflow library view, a custom-node manager).

**Metadata leak rule (any option).** ComfyUI custom nodes keep API keys in plain widgets, and those values end up in the PNG workflow metadata: Truffle Security found 681 live keys in images with ComfyUI metadata. Studio's reader keeps extracting only prompt, negative prompt, model and seed. If Studio ever stores the full embedded workflow (for "re-run in Comfy"), it must drop widget values that look like keys, and it never shows or exports them.

**Decision: A. ComfyUI stays in Studio core.** C stays possible later, if Comfy support grows heavy features of its own. ADR 0016 moves a module to an extension "only when it has its own data, its own runtime, or a view of its own outside Create". Comfy support has none of these today: it is pure parsing, path checks and HTTP to a server the user runs. Moving it would cost users a process, make import metadata depend on an optional component, and need a broader file-system permission than any v1 extension has. **Local model sources.** Studio builds no model registry and no Comfy models-folder scan now. No feature reuses local models yet: the Organizer tagger pins its own GGUF by sha256 (ADR 0016), and Studio has no local upscale step. The registry is built in core together with its first consumer, with the Comfy models folder as one of its detectors.

### Multi-OS notes

- **Secret store.** `Bun.secrets` uses Windows Credential Manager, macOS Keychain and Linux libsecret. Headless Linux and some containers have no Secret Service; Studio detects that and uses the `0600` file fallback. On Windows, `chmod` does almost nothing; the fallback file relies on the profile folder ACL. Windows Credential Manager limits one entry to about 2.5 KB, which is enough for API keys but not for large OAuth blobs (one reason the sign-in stores stay files for now).
- **Paths.** Comfy templates and descriptors use `node:path` and the existing per-OS roots (`resolveStudioDataRoot`, the private state root). Exported descriptors contain no paths.
- **Loopback.** `localhost` can resolve to `::1` first; URL checks treat `localhost`, `127.0.0.0/8` and `::1` as loopback and compare resolved addresses, not strings. `0.0.0.0` is refused as a target.
- **TLS.** Some users sit behind a proxy with a private CA. Custom providers use Bun's `fetch`, which honours `NODE_EXTRA_CA_CERTS`; Settings → Test reports a TLS error by name.
- **Level 3.** Provider extensions inherit ADR 0016's per-OS process-tree cleanup. A job whose extension process dies fails with `extension_unavailable`; a job that may have been accepted by the vendor goes to `needs_review`, as for built-ins.
- **Comfy detection.** Desktop and port detection already has per-OS paths in `comfyInstallDetection.ts`; option A keeps them, and the provider folder adds macOS and Linux fixtures for each path.

## Consequences

- `CONTEXT.md`: **Provider Capability Catalog** becomes "the registry of provider manifests: built-in, custom and extension", and drops "runtime plugin registry" from _Avoid_. New entries: **Provider Manifest**, **Custom Provider**, **Provider Secret Store**, **Credential Broker**. **Provider Secret** adds "stored in the OS credential store, or a private file when none is available".
- `docs/ARCHITECTURE.md` → Provider Boundary describes the registry and the levels; "explicit built-in dispatch" goes away.
- ADR 0016 gains two Extension API permissions (`providers.contribute`, `credentials.broker`) in a minor API version, only when level 3 ships.
- Hosted-API users no longer need `.env.local` for keys.
- Tests use synthetic providers (`example.provider-a`, `custom.fixture`) and a fixture provider extension, never a real vendor call.
- The `cozy-studio-mcp` skill and `docs/agents/mcp.md` add custom provider ids and `costEstimate`.

## Later work

These are outside this ADR. Each one needs its own change or ADR when it is taken up.

- Moving the subscription auth store, `google-credentials.json` and `extension-hub.json` into the Provider Secret store, after the OS credential store has run on all three OS.
- OAuth for provider extensions (a VS Code-style `getSession`). Broker v1 injects static keys in headers only.
- Third-party provider extensions, which need a real process boundary and publisher signing first.

## ComfyUI model output

Amendment to ADR 0017 and [ADR 0023](0023-3d-model-attachments.md), 2026-12-19.

A ComfyUI descriptor with `modelOutputNode` must map one `nodeMap.inputImage` and a distinct preview `outputNode`. Studio derives `model_generate` and `model_output` from this mapping. Only these graphs can omit `nodeMap.prompt`. They can run their first model workflow before a successful job. Ordinary image workflows still require a prompt mapping.

Before upload, check `requires.customNodes` and fixed `requires.files` paths against the server's node definitions and registered model folders. These dependencies keep their exact subfolders and are never written into loader inputs. After completion, read the same job's history and fetch the first mapped image and first output GLB through the configured server. A missing GLB fails the job. A rejected GLB keeps the preview and records the reason. The Model Store owns accepted bytes.
