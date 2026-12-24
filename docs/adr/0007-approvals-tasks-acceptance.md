# 0007 — Approvals are a narrow kernel, not a workflow engine

Status: accepted, 2026-11-14

## Context

Time off, time adjustments, requisitions, salary changes, terminations, tickets and document requests all need routing, decisions and a trail; onboarding and offboarding need checklists. Existing products either repeat approval code in every module or grow a generic workflow whose configuration can switch off safety rules (a custom workflow that disables the self-approval block, an empty approval level that counts as approved). Dated delegation exists in none of those studied.

## Decision

Three kernel modules and one read model. Areas keep their own request entities, states, validation and the business effect of a decision.

- **`approvals`**. An area opens an **Approval Case** for a subject revision under an immutable **Approval Route** version, and applies the effect when the case resolves, in the same transaction. A route is ordered stages; inside a stage approvers act in parallel with a quorum (`all`, `any`, `n`). Approver rules come from a closed vocabulary: line manager at level n, unit head, holders of an Access Profile in scope, a named person. Conditions are closed operators over typed facts the area exports for its request type. No expressions, no graph, no generic request entity.
  - Approvers are resolved and stored when a stage activates; authority is checked again at decision time. A reporting-line or grant change re-resolves active steps, audited.
  - Case states: pending, returned, approved, rejected, withdrawn, expired, cancelled. A material amendment creates a new revision and restarts the route; earlier decisions stay as superseded.
  - A stage nobody can decide blocks and goes to the route's mandatory fallback holder. It never approves itself. Escalation adds people and never decides. Silence never decides.
  - Nobody decides their own request. The only exception is a recorded sole-authority decision when the fallback holder is the requester, never on a step a Country Pack requires.
  - A **Substitute** is a dated stand-in for an approver, stored here and audited.
  - A Country Pack may require steps; they are visible in the route and validated when the route is published.
- **`tasks`**. Versioned checklist templates; an instance freezes the template version, owners (same rule vocabulary plus process participants), deadlines (calendar rules relative to an anchor), required evidence and dependencies.
- **Acceptance** belongs to `documents` (ADR 0011), not to approvals: the subject's own declaration about an exact text (acknowledgement, written agreement, signature) is a different act from a decision by someone with authority. A route or a task may wait on an Acceptance.
- **Inbox**: one read model over pending approval steps, tasks and acceptances for the current person.

## Alternatives considered

- **Per-area flows sharing only conventions.** Approver resolution, delegation, self-approval and the trail drift apart.
- **One generic request engine with typed payloads.** Absorbs every area's lifecycle and becomes a shallow module that still cannot name domain states.
- **A customer-configurable workflow builder.** More than HR routes need, and the place where safety rules get configured away.

## Consequences

- Promoting this to a broader engine later is additive; the reverse would not be.
- Reminders, escalation and expiry depend on time-driven work (ADR 0012).
