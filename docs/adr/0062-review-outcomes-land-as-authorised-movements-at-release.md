# 0062 — A review's outcome lands as individually authorised Movements, applied at release

Status: accepted, 2026-11-14 (amends ADR 0015)

## Context

A Compensation Review decides pay changes and promotions for hundreds of Employment Relationships. ADR 0015 offers two containers: a Movement with its own Approval Case, and a Movement Batch that is applied all or none and returns to draft when one row is stale. Neither fits: hundreds of cases repeat one decision, and one termination or off-cycle raise would block everyone else. ADR 0015 also notifies the person of every applied Movement and shows it to them under the self rule, so applying at approval tells people their raise before their manager has spoken to them. ADR 0082 met the same problem for dismissals with an `authorized` Movement state.

## Decision

1. **The review owns planning; the `approvals` kernel owns only the final authority.** Planner sheets roll up through a planning hierarchy inside the review. The decision is one Approval Case per Decision Package: an immutable manifest of proposal revisions for one Legal Entity. Rows of anyone who would decide a package go to another package.
2. **Each approved row becomes one Movement in the `authorized` state**, created from the manifest with the package's resolved case as its authority; the engine opens no second route. A promotion with pay is one `job_change` carrying the Job, the base pay and the Pay Placement; a pay change alone is one `pay_change`.
3. **Rows are applied at release**: when the outcome is marked communicated, or on the review's release date. The pack review, required Acceptances and the stale check run then, per row. A stale or unaccepted row waits on a worklist and never holds the others. Keeping the approved absolute pay needs no new decision; a different amount or Job needs a one-row package.
4. **The Collective Adjustment stays a Movement Batch.** It has no discretion per person and its atomicity is wanted.

## Alternatives considered

- **One Movement Batch for the review.** All or none; one stale row returns three hundred to draft.
- **Movement drafts from the first day of planning, each with a case.** Calibration becomes hundreds of amendments that restart routes, and drafts appear in the people worklists.
- **Apply at approval and hold disclosure.** A second visibility rule on facts already applied; every reader of applied Movements would need to know about it.
- **A case per planner sheet.** The kernel cannot express "the next planner revises and submits upward" without restarting a route on every edit.

## Consequences

- The Movement engine accepts a resolved case of another area as authority for an exact payload, and reuses ADR 0082's `authorized` state and `applyAuthorized`.
- Between approval and release the outcome is decided but not a fact: payroll does not see it. The release date is capped (thirty days after approval by default) and checked against the effective date; a release after the effective date is a retroactive Movement with Period Impacts.
- A review closes only when every row is landed or excluded with a reason.

## Amended (2026-11-14)

The Collective Adjustment of point 4 is `pay`'s record, not compensation's (ADR 0170). The authority of a Decision Package is one registered authority kind of the Movement engine's single mechanism (ADR 0175).
