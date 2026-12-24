# 0009 — One questionnaire engine with structural anonymity; custom fields are separate

Status: accepted, 2026-11-14

## Context

Performance reviews, climate and pulse surveys, eNPS, behavioural assessments, exit interviews, onboarding forms and recruiting scorecards all ask questions and store answers. HR suites usually build one form model per module and each gets versioning and anonymity wrong: an "anonymise" flag that keeps the respondent link, or results shown for small groups with no check on combined filters. A promise of anonymity broken once cannot be repaired for the answers already stored.

## Decision

One kernel module, `questionnaire`, owns the mechanics; areas own the meaning.

- A **Questionnaire** has immutable published versions with stable question and option ids. The definition is one validated JSON document per version, plus a derived item index for SQL. After publication, options can be hidden, never deleted or retyped. A response pins its version.
- Answers are one row per answer, so aggregation runs in SQL.
- Scoring is a closed set of primitives (scale mapping, weighted sum, eNPS). No stored formulas.
- **Identity mode is fixed when a collection opens** and cannot be changed after the first response:
  - `identified`: the response carries the respondent.
  - `confidential`: the respondent is stored; areas only receive aggregates unless a declared rule releases individual results.
  - `anonymous`: the response has no respondent column, a random (not time-ordered) id, a date coarsened to the day, no IP or user agent. Participation ("who has answered") is a separate record with no key to the response.
- Results of anonymous collections are available only through the engine's aggregate interface, which enforces the minimum group size (default 5, an Organization may raise it, never below 3) on the final filtered cell and applies complementary suppression. Free-text items are excluded from grouped breakdowns.
- The engine never knows cycles, reviewers, eligibility, organisational structure, visibility rules or what a score means. Those belong to the consuming area (the performance and climate areas).

**Custom Fields are not questionnaire answers.** They are attributes of registered entities, handled by the `custom-fields` kernel: typed definitions with a required Data Class, values in a typed value table, optional effective dating through the Timeline module, archive instead of delete.

## Alternatives considered

- **Separate implementations per area sharing only UI widgets.** Repeats the two things that are hardest to get right, version pinning and anonymity.
- **One engine that is also the custom-field system.** Ties an employee attribute with history and access classes to survey locking rules.
- **Anonymity enforced by each consuming area.** One forgotten check breaks the promise.

## Consequences

- An area that wants raw rows of an anonymous collection cannot have them; that is the point.
- Anonymous answers cannot be exported or erased per person, because they cannot be found per person; the privacy notice of a collection must say that participation is recorded separately.

## Amended (2026-11-14)

An anonymous Collection declares a protocol, `survey` or `rater_group`, each with its own minimum; suppression is implemented only in the `disclosure` kernel, which the engine calls (ADR 0171, with ADR 0063 and ADR 0130).
