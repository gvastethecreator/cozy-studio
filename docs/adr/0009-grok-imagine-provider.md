# ADR 0009: Grok Imagine provider

## Status

Accepted

## Decision

Grok Imagine is an optional Generation Provider. ChatGPT HTTP is the recommended default; Codex app-server remains a separate optional route.

Use authenticated xAI HTTP when that path is ready. Use a preflight-approved Grok Build CLI when HTTP is unavailable or a known failure allows switching before generation. If an HTTP submission may have generated an image, put the job in `needs_review`. `XAI_API_KEY` in the backend environment is an HTTP credential. The CLI uses its own local sign-in.

Studio does not:

- create a Grok-specific Generation Task kind
- import an external agent skill at runtime
- delete or rewrite Grok-owned session data under `GROK_HOME`

Limits that callers must follow:

- One Persistent Job produces one image.
- CLI jobs use one fresh bounded headless session and an exact `image_gen` or `image_edit` allowlist. That session cannot use repository, shell, web, memory, planning, or subagent capabilities.
- CLI jobs accept at most 5 managed local source images. HTTP image edits accept at most 3.
- Supported aspect ratios are `auto`, `1:1`, `16:9`, `9:16`, `4:3`, and `3:4`.
- The CLI provider requires Grok Build 0.2.114 or later, below 2.0. Its executor uses the same binary as preflight. Grok Build 2.x requires verification of its native media contract before Studio can use it as a provider.
- Native video stays out of scope until a separate decision defines that lifecycle.
- Provider model and reasoning defaults stay in per-provider Studio Settings and contain no credentials.

## Consequences

- Provider id is `grok`.
- Tasks stay the existing image generation and image-edit kinds.
- Default can select this provider, with optional styles. Styled generations keep the core `styles` contract and use the same provider-independent workflow directives as the other image providers.
- Both paths save verified images to the registered output destination captured by each job, then register them in its workspace Library.
- Deterministic tests use fixture sessions. A real image smoke needs explicit consent for that run.
