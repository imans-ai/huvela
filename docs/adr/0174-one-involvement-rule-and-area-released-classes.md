# 0174 — One Involvement Rule, area-released classes and one `scopesOf`

Status: accepted, 2026-11-14 (amends ADR 0008, ADR 0071 and ADR 0104)

## Context

The `access` kernel has two derived rules, self and reporting line, with fixed class lists. ADR 0071 asked for a third (a hiring team reads the Candidacies it works on); ADR 0104 for a participation rule (reviewers, calibration participants); performance, goals and learning for classes that reach the person and the manager under conditions the area sets; recruiting, goals and climate for a read of the scopes an actor's Grants cover.

## Decision

- **One Involvement Rule**: `registerInvolvementRule({ id, subjectKind, roles: Record<role, DataClass[]>, capabilities, members(ctx, actorPersonId) → SQL })`, evaluated alone beside the two built rules, logged, never added to a Grant. Membership is dated and a result carries the role and the record. Subject kinds are not only relationships (an Opening, a Calibration Session). Performance's participation, goals' roles, learning's roles and the Hiring Team are registrations of it.
- **Area-released classes**: a capability may release named classes on the self rule and on the reporting-line rule, limited to a list held in kernel code (`performance` and `development` at first; never `talent`).
- **No self read through a Grant** is a flag of a class: `performance`, `talent`, `compensation_planning`.
- **`scopesOf(ctx, { capability })`** returns the Legal Entities and units of the actor's Grants for a capability. It covers Grants only.

## Alternatives considered

- **Two registries** (assignment and participation). The same shape twice, with logging and class projection free to drift.
- **A predicate evaluated in memory.** It pulls rows before deciding.

## Consequences

- `registerParticipationRule` is not built; ADR 0104's rule is an Involvement Rule registration.
- The list of released classes is code, not an Organization setting.
