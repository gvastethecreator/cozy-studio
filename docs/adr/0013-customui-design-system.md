# ADR 0013: Adopt customUI as the Studio design system

## Status

Accepted (2026-12-07).

## Context

Studio uses Workbench roles and native or custom React primitives. Its design system must converge on customUI, the owner's React 19 catalog, without changing product behavior or replacing every component at once.

## Decision

Adopt customUI's standalone semantic tokens and Tailwind map first. Keep the existing appearance and accent preferences. Their values feed the customUI theme instead of a separate neutral palette. Existing components resolve their consumed Workbench and Create roles from customUI. Keep product layout, image viewing backgrounds and domain state separate from theme values.

Copy the token source from a fixed revision. This keeps Phase 1 independent of the registry's UI SDK and animation dependencies, until a real primitive needs them. The registry is the install path for later components. Do not install a duplicate theme or another primitive provider.

Migrate in reviewable phases. Remove each old role when its last caller moves to the new component. See [customUI migration](../design-system/customui-migration.md).

## Consequences

Studio can adopt the palette now with no component substitution. The two copied CSS files need an explicit upstream update review. The current components still have their existing anatomy and behavior; their full migration is not part of Phase 1. Prompt Wizard remains a separate module and is not in scope.
