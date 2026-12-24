# 0054 — One benefits administration model, entitlements frozen on use, no wallets

Status: accepted, 2026-11-14

The product scope splits benefits between "operational benefits" (eligibility, enrolment, changes, authorised deductions, dependants, movements) and "benefits and choices". A health plan can be both mandatory under a collective agreement and elective in its options, so a split by kind would give two enrolments for one plan. The deduction's legal basis lives in the adhesion, so a payroll-only bridge would have to reach into whoever owned the enrolment. Benefit credits are ordered from providers before the month starts, while contributions are deducted in that month's payroll; products that hold balances run a regulated ledger of stored value.

The `benefits` area owns the whole administration model: Benefit Plans with versions per Legal Entity and a pack regulatory profile where the law shapes them; eligibility as closed predicates that propose, plus dated Eligibility Exceptions, re-evaluated continuously into a worklist that never ends anything by itself; Enrolments whose terms are a Timeline, with typed Enrolment Changes, the worker's Acceptance as the evidence of the Deduction Authorisation, and the provider's confirmation tracked apart; Transport Declarations; Continuation Offers; Provider Instructions acknowledged one by one, Provider Files and imported Provider Invoices with variances. Values a collective clause makes mandatory are Rule Parameters the plan references, never amounts typed on the plan. The compensation area builds choice (budgets, points, total rewards) on this area's entry point (`offerFor`, `requestEnrolment`, `requestChange`, `entitlements`, `costOf`) and keeps no enrolment of its own.

A Benefit Entitlement is stored per Enrolment and period and frozen by each of its two uses: the provider order and the Payroll Run. A later discovery is an adjustment that names its period of origin, settled in the next order and the next run. Huvela holds no spendable balance, and stores no clinical, procedure or per-use data: provider charges enter as totals per person.

## Considered options

- **Statutory benefits here, elective ones in compensation.** Two enrolment models for the same plan, double deductions and missing coverage.
- **Only the payroll bridge here.** A shallow pass-through that separates the deduction from the adhesion that makes it lawful.
- **Entitlements computed on read.** A credit already ordered would be rewritten when a fare or a clause changes, and nobody could explain "the provider was paid 22 days, payroll deducted 20".
- **Wallets and balances.** A second source of truth the day the worker spends, and the obligations of a stored-value ledger.

## Consequences

- The benefits analyst needs no access to base pay: the transport cap is computed inside `pay` and returned as an amount and a verdict.
- Counting rules are a closed set with explicit exclusions; planned days are used at order time and actual days only adjust the next period.
- If the compensation area builds its own enrolment model, the two must be merged before either ships.
