# 0034 — Statutory checks have fixed levels, reality is always recordable, and Formalities track what follows

Status: accepted, 2026-11-14

## Context

Brazilian vacation has many rules about scheduling (at most three periods with minimum lengths, forbidden start days, thirty days' notice, a deadline after which pay doubles) and acts that must follow (a written notice against receipt, payment two days before, a receipt, a filing). Products either block everything or offer a "flexible" switch that turns the law off. Blocking can make things worse: refusing to schedule overdue vacation only lengthens the delay, and an absence that already happened must be recorded whatever rule it broke.

## Decision

- Every statutory check a Country Pack performs has one level fixed in pack code: `error` (cannot proceed), `exception` (a holder of `huvela.time_off.override` proceeds with a recorded reason, optional evidence and, where the law makes it the worker's choice, the worker's Acceptance), `warning`, and `needs_review` when a fact the rule needs is unknown. There is no Organization switch that changes a level.
- Checks apply to scheduling. Recording what actually happened is never blocked by a check, a Blackout Period or a deadline; it is routed to someone allowed to record it, and what it broke stays visible.
- An **Absence Formality** is a step an Absence or a Collective Absence requires (a document, an Acceptance, a payment, a filing, an exam, a decision, a communication). The pack lists them with their due rules; the area that owns each act completes it through a registered completer; while that area does not exist, or the act happens outside Huvela, HR records it locally with evidence, which stays distinguishable from the authoritative completion. A change to the Absence reopens the Formalities it invalidates. Formalities feed the agenda (ADR 0033).
- Time off generates the vacation notice, with no amount, and asks for its acknowledgement; a missing acknowledgement never stops the vacation. The receipt and the payment belong to payroll.

## Alternatives considered

- **Everything blocks, with a general override.** One permission would legalise anything, and overdue vacation could not be scheduled without it.
- **Warnings only.** The product would institutionalise violations.
- **Levels configurable per Organization.** The place where safety rules get configured away (ADR 0007 rejected the same for approvals).
- **Brazil-specific columns and states for notice, payment and receipt.** Scatters one checklist over the core and repeats it per leave kind.
- **The `tasks` kernel for the steps.** Not built, and a checklist tick must not assert that money moved or that a filing was accepted.

## Consequences

- Retuning a level is a code change with a test and a citation, in one place.
- Every exception is a record (check, reason, evidence, who decided), which is what an audit asks for.
