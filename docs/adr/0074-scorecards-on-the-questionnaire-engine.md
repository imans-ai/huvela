# 0074 — Scorecards and application answers stay on the questionnaire engine, which gains three things

Status: accepted, 2026-11-14

ADR 0009 named recruiting scorecards as a use of the one questionnaire engine. As built, the engine cannot hold them: a Person is admitted to a Collection once, while an interviewer evaluates many candidates with one Interview Kit; every answer is classed `performance` and every participation `employment`, so a recruiter could not read a scorecard without a Grant that also opens review answers; and only the Respondent's own Host User may answer, while a candidate, whose application answers a recruiter types in, has none.

Interview Kits and application forms are questionnaire versions, and scorecards and application answers are responses in the engine. The engine changes in three ways, none specific to recruiting:

1. An admission and a response may carry an **about** subject, unique per Collection, Respondent and subject (a scorecard is about one evaluation of one Candidacy; a review will be about one reviewee).
2. A Collection declares the **Data Class** of its answers and participation when an area opens it.
3. An identified Collection accepts an answer **recorded on behalf of** its Respondent, with the means and the actor stored.

Recruiting keeps what is its own: the request (who evaluates whom by when), the draft, the rule that an evaluator sees the others' scorecards only after submitting their own, and the release of an evaluation round to the deciders. A submitted scorecard is immutable; a later remark is a note.

## Considered options

- **A Collection per Candidacy and kit, with no engine change.** Does not solve the fixed Data Class, which is the blocker under every option.
- **A recruiting-owned answer store, with the engine as the form definition only.** Avoids the kernel change and forks versioning, validation, scoring and immutability, which is what ADR 0009 was written to prevent. It is the fallback if the engine changes are refused.

## Consequences

- The evaluation slice of recruiting waits for the three engine changes.
- Performance reviews and surveys with their own class get the same about subject and Collection class.
- Independence between evaluators is the area's rule: the engine serves "responses about X" and recruiting decides who may see them yet.
