# 0041 — The recorder and the treatment program are two areas; a punch is never edited

Status: accepted, 2026-11-14

Time tracking has two jobs with opposite natures. Recording must be narrow, stable and impossible to bend: what a worker recorded is evidence. Interpreting the record (schedules, rosters, adjustments, calculation, hour bank, closing) changes with every rule and every customer. The products reviewed mix them: managers edit punches, audit keeps ninety days without before and after values, a forgotten exit is closed automatically, a manual punch is deleted without a reason. Brazilian regulation draws the same line between the recorder (REP) and the treatment program (PTRP).

There are two areas with one direction. `timeclock` owns Recorders, Devices, the Recorder Journal (punches and the recorder's own events in one sequence), receipts, raw-file import and export, and capture policies. It reads no schedule, Rule Parameter or approval, and never imports `worktime`. `worktime` owns arrangements, rosters, treatment, results, the hour bank, closing, the statement and the payroll hand-off, and reads punches through `timeclock`'s entry point.

A punch is never edited or deleted, by anyone, through any path. A mark that was not recorded, a mark that should not count, and a deviation from the expected day are a **Treatment Request** with typed operations (`include`, `disregard`, `pair`) and **Justifications**, with their own approval, author and reason, kept beside the original. Which marks pair as entry and exit is a calculation, not a property of the punch. Work without punches is **Declared Time**. The worker sees every treatment and may open a **Contest**. Marks implied by a schedule (a pre-assigned break, exception-mode recording) are derived in the calculation and never stored as punches.

## Considered options

- **One area with operation groups.** Workable, but nothing would stop capture from consulting a schedule, and the part a registration covers would be "all of working time".
- **Three areas (records, calculation, rosters).** Expected time needs schedules and rosters together; splitting them adds a seam with no rule behind it.
- **Editable punches with an audit log.** What most products do, and what an inspector and a labour court distrust.

## Consequences

- `timeclock` learns nothing about closed periods: it reports each punch to the `periods` kernel, which raises the Period Impact (ADR 0044).
- "Outside planned hours" can never be a property of a punch; it is a finding of `worktime`.
- HR cannot "fix" a punch quickly: the shortest path is an inclusion with a reason, visible to the worker.
- User-facing routes hide the split (`/huvela/time/*`).

## Amended (2026-11-14)

Device enrolment, the device credential and the worker PIN move to the kernel module `devices`; `timeclock` keeps the binding of a Device to a Recorder, the Punch Policy and the journal event of a revocation (ADR 0173).
