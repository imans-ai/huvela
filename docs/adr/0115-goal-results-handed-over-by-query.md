# 0115 — Goal Results are handed over by query; consumers watch them through their own Period Locks

Status: accepted, 2026-11-14

## Context

Performance reviews and bonus plans both want a person's goals and results for a period. Some products couple goals to the appraisal so tightly that saving a goal recalculates someone's review score, or create review questions from objectives. The product scope asks when goals should influence review and pay; that is for the Organization and for those areas to decide, not for this one to assume.

## Decision

- The goals area knows neither reviews nor pay. It exposes two reads: `goals.resultsFor` (immutable, versioned **Goal Results**; final results of sealed cycles by default, provisional ones only when the caller asks) and `goals.briefFor` (the live view of a person's goals for a conversation, without assessments).
- A **Goal Result** is written when a goal closes and sealed when its cycle closes: Baseline and final definition, revisions and their reasons, the Readings used, raw and capped attainment with coverage, weight, ambition, outcome, both assessments, the owner's response and a `contested` flag, how it was closed, and the managers at activation and at close as facts. Reopening is per goal, needs a Grant-only capability and writes a new version; earlier versions stay.
- **No write-back.** A consumer keeps its own rating or payout keyed by Goal Result id and version.
- **Consumers protect themselves.** A consumer that relied on a result takes a Period Lock of its own that watches the `goals.result` stream for the subjects it used (the mechanism of ADR 0044). A reopened result, a Correction of a pinned definition or a late Reading inside a sealed window is reported to `periods` in the transaction of the write and raises a Period Impact on every watching lock. The goals area can ask only whether a result is watched, never by whom.
- **The contract of `resultsFor`** states that a result is an input to a human decision: a consumer that derives pay, promotion or a sanction records a human decider, shows the `contested` flag and offers a way to contest. An unmeasured or administratively closed goal has a `null` attainment that a consumer must not coerce to zero.

## Alternatives considered

- **A shared cycle kernel with reviews.** The two cycles differ in purpose, scope and phases.
- **Events carrying results.** A consumer would hold a copy with no way to learn it went stale.
- **A consumer registry inside goals**. `periods` already has watched streams; a second registry would duplicate it and teach this area who its consumers are.

## Consequences

- Goal closing, with `resultsFor` and the watched stream, must exist before compensation and performance build on goals.
- Watched streams (ADR 0044) and a `periods.isWatched` read are prerequisites in the `periods` kernel.
- Whether Baselines and Goal Results satisfy a negotiated profit-sharing instrument is the bonus plan's question.

## Amended (2026-11-14)

The two consumers' shapes are fixed: for a review, per goal `attainment: number | null`, `weight: number | null` and `final`; for variable pay, `{ ref, attainment: number | null, final }`. A null attainment stays null on the consumer's side; there are no shared goals.
