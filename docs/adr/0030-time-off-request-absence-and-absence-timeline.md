# 0030 — Time off: a request is not an absence, and one Absence Timeline per relationship

Status: accepted, 2026-11-14

## Context

Vacation, medical leaves, statutory absences and no-shows all say that a person is not working on some dates, and payroll, time tracking, the directory, approvals and statutory filings all need that fact. Existing products keep it inside the request, or as one row per day under a request, or as a note in the employee profile. Many absences are never requested; one occurrence changes treatment along the way (the employer pays the first days of a sickness, social security the rest, if it grants the benefit); and an absence recorded late falls inside periods other areas have already closed.

## Decision

One area, `time-off`, owns every kind of time away.

- A **Time Off Request** is the ask and its Approval Case. An **Absence** is the dated fact that a person is or will be away, made of immutable **Absence Segments**, one per stretch with the same treatment. Approving a request writes the Absences at once, future-dated (the pattern of ADR 0015); HR records Absences with no request; a change to an approved request is a separate amendment request.
- The **Absence Timeline** is one Timeline (ADR 0006) per Employment Relationship whose value on every date is present, away (with the segment) or partly away. Recording an Absence writes two Changes (away from the first day, present from the day after the last); shortening, extending and interrupting are Changes; a wrong record is a Correction.
- Every other area reads absences through the area's entry point and pins the Timeline readings in its own Period Lock. A retroactive absence, a corrected one and a re-treated segment therefore raise Period Impacts without any call from time off.
- No two whole-day segments of one relationship overlap. What a collision does is a Country Pack answer; the area offers one `interrupt` operation.

## Alternatives considered

- **A request whose later states are the absence.** Every reader would filter states, and unrequested absences would need a fake request.
- **One Timeline per Absence.** A Correction of a pinned absence is seen, but an absence that did not exist when a period closed is not: the owner pinned nothing.
- **Segments as a Timeline with gaps.** The `timeline` kernel holds one value per date from the first row; gaps would need a second kind of Timeline.
- **One row per day.** Lets one request fragment into unrelated states and multiplies rows for long leaves.
- **Separate areas for vacation and leaves.** The overlap invariant and the return of unused days would cross the boundary.

## Consequences

- A relationship gets its first Absence Timeline row ("present") when it is confirmed or imported; before it the reading is `unknown` (ADR 0018).
- Partial-day absences live in segments; the Timeline row for that date only says "partly away" with a revision, which is enough to raise an impact.
- Time off owns no Period Lock of its own at first release; it previews the locks a retroactive write touches, which needs a cross-owner read in the `periods` kernel.
