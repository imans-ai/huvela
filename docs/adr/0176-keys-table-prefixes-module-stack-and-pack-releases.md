# 0176 — Keys, table prefixes, the module stack and pack releases

Status: accepted, 2026-11-14

## Context

About forty modules register keys (events, notification types, datasets, permissions), own tables and import one another. Without one rule for each, two modules pick names that collide, an import cycle appears, or a Country Pack changes under a calculation that pinned it.

## Decision

- **Keys.** Each registry checks its own grammar at boot. Where a registry is namespaced, the first segment is the module's folder name (`time-off`, `occupational-health`). Declarative registries (Rule Parameters, Request Types, notification types, Catalog kinds, questionnaire keys, privacy activities, Journey Action keys, device capabilities, origin kinds) take a snake_case second segment; events, due-work kinds and pack ports take camelCase segments without underscores, events ending in `.v1`; datasets and Home cards are kebab-case; subject kinds are global snake_case. Host Permissions are `huvela.<resource>.<action>` with underscores inside a resource.
- **Table prefixes.** The folder name with underscores, on every table; one short form, `ohealth_`. The first kernel modules keep the shorter names they were built with.
- **Module stack.** Kernel modules and areas are listed in one order in `scripts/eslint/huvela-layout.mjs`. A module imports only modules listed before it; to reach a later one it declares a port, which `server/composition/` wires. Lint enforces it.
- **Pack releases.** A calculation pins the pack's `release` and the version and hash of each dataset it used. Whoever lands a change to a pack on `main` raises its `release` once, and CI fails when a pack's files changed and its `release` did not. A branch never edits it, so branches do not conflict.
- **Agenda Family and Filing Family** are two vocabularies: the first groups Agenda Items for responsibility and source replacement, with the pack's codes; the second groups filing event types for "who files".

## Alternatives considered

- **One camelCase rule for every key.** Several registries accept only snake_case after the dot, because the key is also a column value or a translation key.
- **A computed pack release.** A hash nobody can read in a pin; datasets already carry their own version and hash.
- **Free imports between areas, with a cycle check.** A cycle check says that a cycle exists, not which side is wrong.

## Consequences

- Adding a module means listing it in the stack before it is written.
- An area that needs a later one pays with a port and a registration.
