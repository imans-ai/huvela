# 0060 — The level lives on the Job; the grade lives in compensation; both are optional

Status: accepted, 2026-11-14

## Context

ADR 0016 left job families and levels as two empty references on the Job version. Compensation needs a place for "how senior is this work" and for "which salary range applies". Enterprise suites put a level and a grade on the job profile; other products level the person inside a broad job. In Brazil the legal object is the cargo: its title and CBO code travel in every eSocial event, a promotion is a change of cargo, CLT art. 461 compares the function, and plans usually list "Analista Júnior, Pleno, Sênior" as distinct cargos. Most first customers have fifteen job titles and no levels at all.

## Decision

1. **A Job is the levelled job.** The Job version points at one Job Family and one Job Level at most, both entities of the `org` area. A promotion is a `job_change` Movement to another Job. Nothing on the person overrides the level; the only per-person refinement is a Step inside a Pay Range, held in compensation's Pay Placement fact group.
2. **A level carries a Career Track** from a closed list (`individual_contributor`, `management`, `executive`), a rank inside the track and an optional comparable rank across tracks that is display only.
3. **The Pay Grade is compensation's**, with a dated Job Grade Mapping (optionally per Legal Entity) that carries job-evaluation evidence. Ranges attach to grades inside a Pay Structure. The `org` area knows nothing about grades or pay.
4. **All of it is optional.** Without families, levels, grades or ranges, the rest of compensation works and range features hide themselves; a missing range is "no range", never zero and never an error.

## Alternatives considered

- **The level as a fact on the Employment Relationship.** A second promotion path beside `job_change`, a level the eSocial event does not show, and the job title synthesised from two places.
- **Both, with a per-person override.** The Job's level and the person's level can disagree inside one Movement.
- **Ranges on the level, with no grade.** Two Jobs of the same rank in different markets would share a range, and every re-pricing would be a change to the organisation's structure.
- **Ranges on each Job.** Ranges multiply with Jobs and an across-the-board revision becomes a row-by-row edit; the "one grade per Job" shortcut gives small employers the same result.
- **Families, levels and grades all in compensation.** Recruiting, performance, career and analytics would import compensation to read a level, and `org` would hold ids it cannot validate.

## Consequences

- An organisation with ladders has one Job per family and level in use; a ladder generator and the Jobs import sheet carry that cost.
- Changing the level of a Job that has holders is a catalogue edit that shows who is affected; it is never a promotion.
- Changing a Job Grade Mapping changes comparisons and worklists, never contractual pay.
- The assignment's Job governs the grade; a Function is paid through a pay element and does not move the person to another range.
