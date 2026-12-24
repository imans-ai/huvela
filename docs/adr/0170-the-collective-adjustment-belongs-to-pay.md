# 0170 — The Collective Adjustment belongs to `pay`

Status: accepted, 2026-11-14 (amends ADR 0062)

## Context

The `pay` and `compensation` areas were designed in parallel and each had the readjustment a Collective Agreement imposes from its data-base: `pay` as a plan that rebuilds base pay interval by interval for a retroactive clause, `compensation` as a record with its own states and pack port. Base pay is `pay`'s fact group (ADR 0051), and `compensation` sits above `pay` in the stack, so `pay` cannot call it.

## Decision

- `pay` owns the Collective Adjustment: the record (`draft → previewed → pending → applied | withdrawn`), its rows (old amount, proposed amount, explanation, offsets, `resolved | needs_review | excluded`), the one pack port `pay.adjustment.planRows`, the rebuild of a retroactive clause and the `pay_change` Movement Batch, approved by an HR stage and a payroll approver stage.
- The reason is the one code `collective_adjustment`; the pack flag `compensable_at_data_base` on reasons is read by `pay`.
- A relationship that ended after the data-base gets a Period Impact and no Movement.
- `compensation` keeps no record and no port for it. It contributes the worklist of people left below a range minimum and its `reviewPayProposal` review of the batch rows, which warns and never blocks.

## Alternatives considered

- **`compensation` owns it.** A duty under the agreement would depend on an area an Organization may not use, and the retroactive rebuild would sit above the fact it rewrites.
- **Split by phase (compensation plans, pay applies).** Two authors of one Movement Batch and two computations of the same differences.

## Consequences

- ADR 0062 point 4 stands: the adjustment is a Movement Batch, all or none.
- The adjustment is built once, in `pay`; the glossary has one entry.
- A clause that refers to a pay range is answered by the pack port reading `rangeFor` through a port, not by a second plan.
