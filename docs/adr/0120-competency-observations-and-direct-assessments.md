# 0120 — Competency Observations never set a level; a line manager may assess directly (amends ADR 0103)

Status: accepted, 2026-11-14 (amends ADR 0103)

## Context

ADR 0103 gives the `competencies` area one source for an assessed level: the reviewing manager's released rating. Learning, career, mentoring and recruiting also produce facts about what a person can do (a completed training, a project, a self-declaration, a tag confirmed at hire), and a plant runs a versatility matrix of workstations whether or not it ever runs a review cycle. The product scope asks for evidence of evolution "without reducing a person to an isolated score".

## Decision

- A **Competency Observation** is an append-only record (person, competency version, source, reference, note, date) with the sources `self_declared`, `learning_completed`, `experience` and `selection`. It has no level and never changes the Competency Standing. Each source has one writer. Certifications held are read from `learning`, not copied. Assessment-instrument results are not a source (ADR 0133).
- `recordAssessments` accepts a second source, `direct`: the current line manager (or a holder of `huvela.competencies.assess` whose Grant covers the relationship) records a level with a required note, only for competencies of kind `knowledge` or `skill`, never about themself and never while a review of that relationship is being concluded. The person sees it at once and may respond. It is an assessment like any other (relationship-level, class `performance`), never enters a review's Computed Value, Result Document or Talent Matrix, and the standing shows its source.
- The team matrix is a view of the standing for current reports and knowledge or skill competencies. Columns carry coverage counts; rows carry no total, no sort by a sum and no ranked export. Nothing computes a number per person.
- `competencies.compare` answers the standing of a relationship against another Job's Competency Profile; callers never assemble it.

## Alternatives considered

- **A manager's out-of-cycle judgement as an Observation only**. The standing stays "not assessed" wherever no review cycle exists, so the matrix and every comparison with a target Job are empty for most plants.
- **Completing a training raises the level.** A player or an attendance list would rewrite a human judgement.
- **A stored current level beside the evidence.** History cannot be rebuilt, and two numbers disagree.
- **Unit and Position scopes for expected levels** (an earlier design). ADR 0103 dropped the unit scope on purpose; a plant-wide need is a Certification Requirement.

## Consequences

- ADR 0103's sentence "only the reviewing manager's released ratings ... become assessments" now reads "released ratings and direct assessments by the line manager for knowledge and skill competencies".
- A promotion condition or a career comparison may rest on a direct assessment; its source and date are always shown with it.
- Behavioural and values competencies stay review-only.
