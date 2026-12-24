# 0164 — The People Budget is the headcount plan; workforce planning adds a bridge, not a second plan

Status: accepted, 2026-11-14

## Context

Headcount planning asks for plans by unit and period, plan against actual, open requisitions as committed demand, scenarios. The compensation area had already settled a People Budget per fiscal year with immutable approved versions, scenarios as drafts and lines that may carry planned FTE, a Job and a Position, noting that these "carry the headcount plan without a second planning product". Positions are optional and off by default (ADR 0017), so they cannot be the plan. A separate planning area had been designed before the budget was; with the budget in place that would have meant two approved plans and a screen to reconcile them.

## Decision

- There is no Headcount Plan entity and no planning area. The approved People Budget version is the plan; its scenarios are the planning scenarios; its Approval Route is the plan's approval.
- `insights` adds the **Workforce Bridge**, a read: per plan key and month end, in FTE, `plan − actual − arriving − committed = open to hire`, each item in exactly one bucket. Actual is the spine; arriving is confirmed future starts minus applied future exits; committed is unconsumed authorised or reserved Slots of kind `new`, and a replacement Slot only once the replaced person's exit is applied. Confidential Openings and undisclosed decisions are excluded for everyone.
- Recruiting may ask `planCapacity` (a port it declares, wired in composition) and gets `within | exceeds | no_plan | unavailable`; a recruiting setting `plan_enforcement: off | warn | require` decides whether `exceeds` adds a route fact. `no_plan` and `unavailable` never block. The check is advice re-run at approval, not a reservation.
- With Positions on, creating planned Positions for a gap is an explicit action.
- This requires of the People Budget: lines with planned FTE and no amount; planned FTE defined as the line's month-end stock; one key axis per version and a Legal Entity on each line; a read and an edit of the plan without amounts under capabilities that need no pay class.

## Alternatives considered

- **A separate Headcount Plan with its own versions and approval.** Two approved numbers that will disagree.
- **Positions as the plan.** Most Organizations run without Positions.
- **Auto-creating requisitions from an approved plan.** Turns a plan into hiring workflow nobody submitted.
- **A hard capacity reservation.** Needs transactional coupling between recruiting and the budget for a guarantee approvers do not expect.

## Consequences

- An Organization that does not budget in Huvela can still plan headcount, through FTE-only lines.
- A planner without pay access needs the amount-free capabilities; without them the bridge is visible only to budget readers.
- A Headcount Plan independent of the budget is deferred until an Organization needs one approved apart from its budget.
