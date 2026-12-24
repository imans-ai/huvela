# 0044 — Closing per Time Sheet; Period Locks watch streams that are not Timelines

Status: accepted, 2026-11-14

Time is closed in periods so that payroll and statements stand on something that no longer moves. ADR 0006 gave the `periods` kernel Period Locks that pin Timeline rows and raise a Period Impact when a pinned Timeline is written inside a locked interval. Most of what a closed time period used is not a Timeline: punches, treatments, published rosters, approved absences, holidays, resolved rules. The commonest late fact, an offline punch that arrives after closing, would pass unnoticed. A lock also has no scope, and time must close and reopen per person (a termination, one corrected statement).

The unit of closing is the **Time Sheet**: one Employment Relationship in one Time Period, with versions. Closing a sheet freezes its results, posts the hour bank, stores the Time Statement as a Document, adds it to the payroll hand-off and takes one Period Lock for that sheet version. The worker's acknowledgement is never a condition of closing, and silence never acknowledges.

The `periods` kernel gains **watched streams**. A module declares a stream; a lock lists the streams and subjects it watches beside its Timeline pins; any module that writes a fact of a stream calls `periods.reportWrite({ stream, subject, from, to, cause })` in the transaction of the write, and the kernel raises a Period Impact on every lock watching that stream and subject over an overlapping interval. `timeclock` reports each punch and still knows nothing of `worktime`.

An impact that changes marks or absences is resolved by reopening that Time Sheet: new versions of results, statement, files and hand-off, the earlier ones kept. An impact that changes only quantities may become a **Carried Difference** on the next open sheet. Reopening time never reopens payroll by itself.

## Considered options

- **One lock per period and Legal Entity.** Cannot reopen one person, and a termination could not close ahead of the cycle.
- **`worktime` keeps its own closed-day check.** `timeclock` would have to ask `worktime`, reversing the dependency of ADR 0041, or late punches would go unnoticed.
- **Impacts raised from outbox events.** An event can be lost or arrive after another close; the report must be in the writer's transaction.
- **Always reopen, or always carry forward.** Carrying a changed mark forward leaves a closed statement that contradicts the record; reopening for a retroactive premium rewrites history that was correct when closed.

## Consequences

- There are as many locks as closed Time Sheets; `reportWrite` must find them by index on stream, subject and interval.
- Every module that owns a fact time depends on (time off, calendar, rules, rosters) must report its writes.
- A closed statement and its files may have several versions; each names what it covers.
