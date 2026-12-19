# ADR 0024: Host analysis jobs

Accepted 2026-12-19. Amends [ADR 0016](0016-code-extensions.md). Extension API 1.29.0.

## Decision

Keep the model runtime limited to the pinned local engine. An extension cannot run a command or select a URL. Studio runs analysis through a separate job intake because a text or JSON result has no image output to file. An interrupted run must never replay and spend again.

1. Require a UI, a server and the `analysis.run` permission. Only a trusted user action in Studio can call `host.analysis.authorize(event, input)`. Show the selected client and its cost before the action. Neither a tool nor a child process can issue a grant through IPC.
2. Studio validates and holds one request per extension for up to one minute. The request contains the task kind, client, instruction, JSON schema, up to two images and allowed model, effort and deadline options. It cannot supply credentials, launch options or consent to spend credits.
3. Send the returned id to the child. `ctx.analysis.run(id)` consumes the grant once in the same process. `ctx.analysis.cancel(id)` stops it. One job can run at a time. Studio keeps the slot until cleanup finishes. Disable, reload or child exit revokes access. A restart never restores pending work.
4. `ext.<id>.analysis_progress` carries only the job id and phase. The child receives a bounded JSON object or an error code. The extension validates its own output and decides what to save. Keep inputs, responses and account details out of logs and events.

## Clients

`ctx.analysis.list()` checks capabilities without inference. Detection alone does not imply sign-in. Claude Code requires a subscription. Codex uses Studio’s executable in read-only exec mode. OpenCode and registered ACP clients must negotiate image support and cannot use tools. Studio reads ACP registrations from its own data folder (`agents.json`). Ollama uses installed local vision models on loopback. Never pull a model, start Codex app-server or switch clients on failure.

ChatGPT accepts chat turns only. Check usage before each attempt. Exhausted accounts and the stop policy block credit use. An unknown state or the ask policy requires a new user action with the returned `confirmationId`. This authorizes only that turn. The use policy permits available credits. Only Studio can read account credentials.

## Consequences

Grants and results are transient. The caller must retry explicitly after interruption. Code extensions still run with user trust as described in ADR 0016. Browser checks limit accidental calls. They cannot isolate hostile code in the same page.
