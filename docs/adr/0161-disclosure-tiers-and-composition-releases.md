# 0161 — Workforce analytics has three disclosure tiers; protected attributes appear only as Composition Releases

Status: accepted, 2026-11-14 (builds on ADR 0063; adds options to the `disclosure` kernel)

## Context

Unlike an anonymous survey, much workforce data is already readable row by row by the people who analyse it, so suppressing every small cell makes the product useless, while suppressing none lets an administrator learn one person's race from a breakdown, or an executive learn one salary from a unit of two. ADR 0063 created the `disclosure` kernel and made protected attributes reach analysis only through `people.protectedAggregate`. Leaks to close: combined filters, overlapping scopes (a unit against its parent), and time (this month against last month reveals the one person who joined).

## Decision

1. **Open tier.** Spine dimensions on Metrics over `employment` and `directory` facts are not suppressed: every row is inside the viewer's own reach, because every query is intersected with it.
2. **Sensitive tier.** Metrics over pay, cost, performance, recruitment, occupational health and health-related absence, and the **Guarded Dimensions** (sex as in documents, age band, both `personal_identity`). A reader whose single Grant covers the class row-level over the whole cell sees the value. Any other reader needs an **Aggregate Entitlement** (a Grant carrying the capability the Metric declares, over a population, without the row-level class) and gets: a minimum of five distinct Persons (an Organization may raise it), complementary suppression, and for money a dominance rule (largest contributor above 50% or two largest above 75%), medians only from twice the minimum, never a minimum or maximum, evaluation only at closed month ends, and a membership-change rule (a cell of fewer than twenty Persons is withheld when its contributors differ from the previous month end's by one to four). Guarded Dimensions never cross a pay, cost or performance Metric in the explorer.
3. **Protected tier.** Voluntary Self-identification, Statutory Declaration values and Quota Eligibility never enter the analytics engine. They appear only as **Composition Releases**, computed by closed purposes of `people.protectedAggregate` (`workforce_composition` at quarter ends, `workforce_flows` over closed fiscal years; exits only for statutory dimensions): one protected dimension by at most one open dimension from a closed list, standard scopes only, "declined" and "not asked" as categories, minimum five (raise only), parent and sibling scopes released together, a sealed ledger of each release's members inside `people`, no new release when the population changed by one to four Persons, changed cells suppressed otherwise. A release is the same for every reader, is never recomputed beside its stored form, and needs `huvela.insights.diversity.view` under a Grant covering its whole scope.
4. The `disclosure` kernel gains a caller minimum (only stricter than its floor), dominance and membership change, all off unless asked for, so questionnaire and equity behaviour are unchanged.
5. The product states what it does not guarantee: background knowledge, a database owner, outside data, the full linear-combination problem, a raise in an unchanged group, months further apart than one.

## Alternatives considered

- **One threshold on every cell for everyone.** Blanks the headcount of a three-person team for the HR partner who lists those three people.
- **Sex and age as protected dimensions.** A holder of `personal_identity` gains nothing from the suppression and loses ordinary gender headcount; the explorer rule and the equity purposes close the comparison with pay.
- **Protected values as an engine dimension guarded by the engine.** A second path into records ADR 0063 sealed.
- **Rounding or noise.** Breaks reconciliation with the counts HR holds and is weaker than suppression on a lattice.
- **Aggregates of pay only for holders of the row-level class.** Gives executives every salary in order to show them a total.

## Consequences

- Small Organizations see mostly suppressed protected and aggregate-only cells, and most quarters' Composition Releases stand unchanged; the screens say why.
- `access` must support Aggregate Entitlements; break-glass cannot carry them or the diversity capability.
- The rules are preliminary suppression, not a proof; a statistical disclosure review gates any wider protected breakdown.
- Compensation's cost page must apply the same options, or it would show what Insights hides.
