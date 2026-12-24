# 0051 — Pay facts belong to a `pay` area below payroll, benefits and compensation

Status: accepted, 2026-11-14

ADR 0015 left base pay to be registered "by compensation" through the fact-group registry. Payroll needs base pay where the compensation area is never used; benefits needs it for contributions; compensation needs to read it and to propose `pay_change` Movements; obligations need it for admission and contract-change facts. If base pay lived in payroll, compensation and benefits would depend on the payroll cycle to read a salary; if it lived in compensation, the monthly cycle would depend on an area that changes on a merit-cycle cadence.

There are four areas, layered above `people`: `pay` < `benefits` < `payroll` < `obligations`. `pay` owns the durable pay facts: the fact group `base_pay` (amount in the Legal Entity's currency, Pay Unit, Pay Schedule; absolute values; written only by Movements and Import Runs; a floor below the resolved minimum fails validation unless a floor exception was recorded by someone else), the Pay Element catalogue with a Pay Element Classification per Legal Entity versioned from a Pay Period and approved by a person, Recurring Pay Elements, Deduction Authorisations, Payment Accounts and Destinations, Tax Profiles, Pay Declarations, Employer Pay Settings and Tax Allocations. Compensation sits above `pay` and beside `benefits`.

A Recurring Pay Element is one record with its own Timeline, so that a Period Lock pins it, and two writers chosen by the Pay Element: contractual earnings change through Movements (a second fact group, `pay.recurring`); operational lines (court orders, union contributions, loan instalments, benefit contributions) change through `pay` commands with a decision reference, because they are not career events. Every deduction references a Deduction Authorisation, the recorded legal basis of the deduction; without one the line cannot be handed over. Values come only from four closed Calculation Kinds; there is no expression language.

Lower areas never register themselves with higher ones: they expose reads, and the composition root adapts them into the Input Source and obligation-producer registries. The boundary lint enforces the order.

## Considered options

- **Base pay in compensation.** Payroll would not exist without the compensation area, and a salary correction would be a compensation-cycle concern.
- **One `payroll` area holding pay facts and benefits.** Everything that reads a salary would import the cycle; provider instructions would be frozen inside a run.
- **Recurring elements only through Movements.** Court orders and loan instalments would fill the career history and give HR approval over what HR does not decide.
- **A new Movement type for pay instructions.** A Timeline does not require a Movement origin; the type would exist only to manufacture one.
- **Customer formulas for pay elements.** Rejected: a stored formula cannot be pinned, reviewed or explained.

## Consequences

- `people` gains a reason class `collective_adjustment` and lets a fact group write several rows in one `apply`.
- A new sensitive Data Class, `payroll_restricted`, covers court orders, Payees and loan contracts; the element line itself is `payroll_financial` and base pay is `compensation`.
- The relationship's Tax Allocation is resolved by `pay` from the Establishment's default and an optional override; nothing is stored in the work setting's pack data.
- If compensation decides to own base pay, the fact group moves with its table and this ADR is superseded; the registry keeps every reader unchanged.
