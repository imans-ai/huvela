# 0052 — A Payroll Run freezes one Input Set at approval; later changes get an explicit disposition

Status: accepted, 2026-11-14

A payroll period must stand on something that no longer moves, and what it stands on comes from many areas: pay facts, time, time off, benefits, people changes, typed entries. In the products reviewed, states can be skipped or reversed, contract changes are simply forbidden outside the open period, a closed slip is never reopened and only positive differences are carried, or a correction deletes and regenerates. None says what was sent, what came back and what changed in between.

A Payroll Run is a Pay Schedule, a Pay Period and a Run Kind, with revisions: `open → in_review → approved → handed_off → result_received → result_accepted → closed`. Publication of Pay Statements and payment evidence are independent facts, not states. A relationship belongs to one Pay Schedule on a date, hence to one run of each population kind per period; vacation and termination are Individual Runs created by the triggering fact.

Inputs are pulled, never pushed: each Input Source returns typed Input Facts together with the Timeline readings it used and a revision; a per-Legal-Entity Input Mapping turns facts into Input Lines on Pay Elements, so that no other area knows the catalogue. Submission freezes a candidate Input Set and opens an Approval Case that excludes everyone who prepared the revision. The approval effect re-reads every revision and reading; if anything moved the case is voided, otherwise one transaction stores the Input Set, takes one Period Lock over its readings and watched streams (ADR 0044) and fixes the identity of the Hand-off Package, which is always a full snapshot with a section of changes since the previous one.

A change that reaches a run after approval is a Late Input: a Period Impact on the lock or a source revision that no longer matches. It is never applied silently and never carried forward automatically. A payroll holder gives it a disposition: no effect, a revised package, a new Result Version requested, a Difference Line on the next open run naming the period of origin, a Supplementary Run, or a reopen behind its own Permission. Huvela fills the amount of a Difference Line only for a base pay difference; anything else goes to the processor as a notice without amount.

## Considered options

- **Lock at close.** The processor would work from a moving target and nothing would say which facts it was given.
- **Sources push lines through events.** Payroll becomes a replica that drifts from the closed time sheet; an event can be lost or arrive after the freeze.
- **Sources name Pay Elements.** Catalogue and processor knowledge leaks into time tracking and time off.
- **Always reopen, or always carry forward.** Reopening after publication destroys what the worker already read; carrying forward by default hides underpayment that must be settled sooner.
- **Free population partitions inside a schedule.** People are paid twice or not at all; the invariant is cheap on schedules.

## Consequences

- Every source must return readings and report its non-Timeline writes; payroll rechecks revisions at dispatch, at result acceptance and whenever a run is opened.
- The approvals kernel needs a hook for area-supplied exclusions; a run case has the run as subject and no member relationships.
- Results are immutable Result Versions; a replacement never changes a published statement, it supersedes it.
- Reopening a run in Huvela never claims that a statutory period was reopened; that is a Filing Requirement of its own.
