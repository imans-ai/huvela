# 0042 — Time results are stored, derived and pinned, behind one pack classification port

Status: accepted, 2026-11-14

From punches and an arrangement the application must produce worked time, breaks, night hours, overtime by kind, deficits and inconsistencies, under rules that differ by country and collective agreement, for thousands of people a day, and it must be able to show years later what a closed period used. Brazilian rules cannot be expressed as parameters alone: tolerance is all-or-nothing, the night hour has 52 minutes and 30 seconds and extends past the night window, daily and weekly overtime must not count the same hour twice.

The calculation has fixed core stages (effective marks, attribution to an Operational Day, pairing, intervals, comparison with the Expected Day) and **one** Country Pack port, `worktime.classification`, implemented as a whole: precision, tolerance, tagging of night and day kinds, daily classification, period classification and protections. Rule Parameters feed it; the `generic` pack implements it from Company Policy values only.

The result is a stored **Day Result** per relationship and Operational Day: time slices with orthogonal tags, quantities in whole seconds split into partition kinds (every worked second counted once) and overlay kinds (never added to them), findings, a completeness state and a manifest pinning everything it used. Weekly and period quantities are a **Period Result**. Results are recomputed when an input changes, through durable dirty marks over a dependency window (the day, its neighbours, the week) and a scheduler job; a read of a dirty day computes without writing; a closed day is never recomputed. **Findings are derived from current results and never stored**; only a person's acknowledgement of a finding is stored, keyed by the finding and its cause. A punch is never rounded.

## Considered options

- **A core engine driven only by parameters.** Every country becomes configuration until the first rule that is an algorithm.
- **The whole calculation in the pack.** Every country rewrites pairing and intervals, and payroll has no common shape to trust.
- **A replaceable algorithm per stage.** Independent overrides combine into results nobody designed.
- **Compute at read time and store at closing.** Nothing stable for a lock to pin, and specialist lists become expensive.
- **Aggregates updated by delta.** Cannot be replayed when a rule changes retroactively, which is ordinary in Brazil.
- **Stored findings with their own lifecycle.** They drift from the results they describe.

## Consequences

- A day depends on its neighbours and its week: invalidation is a window, not a date.
- A rule or dataset change touches only open periods, in throttled batches; closed periods get Period Impacts (ADR 0044).
- A clause the scalar Rule Parameter catalogue cannot express leaves the day `needs_review` instead of guessing.
