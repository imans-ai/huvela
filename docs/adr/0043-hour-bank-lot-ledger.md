# 0043 — The hour bank is a ledger of lots posted at closing

Status: accepted, 2026-11-14

An hour bank lets overtime be compensated with time off instead of pay, inside a window that depends on the kind of agreement (in Brazil: the same month, six months by individual written agreement, a year by collective agreement). Hours not compensated in time must be paid with the premium due; a negative balance may not simply be deducted. The products reviewed keep a balance per rule: one "write-off" zeroes it and hides the history, another only warns at expiry.

An **Hour Bank Plan** (per Legal Entity, immutable versions) holds the modality, window, what feeds the bank, factor and limits. Enrolment is part of the Working-time Arrangement, so a relationship has one plan at a time and the basis (an Acceptance or a Collective Agreement clause) is dated with it. Whether overtime goes to the bank or to pay is decided by the plan when the day is classified, never per occurrence.

The bank is an immutable ledger: each credit is a **lot** with the date it was earned, its expiry and the premium resolved on that date; debits, payouts at expiry, settlements, manual entries, opening balances and reversals are entries; a debit consumes lots first-expiring-first through allocation rows. The balance is always a sum. **Entries are posted only when a Time Sheet closes.** While it is open, the position is posted entries plus reservations plus a labelled projection from current results. Approved time off in lieu (a time-off request) holds a reservation; a lot past its expiry accepts no allocation and its remainder is paid at the closing of the period that contains the expiry date.

## Considered options

- **A stored balance per person.** Cannot explain itself, cannot expire lot by lot, and invites the write-off that hides history.
- **Posting entries as each day is calculated.** Every recomputation of an open day would reverse and repost, and allocations would be rewritten in the past.
- **A choice per occurrence by the worker or the manager.** Lets hours an agreement requires to be banked be paid, or the reverse, after the fact.
- **Expiry posted by a timed job, apart from closing.** Two posting paths for one ledger.

## Consequences

- A projection can change after a recomputation; a reservation left uncovered is a finding, not a cancelled absence.
- A plan change never rewrites existing lots.
- Reopening a Time Sheet reverses and reposts its entries; nothing is deleted.
