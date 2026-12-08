# ADR 0004: Cozy filing and the provider list

Date: 2026-12-04.

Status: accepted. Calls now go straight to Cozy's services, not an HTTP gateway.

## Decision

A new image request files its output in the Cozy workspace `Prompt Wizard`, with tags `prompt-wizard` and `generated` and the collection `Prompt Wizard`. It does not send a Prompt Wizard id as Cozy's workspace id. Cozy returns the workspace id on the batch, and catalog reads use it.

`services/studio-api/providers.ts` is the provider list. Every provider Cozy reports as executable can be selected. `dry_run` is hidden from the picker. Google image generation uses the Google model configured in Cozy Studio Settings, including Nano Banana 3 and its model-specific output sizes and ratios. The request records that model so a retry cannot switch to a different configured model. Prompt Wizard does not collect provider credentials or offer a second model picker.

A saved request is never changed on retry. If Cozy rejects an old request, the recovery is a new request.

## Consequences

Generated images are easy to find in Cozy. Provider credentials never enter Prompt Wizard.
