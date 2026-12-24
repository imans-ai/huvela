# 0111 — The Goal Plan is the unit of approval and weights; the definition is a Timeline with a Baseline

Status: accepted, 2026-11-14

## Context

Goal weights that must sum to 100% are a property of an owner's set of goals, not of one goal, and approving goals one by one lets the set through at 40% or 140% and floods the Inbox. Products that approve goals freeze them while an edit waits, or cannot be corrected without delete and recreate. A bonus plan negotiated under Brazilian profit-sharing rules must be able to prove what was agreed before the measurement period, and "a typing mistake in the target" is exactly how an agreed target gets rewritten.

## Decision

- **A Goal Plan** exists per owner (an Employment Relationship, an Organisational Unit or the Organization) and Goal Cycle. It holds the owner's goals and, when the cycle uses them, their weights.
- **Approval decides a plan version.** Approval is a cycle setting (`none`, `on_activation`, `on_activation_and_change`; default `none`). When it is on, one Approval Case (`goals.plan`) decides an immutable plan version; a later change produces a new version and amends the same case. The submitter never decides their own plan.
- **The definition is one fact group on the `timeline` kernel.** A definition row is a full snapshot: title, description, ambition, dates, weight and the Key Result lines. Before the cycle's plan lock date it is edited freely. After it every change is a **Goal Revision**: a Change or a Correction with an effective date and a mandatory reason, approved where the cycle says so. A Correction takes the same authorization as a Change. The goal stays active on its current definition while a revision waits.
- **The Baseline** is the definition row in force at the plan lock, or at activation for a goal added later (which is flagged). It is a stored reference, never recomputed: a later Correction is shown beside it, it does not replace it.
- **Assigned goals are acknowledged, not accepted.** A goal set by a manager asks its owner for an acknowledgement ("seen", never "agreed"); silence is not acknowledgement and blocks nothing; the owner may record a disagreement note that stays in the history.

## Alternatives considered

- **Approval per goal.** The weight rule becomes unenforceable and moving to plans later splits the case history.
- **Revisions as separate snapshot tables.** Rebuilds Change versus Correction, "as known at" and Period Lock pins that the Timeline kernel already gives.
- **A lighter path for Corrections.** Becomes the way to lower a target after the fact.
- **Acceptance of an assigned goal as a gate**. A manager may set a goal; requiring the owner's signature would turn every disagreement into a blocked plan. The disagreement note is the safeguard.

## Consequences

- `goals.resultsFor` returns the Baseline, the final definition, every revision with its reason and the date the Baseline was captured; the consumer decides whether that is sufficient evidence for its purpose.
- A goal added after the lock while weights are on is a plan revision, not a silent extra slice.
- Closed cycles pin definition rows through a Period Lock, so a late Correction raises a Period Impact instead of changing a result.
