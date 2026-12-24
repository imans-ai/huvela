# 0162 — Retained-restricted records keep counting in workforce statistics

Status: accepted, 2026-11-14 (amends ADR 0011; needs specialist validation before release)

## Context

ADR 0011 and the glossary put a retained-restricted record "out of search, analytics and automation". A relationship's record becomes retained-restricted 180 days after it ends Read literally, every exit would leave the numbers six months after it happened: a rolling twelve-month turnover would be understated by about half, and every recorded trend would change as people aged past the window. A stable token with a person's unit, Job and exact dates is still identifiable, so keeping per-person stubs for ever is not an answer either.

## Decision

- "Out of analytics" means out of person-level use: lists, drill-through, exploration by person, automation and alerts about a person.
- `people` registers a separate processing activity, **workforce statistics**: the coded coordinates of its Population Spine (Legal Entity, Establishment, unit, Job, kind, category, contract type, FTE, dates, separation class), class `employment`, treated as pseudonymised personal data, default basis legitimate interest with a recorded assessment.
- While the source record is retained-restricted, those rows count only in open-tier Metrics. They carry no Guarded or protected dimension, are joined to no sensitive Fact Source, and never appear at person grain.
- At disposal the spine rows are deleted with the record. No token or stub remains.
- History beyond disposal survives only in the **Workforce Baseline**: an immutable Analytics Result written at each month close with the open-tier catalogue Metrics at standard scopes, cells under five Persons rolled into their parent.
- An Organization may switch the activity off; coverage then reads "history truncated 180 days after exit". A data subject's objection removes their rows from new computations.

## Alternatives considered

- **Follow ADR 0011 literally and freeze monthly cells before restriction.** Keeps standard series but makes every other historical question unanswerable, and still needs the frozen cells to be justified; the Workforce Baseline adopts this mechanism for what outlives disposal.
- **Keep an unlinkable stub per person after disposal.** In a small Organization the coordinates identify the person; calling it anonymous would be false.
- **Exempt analytics from restriction entirely.** Lets retention become a pretext for routine use of former workers' data.

## Consequences

- Turnover, headcount history and retention cohorts are stable over time.
- The legal basis, the assessment and the anonymisation claim of the baseline must be confirmed by a privacy specialist; until then the switch defaults to the Organization's choice at first run.
- Former workers' protected and personal values are never used after their relationship ends.
