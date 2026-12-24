# 0031 — Balances are Entitlement Lots and a ledger; statutory entitlement is a replayed pack regime

Status: accepted, 2026-11-14

## Context

A leave balance looks like a number, and the products that store it as one cannot explain a correction. The ones with a ledger or explicit grants still let a customer edit the rules into something illegal, and combining policy changes with manual adjustments corrects twice. Brazilian vacation is earned per twelve-month period counted from admission, reduced by unjustified absences in that period, lost and restarted by long leaves, and must be granted within the following twelve months: a deadline, not an expiry. Portugal counts working days per calendar year; the United Kingdom accrues on hours worked.

## Decision

- An **Entitlement Lot** is one grant: an earning period, the date it becomes available, a `use_by` deadline, an optional expiry, a unit and its provenance. A Brazilian acquisition period, a leave year, a carry-over and an imported opening balance are all lots.
- The **ledger** is append-only, signed entries against lots (grant, accrual, consumption, expiry, carry-over, adjustment, cash-out, reversal, regime adjustment, opening). The balance is derived. A pending request reserves and does not post; consumption posts when the Absence is written; a cancellation or an interruption appends reversals against the original lots.
- A **Leave Policy** is a customer rule: immutable versions built from a closed set of methods (front-loaded per cycle, periodic accrual, per hours worked, manual; anchor, proration, seniority tiers, carry-over, negative limit, waiting period). No expressions. Generated entries carry an idempotency key; a new version applies to the open cycle only; a manual adjustment is never regenerated.
- An **Entitlement Regime** is a statutory rule implemented by a Country Pack as a pure function of the relationship's facts. The area replays it in full per relationship on every relevant change and reconciles the result into lots and regime-adjustment entries. A customer cannot edit a regime; a Collective Agreement or a policy improves it through Rule Parameters (ADR 0005).

## Alternatives considered

- **A mutable counter.** Cannot explain or reverse.
- **A pure function with nothing stored.** Fits the statutory days, but adjustments, cash-outs and opening balances still need a ledger, and recomputing while also posting is the double correction.
- **Brazilian vacation as a preset customer policy.** A preset that can be edited will be edited into an illegal rule, and the reductions and restarts do not fit a closed method set.
- **Incremental regime bookkeeping.** A corrected leave moves every later period; a replay heals itself, deltas need hand-written repairs.
- **Reservations as ledger entries.** The ledger would record intentions next to facts.

## Consequences

- A lot of a regime is identified by its sequence, not its dates, so it keeps its identity when a correction moves the period.
- When a replay moves a period under a posted consumption, nothing is remapped silently: the lot waits for a person.
- Importing a worker needs the open periods and what was taken in them; without it the balance is unknown, never zero.
