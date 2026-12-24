# 0175 — One authority mechanism for Movements decided elsewhere

Status: accepted, 2026-11-14 (amends ADR 0015, ADR 0062, ADR 0082 and ADR 0125)

## Context

ADR 0082 introduced the `authorized` state for a termination approved on its own case and applied at the Communication. ADR 0062 creates Movements `authorized` from a Compensation Review's Decision Package, and ADR 0125 from a Promotion Nomination. Each describes "a resolved case authorises an exact payload".

## Decision

- The Movement engine gains `authorizeMovement(ctx, { payload, authority: { kind, ref } })`, `applyAuthorized`, `withdrawAuthorized` and the expiry of an unused authorisation.
- **Authority kinds** are registered from the composition root: `people.movement_case`, `compensation.decision_package`, `career.promotion_nomination`. A kind supplies a verifier: the Organization, the subject, a resolved and immutable revision, the Movement types it may authorise, that the authority is unused, and that it covers this payload.
- The covered payload is a hash of what was approved: Job, pay, placement and effective date for a pay or job change; the approved invariants (modality, reason, notice regime) for a termination, whose dates the pack derives at the Communication.
- `applyAuthorized` runs the pack review, required Acceptances and the stale check, per Movement and idempotently. One Movement has one authority; withdrawing one row of a package leaves the others.
- Two hooks are not authorities: `registerMovementReview(area, fn)` (an advisory review of a proposal) and `registerMovementGuard(type, fn)` (a precondition, such as the Offboarding Case reference of a termination).

## Alternatives considered

- **Three special cases in the engine.** A fourth at the next area.
- **External decisions draft ordinary Movements with their own route.** Two approvals of one decision.

## Consequences

- A new authority kind is a registration and an ADR of the area that adds it.
- A different amount, Job or modality needs a new authority.
