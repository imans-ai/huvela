# 0015 — Movements and the fact-group registry

Status: accepted, 2026-11-14

## Context

ADR 0006 says a Movement is a dated decision that writes several Timelines in one transaction. A hire or a promotion must write facts owned by different areas (job and unit here, base pay in compensation, the schedule in time tracking) atomically, while those areas are designed and built later and depend on the people area, not the other way round. In some products a promotion overwrites the employee or a contract edit takes effect only at the start of the open payroll period, and none of those studied distinguishes cancelling a future change from correcting a past one.

## Decision

1. **Fact groups.** Each Timeline of an Employment Relationship is a fact group registered with the Movement engine in the `people` area: a code, a Data Class, `validate(before, proposed, context)`, `apply(tx, relationship, value, effectiveDate, movement)`, `read` and `preview`. `people` registers its own six: relationship status, contract terms, work setting, assignment, cost allocation, reporting line. Other areas register theirs (base pay, work schedule) in `composition/`; `people` never imports them. A fact group stays in the tables of the area that owns it.
2. **Movement types are a closed core list**; each declares the fact groups it must and may change: `hire`, `job_change`, `transfer`, `pay_change`, `reporting_change`, `contract_change`, `termination`, `reinstatement`. Promotion, lateral move and demotion are classes of the reason, which is a Catalog item the Organization may extend and the pack may map to official codes. There is no generic "data adjustment" type.
3. **Lifecycle.** `draft` → `pending` (Approval Case and the Acceptances the pack requires) → `applied` | `rejected` | `withdrawn`. Applying writes every Timeline row at once, future-dated when the effective date is in the future; nothing runs on the effective date. An applied future Movement can be `cancelled`; a past one is corrected by a Correction Movement that points to it and writes Corrections. Values are absolute, never deltas. A Movement records the rows it was based on and goes back to its author when they changed before it was applied. A retroactive Movement raises Period Impacts.
4. **The Country Pack reviews, it does not route.** `reviewMovement(proposal, context, date)` returns errors, warnings, required Acceptances, required documents and deadlines, and the dataset versions it used are pinned on the Movement.
5. **Batches.** A Movement Batch is one record with one Approval Case and one Movement per relationship, validated before submission and applied all or none. A Reorganization is a plan with an effective date holding unit operations and a batch, applied in one transaction. A transfer between Legal Entities is one command that applies a termination and a hire together.
6. **Not Movements**: corrections of typing mistakes, personal data changes, changes to units, jobs or unit heads, and rows created by an import (ADR 0018).

## Alternatives considered

- **`people` owns minimal pay and schedule slots.** Later areas would inherit or migrate a Timeline's history, and compensation data would sit in the people tables.
- **Direct calls from `people` into the compensation and time areas.** Creates a cycle between areas and makes the hire impossible to build before them.
- **One generic Movement whose type is derived from what changed.** Approval routes and pack rules need a stable key; a termination, a transfer and a reinstatement touch the same dates with different legal effects.
- **Writing the rows when the effective date arrives.** Needs an activation job that races payroll and fails silently when missed; ADR 0006 already makes current state a read.

## Consequences

- Areas that need a reaction on the effective date schedule their own due-work (ADR 0012) from the decision-time event and re-read the facts when it fires. The people area publishes no "took effect" event.
- Until compensation and time tracking register their fact groups, a hire carries no pay or schedule; the types already list them as required when registered.
- Approval of a batch needs a route that covers every relationship in it; a batch that no single route covers is split.

## Amended (2026-11-14)

The Context names base pay as compensation's fact; it is `pay`'s (ADR 0051). A Movement may be created `authorized` under an authority other than its own Approval Case through one mechanism with registered authority kinds; `registerMovementReview` and `registerMovementGuard` are the engine's two other hooks (ADR 0175).
