# 0083 — Returns, hand-over and interviews never hold back pay, documents or the termination; no automatic deduction

Status: accepted, 2026-11-14

## Context

Some products pull unreturned assets into the final settlement, and "clearance" checklists become a way of withholding pay until a notebook comes back. In Brazil termination amounts and documents are due within ten days of the end whatever is pending, an equipment pendency is no ground to withhold or to deduct unilaterally, and an exit interview may not condition anything.

## Decision

- Every Journey Item is a Statutory Item or an Operational Item. Statutory Items come from the Country Pack with their deadlines. Equipment returns, Work Access removal, Work Hand-over, the Exit Conversation and anything else the Organization adds are Operational.
- An Operational Item cannot be a dependency of a Statutory Item, cannot appear in a completeness purpose, and cannot hold back a Movement, a payment or a document. The template validator enforces it.
- An Offboarding Case closes when its Statutory Items are done, not applicable or held outside Huvela with evidence. Operational Items still open survive the case in the queue of the area that owns them.
- `assets` never computes or applies a charge. A person may record a **Charge Referral** about an Asset Occurrence, with a reason and the worker's account of it; payroll decides.

## Consequences

- "Closed" does not mean "nothing left"; the screens say so.
- A late return becomes an Asset Occurrence after a grace period, which establishes no liability by itself.
