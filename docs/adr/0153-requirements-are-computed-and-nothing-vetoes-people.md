# 0153 — Occupational requirements are computed at read time, and the area never vetoes a personnel act

Status: accepted, 2026-11-14

## Context

"This person must hold X, valid, by date D" covers exams, trainings, protective equipment and instructions. Existing products store a list of dated rows per employee, which goes stale when a group, a protocol or an absence changes. The law makes some of these preconditions of work (an admission exam before starting, an exam before a change of risk, a valid training before work at height), which invites hard blocks on hiring and Movements; yet ADR 0034 and ADR 0083 hold that recording what happened is never blocked and that operational items never hold back statutory acts, and a Movement is recorded at the decision (ADR 0015).

## Decision

- `safety` owns **Requirement Rules** (subject predicates, a target, validity, extra triggers, a named source) and one result shape, the **Requirement Finding**. The matrix for a person is computed at read time; reminders are due work.
- Fulfilment has three owners: occupational health for exams (needs, intervals, exemptions, reuse), `learning` for Credentials and their holdings (safety names a Credential code and reads its status), `safety` for equipment issues and acknowledged instructions.
- An exam need is computed; an **Occupational Exam** row exists once someone acts, keyed so that the same occasion cannot be opened twice.
- The area contributes to gates others own and adds none of its own on `people`: completeness findings for Cleared to Start, `fitnessForReturn` for time off, Protection Findings for the Dismissal Assessment, a warning step in the Movement form.
- It refuses only in its own commands: issuing or renewing a Safety Authorization with unmet prerequisites, and confirming an assignment the pack prohibits.
- A missing or overdue requirement can be passed only by a recorded Exception with its own Permission, never on one's own relationship or reporting line. Nothing turns `unfit` or `unknown` into `fit`.
- A breach that happened stays recordable and visible as a finding.

## Alternatives considered

- **Materialised requirement rows.** Duplicates and stale rows on every change of protocol, group or absence.
- **One engine that also plans exams.** Exemptions and reuse depend on exam history, which `safety` must not read (ADR 0151).
- **Blocking a future change-of-risk Movement until the exam is done**. The block disappears once the date passes, exactly when the breach exists, and makes a personnel record depend on a clinic's calendar.

## Consequences

- A Movement may take effect with an exam missing; the consequence is a lasting finding and a suspended clearance, not a refused record.
- Callers read findings and clearances and never recombine exposure, exams and trainings themselves.
- Before the cutover of an import, needs are `unknown`.

## Amended (2026-11-14)

The training side of a requirement names a Certification code of `learning` (called a "Credential" above); `safety` holds no training record. A requirement that comes from `safety` cannot be exempted in `learning`.
