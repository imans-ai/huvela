# 0171 — Two anonymous protocols in the questionnaire engine; suppression lives only in `disclosure`

Status: accepted, 2026-11-14 (amends ADR 0009, ADR 0063, ADR 0101 and ADR 0130)

## Context

ADR 0130 was written for surveys: a sealed buffer, one Release from a frozen plan, no admission status, bands below ten answers, an Organization minimum binding every Collection. ADR 0100 and ADR 0101 use the same engine for the anonymous raters of a 360 review: groups of three to eight people, a pooling rule fixed in code, exact sums for scoring, redaction of a comment by handle and reminders to raters who have not answered. Applied to those Collections, ADR 0130 would suppress almost every review; without it, a survey loses its guarantees. Separately, ADR 0063 moved the engine's suppression lattice to a kernel `disclosure`, ADR 0130 added a joint rule inside `questionnaire`, and ADR 0161 added rules to `disclosure`.

## Decision

- An anonymous Collection declares its **protocol** when opened, and the promise shown before answering names it.
  - `survey`: ADR 0130 as written.
  - `rater_group`: results only after the Collection closes; exact item sums and counts for the one cut the caller's fixed rule selects (each group at or above the minimum, else the pooled group, else nothing), never two cuts of the same answers; comments under random handles with no person key and not in admission order; whether an Admission answered is readable by the opening area and by HR, never with a link to a response; an answer is final and a rater who answered cannot be removed.
- **One minimum per family**, each a dated Organization setting that can only be raised above the code floor of 3: surveys (default 5) and rater groups (default 3, raisable per template). Changing one never changes the other. A caller may declare a higher minimum for its own Collections: the psychosocial assessment keeps ADR 0154's 10, which its own setting may lower to 5. There is no "confidential" level. One-level `showIf` is refused under `survey`.
- **`disclosure` is the only implementation of suppression**: the lattice and complementary suppression, the joint rule of ADR 0130, and the caller minimum, dominance and membership-change rules of ADR 0161. The questionnaire Release, `people.protectedAggregate`, compensation's aggregates and `analytics` call it. The sealed buffer, the Release Plan, the digest and admissions stay in `questionnaire`.

## Alternatives considered

- **One anonymous mode.** Either performance loses scoring and reminders, or surveys lose the sealed Release.
- **Performance stores rater answers itself.** A second anonymity mechanism outside the engine built for it (ADR 0009).
- **One Organization minimum.** An Organization that sets 7 for climate would silently empty every 360 review.
- **The joint rule kept inside `questionnaire`.** Two copies of suppression that drift.

## Consequences

- The psychosocial assessment (ADR 0154) and the onboarding and exit Series use `survey`.
- `aggregateCollection` serves identified Collections and `rater_group` only.
- A rater group of three is weaker than a survey cell of five, and the rater is told so before answering.
