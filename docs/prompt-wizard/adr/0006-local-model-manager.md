# ADR 0006: Local model manager

Date: 2026-12-05.

Status: accepted. Lifts the postponement of local model work in ADR 0005 (decision 5). Code: `packages/prompt-wizard/server/localModels/`.

## Context

Image analysis with a paid agent costs subscription usage. Qwen4-35B-A3B gave five valid reports out of five on this project's contract with `llama-server` (llama.cpp). It did that on a 24 GB GPU, with no cost per report. Users should get it without downloading files by hand, running commands or trusting a URL. It must not slow Cozy down or take the GPU away from Cozy's own jobs.

## Decision

1. **Engine: `llama-server`, not Ollama.** Qwen4 ships as two GGUF files: the model and an 11.5 GB `per_layer_token_embd` split that must stay on the CPU (`-ot per_layer_token_embd=CPU`). Ollama does not load that split, and its own `qwen4:35b-a3b` (Q4_K_M, 37 GB) does not fit in 24 GB. `llama-server` speaks the OpenAI API, and `response_format: json_schema` holds the report contract. Ollama stays as it is for Qwen3.8; the manager does not touch it.
2. **Closed catalog** (`catalog.ts`). It holds two quantizations, IQ4_XS (default) and IQ3_S, and the llama.cpp `b13007` Windows x64 CUDA 12.4 engine. Each entry pins its repository, revision or release, and every file's size and SHA-256. URLs are built only from those values. There are no free URLs, and nothing outside the catalog is downloaded. The engram split is the same file in both quantizations, so it is stored once and hard-linked under the second name.
3. **Hardware check before download** (`hardware.ts`). The check needs:
   - Windows x64.
   - An NVIDIA GPU with 16 GB or more.
   - 32 GB of RAM or more.
   - Free disk of at least the missing bytes plus 2 GB.

   A card with 24 GB or more runs the model fully on the GPU. A 16–23 GB card always runs with MoE experts on the CPU, at 4–8 min per report; the screen says so before download. The manager picks IQ4_XS when it fits and IQ3_S otherwise, and it shows the reason.

4. **Safe download** (`download.ts`):
   - It starts only after a click in the manager's screen, never from MCP, an analysis or startup.
   - It uses HTTPS to `huggingface.co` and `github.com` only. Redirects may go only to their CDNs (`*.hf.co`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`); any other host stops the download.
   - It downloads one file at a time to `<name>.part` and uses `Range` to resume. A resume hashes the bytes already there first.
   - The SHA-256 is computed while the file downloads. The file is renamed atomically only when size and hash match the catalog; a mismatch deletes the partial file.
   - `installed.json` in the chosen folder records each verified file. Deleting an entry removes only files of that record inside that folder.
   - Files the user already has (a folder of GGUF files) are checked by size and SHA-256 and registered without copying.
5. **What is verified and what is not.** Cozy checks the SHA-256 of every model file and of both engine zips against the catalog. It does not verify the release's Sigstore (SLSA v1) attestation, because that would need a new dependency. The attestation is checked by hand once, when the catalog moves to a new build (`gh attestation verify <zip> --repo ggml-org/llama.cpp`), and the hash is then fixed in code.

   The engine is installed only from the two catalog zips. The manager lists them with Windows' `tar.exe`, rejects absolute or `..` paths, and extracts them to a staging folder. `llama-server --version` must report the build. A loose `llama-server.exe` cannot be checked against the catalog and is never registered.

6. **Process lifecycle** (`runtime.ts`):
   - `llama-server` starts with the first local analysis, never before.
   - It listens on `127.0.0.1` on a free port. A new API key is passed in the environment on each start, so it never appears on the command line.
   - One model runs at a time.
   - It sleeps after idle (`--sleep-idle-seconds`, 10 min by default). Sleep releases VRAM and RAM without ending the process, and the next analysis wakes it.
   - It stops on "Release GPU", when the module is turned off (the module's server closes, which also fixes V11) and when Cozy shuts down.
   - `engine.pid` records the process. At the next start a leftover process that matches it is stopped, so a hard stop of Cozy does not keep the model loaded.
   - If the process stops, the analysis fails with its own code (`local_engine_failed`). There is no automatic retry and no switch to another agent.
7. **Shared GPU.** Before the engine loads or wakes, the manager reads free VRAM (`nvidia-smi`) and Cozy's running ComfyUI jobs (read only). Without room, the analysis waits and says why. The user can cancel or choose "Analyze without waiting", which runs with experts on the CPU. The manager never stops a Cozy job to make room. It does not start when free RAM is below the measured process size (22 GB) plus 4 GB.
8. **Cost for Cozy.** The model runs in its own process. The manager lives in the Wizard's lazily loaded server, so a turned-off module loads none of it. There are no new dependencies: it uses Bun's `fetch`, `crypto` and `fs`, Windows' `tar.exe` and `nvidia-smi`.

## Consequences

A user with a 24 GB NVIDIA card gets free local analysis after one guided download of about 33 GB. Version 1 serves only Windows with CUDA; other systems see the entry as unavailable. Moving to a new llama.cpp build or model revision is a code change with a manual attestation check. While the model is awake, Cozy's ComfyUI jobs and the local engine take turns on the GPU; neither interrupts the other.
