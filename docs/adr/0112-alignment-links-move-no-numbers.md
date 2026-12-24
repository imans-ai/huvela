# 0112 — Alignment links move no numbers; the only numeric dependency is a goal-sourced Key Result

Status: accepted, 2026-11-14

Goals are connected by **Alignment Links**: `contributes_to` (to a Goal or one of its Key Results, at most one primary per goal, any number secondary) and `depends_on`. They are informational: creating, removing or changing a link never changes anyone's progress, target or dates, and there is no strict cascade in which a child's target is a share of its parent's. "Cascade" is only an assisted action that drafts child goals from a parent's Key Results.

A parent's number may depend on another goal in exactly one explicit way: a Key Result whose **source** is `goal` takes the capped progress of one named goal. That source must be owned by the Organization or a unit (never a person's goal), its audience must contain the parent's, and these dependencies form an acyclic graph checked on write.

We chose this over a per-goal "progress from contributing goals" mode and over automatic roll-up from children because an average of whoever aligned to a goal is rarely a meaningful business result, changes when membership changes, and turns personal performance into a company number by arithmetic. We chose it over purely informational links because a company objective whose result *is* a unit's goal needs an honest, explicit way to say so.

## Consequences

- The tree draws primary `contributes_to` links; the map draws all links by Organisational Unit. Neither implies that numbers roll up.
- A link may only be created to a goal the author can see; the target's accountable is notified and may remove it. No approval step.
- Narrowing the visibility of a goal that feeds a Key Result is refused until the binding is removed; cancelling it makes the Key Result `unknown` and raises a worklist row.
