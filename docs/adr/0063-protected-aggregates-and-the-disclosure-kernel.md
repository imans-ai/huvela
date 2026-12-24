# 0063 — Protected attributes enter analysis only as sealed aggregates under one disclosure rule

Status: accepted, 2026-11-14 (amends ADR 0009)

## Context

Pay-equity analysis compares pay across sex, race and other protected attributes. The design of the people area promised that Voluntary Self-identification is individually readable only by the person and that no Grant opens it; Statutory Declarations are class `protected`. ADR 0009 put the minimum group size and complementary suppression inside the questionnaire engine, for anonymous collections only. An equity analyst holding `protected` would see each person's race and disability on the Person Record; a second copy of the suppression code would drift from the first; and a list of "underpaid women" discloses the attribute even without its column.

## Decision

1. **The suppression rules move to a kernel module, `disclosure`**: a minimum group size counted in distinct Persons, complementary suppression across every table released together, and a suppressed cell that is never shown as zero. The questionnaire engine, pay equity and people-cost aggregates all call it.
2. **The measure goes to the data.** `people.protectedAggregate` receives pay values and cohort keys per relationship, joins the protected records inside the `people` area, applies `disclosure` and returns only suppressed cells. The caller needs the equity capability and a Grant over the population with `compensation`; it never holds `protected` or reads a protected value. Each call is logged as an aggregate read with its purpose.
3. **A run stores no person-level protected value.** It stores suppressed cells, the pins and a hash of its population. Its dimensions are fixed by its definition; there are no free filters, and a new run whose population differs from an earlier one by fewer Persons than the minimum is refused.
4. **A comparison is shown only when each compared group meets the minimum** (default five, floor three).
5. **Lists of people are protected-blind.** An outlier list ranks people by distance from their cohort's median; no protected attribute is a column, a filter, a sort or a selection criterion.

## Alternatives considered

- **Give the analyst one Grant covering `protected` and `personal_identity`.** Opens person-level race and disability, and still cannot honour the self-only promise of Voluntary Self-identification.
- **Copy the suppression algorithm into compensation.** Two privacy implementations that diverge.
- **Regression-adjusted gaps in the first release.** Needs group sizes most Organizations never reach and produces coefficients that read as proof; stratified comparison is explainable.
- **Protected-derived flags on planner sheets.** A flag that appears only on one group discloses the group.

## Consequences

- `people` gains a purpose-bound aggregate entry point; adding a purpose is a code change, not a parameter.
- Small Organizations and small Legal Entities see mostly suppressed results; the screens say why.
- When consent for a voluntary dimension is withdrawn, the cells of that dimension are removed from stored runs.
- Internal figures are indicators for review; they never establish equal or unequal work, and the official Brazilian report is the ministry's document, never one Huvela generates.

## Amended (2026-11-14)

`disclosure` is the only implementation of suppression: it also holds the joint rule of ADR 0130 and the rules of ADR 0161, and the questionnaire Release calls it (ADR 0171). The equity Action Plan is an origin kind of the `action-plans` kernel (ADR 0172).
