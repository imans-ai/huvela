# 0075 — An accepted offer is handed over through a synchronous port, in the accepting transaction

Status: accepted, 2026-11-14

An accepted offer must become a draft Employment Relationship and start pre-admission with nothing retyped. Existing products copy candidate fields into a new employee record or hire through a sequence of writes with no transaction. Recruiting, the people area and pre-admission are separate areas, and ADR 0010 lets areas talk by direct call or through the outbox.

Accepting an offer calls the port `recruiting.handover.start` inside the accepting command's transaction. The admission area implements it; when no admission area is registered, a default adapter calls the people area (a draft relationship for an external hire, a Movement or a transfer between Legal Entities for an internal candidate). The call is idempotent on the offer revision and returns the target, which the offer stores. The Slot's consumption, the Candidacy's `hired` outcome and the draft commit together or not at all.

The payload is an explicit list: the Person, the placement (Legal Entity, Establishment, unit, Job, Position, work setting, Cost Centre), kind, contract terms and start date, pay as a value of whichever pay fact group is registered, the offer letter and the CV as Documents, the requisition, Slot, Opening and Candidacy ids, the hiring manager as the expected line manager, and "eligibility verification required" for an affirmative hire. Evaluations, notes, Decisions, application answers and expected pay never cross.

`hired` means the offer was accepted, not that work began. When recruiting voids an accepted offer it calls the port's `cancel` in the same transaction; when pre-admission cancels the pre-hire, recruiting reacts to `people.relationship.cancelled.v1`, voids the offer, appends a transition, releases the Slot and tells the recruiter. Recording a past hire against an existing relationship (migration, the demo story) is the only other path to `hired`.

## Considered options

- **Publishing an event that pre-admission consumes.** Leaves a window, and retries, in which a Slot is consumed and a person is "hired" with no record anywhere else.
- **Recruiting calling `draftRelationship` itself.** Makes recruiting know the people area's shapes, drops the Documents and the provenance, and leaves pre-admission to infer intent from events.
- **Copying the candidate into an employee record.** There is no second record to copy: the candidate is already the Person (ADR 0014).

## Consequences

- The port's implementation must not make network calls: it runs inside the transaction.
- The reverse path is eventual, which is acceptable because the only shared quantity, the Slot, is released by recruiting alone.
- Changes after acceptance are split: operational ones belong to pre-admission, a change of pay, kind, Legal Entity or Job is a new offer revision and a new acceptance passed through the port.
