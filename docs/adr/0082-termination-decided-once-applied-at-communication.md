# 0082 — A termination is decided once, and an employer's dismissal is applied when the person is told

Status: accepted, 2026-11-14 (amends ADR 0015)

## Context

An Offboarding Case plans an ending; the `termination` Movement in `people` is the dated fact. Two approvals (one for "may we dismiss", one for the Movement) would diverge. But ADR 0015 applies a Movement when its Approval Case resolves, and an applied Movement notifies the person and publishes `people.movement.applied.v1`, which other areas react to. For a dismissal that would tell the person, IT and payroll before anyone has spoken to them. Notice also runs from the day the person is told, so the dates are not final at approval.

## Decision

- The Offboarding Case has no Request Type. It drafts and submits the `termination` Movement through `people`, and that Movement's Approval Case is the only decision. A resignation is acknowledged, not approved: its single HR stage verifies facts and cannot refuse the worker's declaration.
- For an employer-initiated ending the approved Movement becomes **`authorized`**, a new state between `pending` and `applied`. `people` applies it when the Offboarding Case records the Communication, and only then notifies the person and publishes the event. An authorization not used within a configured period returns to HR; it can be withdrawn with a reason. Modality, reason and notice regime are what the approval covers; the dates that follow from the day of the Communication are computed by the pack then, and a change of modality or regime restarts the route.
- Until the Communication the case is **undisclosed**: visible only to its audited Need-to-know List, its Journey stays `proposed`, approvers see a neutral title, and nothing about the person changes in the directory or team views.
- The notice facts belong to the Offboarding Case as immutable Notice Record revisions; the same command that records them writes the Movement's last day, so the two cannot drift. Payroll reads the Notice Record.

## Alternatives considered

- **A Request Type on the case, then a second approval or an unapproved Movement.** Two decisions, or a Movement applied outside ADR 0015.
- **Apply at approval and suppress the notification.** Every consumer of `applied.v1` would need to know about disclosure.
- **Make the last approval stage wait for the Communication.** The approver would decide after the fact they are supposed to authorize.

## Consequences

- `people` gains the `authorized` state, `applyAuthorized` and `withdrawAuthorized`, and a guard registry so that a `termination` submitted outside a group transfer, an import or a Correction must come from an Offboarding Case with a current Dismissal Assessment.
- A back-dated Communication is recorded with its real instant and raises Period Impacts like any past-dated Movement.

## Amended (2026-11-14)

The `authorized` state, `applyAuthorized` and `withdrawAuthorized` are the Movement engine's single authority mechanism; a termination's authority kind is `people.movement_case` and covers the approved invariants, the dates being derived at the Communication. The Offboarding Case reference is a registered Movement guard (ADR 0175).
