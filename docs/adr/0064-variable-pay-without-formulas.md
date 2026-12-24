# 0064 — Variable pay: closed calculation shapes, legal nature classified by a person

Status: accepted, 2026-11-14

## Context

Bonus, profit-sharing, commission and award programmes differ in every Organization, which is where products reach for a formula field. ADR 0005 forbids a stored formula language. In Brazil the same payment is profit sharing, a non-salary award or salary depending on how it was agreed and paid, with different charges, and a mislabelled one is re-characterised as salary. Transaction-level commission (crediting, splits, clawbacks) is a product of its own.

## Decision

1. **A Plan Version is data over a closed set of calculation shapes**: `target_x_curve` (a target, measures with weights, a payout table per measure applied before weighting, a cap, then proration), `pool_distribution` (a pool split equally, by pay, by target or by grade points), `flat_amount` and `imported_amount`. Eligibility and proration are closed predicates and rules. A new shape is a code change.
2. **Commission is imported amounts** per person and period, then reviewed, approved and delivered like any Award.
3. **The legal nature is a recorded classification**, not a label of the plan kind: `salary`, `non_salary_award`, `profit_sharing` or `unclassified`. The Country Pack names the natures, validates plan versions and award runs, and may require an instrument (Brazil: the PLR Instrument). A bonus is salary-natured unless a person with the classify capability records the evidence for another nature.
4. **Compensation decides and delivers; payroll pays.** An Award carries a pay-element class and a nature to a port payroll implements; taxes, reflexes and settlement are payroll's. Decision, delivery and settlement are three separate states.
5. **An individual target is an override row of the plan**, approved through its own route, not a fact group of the Employment Relationship.

## Alternatives considered

- **A formula or expression field per plan.** Untestable, and the place where a legal validation gets configured away.
- **A commission engine in the first release.** Delays profit sharing, which has a statutory shape, and needs a sales ledger Huvela does not hold.
- **Nature implied by plan kind.** A "bonus" that is a prêmio and one that is salary look the same; the difference is evidence a person must give.
- **Targets as a Movement fact group.** Places a target among the contract's Timelines before its nature is classified; adding it later is additive.

## Consequences

- A plan no shape can express is run outside Huvela and imported.
- Results are frozen by a run; a later correction is an adjustment Award, never an edit.
- The Brazil pack re-checks payment timing at delivery, including payments made outside Huvela that were entered as history.
