# 0163 — Huvela makes no prediction and keeps no score about a person

Status: accepted, 2026-11-14

## Context

HR suites sell "flight risk" and "retention risk" per employee. LGPD art. 20 gives a right to review of decisions taken solely by automated processing, including profiling; a dismissal-risk score and a potential ranking are sources of relevant effects and indirect discrimination; the EU AI Act lists AI used for decisions on promotion or termination and for monitoring workers as high-risk. The product scope asks for indicators "sem descontextualizar indivíduos". ADR 0073, ADR 0102 and ADR 0113 already refuse automatic exclusion of candidates, action on ratings and person-level Indicators.

## Decision

- Huvela computes, stores, imports and displays no per-person score, probability, ranking or automated recommendation about a person's future behaviour, departure, performance or potential. No setting enables one.
- The Metric registry refuses a Metric, an Alert Rule or an export whose output grain is a Person or an Employment Relationship.
- An operational worklist row is allowed when it passes four tests: it is a recorded fact or a deadline computed from facts; its rule comes from law, contract or Organization policy, not from fitted parameters; it does not rank people against each other on a composite; it names its rule and the action it calls for. A transparent composite such as "tenure milestone and no pay change in N months" fails: it is a risk score without the statistics.
- Projections exist only for populations, by named simple methods, labelled as projections.
- A distribution of released ratings by Reviewing Manager is a description of recorded decisions and belongs to performance's calibration view; a leniency or severity index, label, ranking or stream about a manager is refused.

## Alternatives considered

- **An off-by-default rule-based attention list with recorded human review.** It would be switched on and used as a dismissal list; "reviewed by a person" does not change what the inference is.
- **A statistical score with explanation and a contestation flow.** Builds regulatory machinery for a use the product should not have, on samples too small to mean anything.

## Consequences

- Buyers who ask for a flight-risk feature will not find one.
- Every later area with a per-person list checks it against the four tests.
- Human-in-the-loop duties of art. 20 are not triggered by analytics, because analytics decides nothing about a person.
