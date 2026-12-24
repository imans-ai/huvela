# 0080 — A Journey runs the work; typed cases hold the legal state; modules plug in through Journey Actions

Status: accepted, 2026-11-14

## Context

Onboarding, offboarding and internal moves share one mechanism: work for several people (the newcomer or leaver, HR, the manager, IT, facilities) with documents, acceptances and checks, started by an event in an Employment Relationship. Many products build it as a generic checklist whose completion stands for the legal fact: "complete onboarding" ticks every task, closing the parent closes all children, stages carry no evidence. The Brazilian admission products keep the opposite lesson: the checklist state and the legal state are different things. ADR 0007 forbids a workflow builder, and the `tasks` kernel deliberately knows nothing about conditions, stages or domains.

## Decision

- **A Journey** is one run of work for an Employment Relationship, keyed by what triggered it (a Hiring Case, an Offboarding Case, a Movement), with a frozen snapshot of what it resolved to, named Reference Dates, Journey Roles bound to Persons, and one kernel Checklist. Its states are `proposed`, `open`, `completed`, `cancelled`. Completing a Journey changes no fact in `people`.
- **Two typed cases** hold the states the law cares about: the Hiring Case (`collecting`, `in_review`, `ready`, `formalized`, `cancelled`) and the Offboarding Case. Internal moves and returns have no case.
- **The `journeys` area authors and resolves; the `tasks` kernel executes.** A Journey Template is the Organization's: Phases (groups, never gates) and Journey Items with a Journey Role or owner rule, a due rule relative to a Reference Date or to another item, dependencies, closed-predicate conditions and a completion requirement. One resolver turns template plus relationship facts into concrete Task specs; the same resolver serves the preview. The kernel gains only life-cycle operations every checklist user needs: a Checklist from a resolved definition, tasks added to a live Checklist, rescheduling with a dry run, late binding of a participant, waiving, cancelling one Task, completion on behalf of a Person without a login, and one registered evidence kind, `record`.
- **Composition is predictable.** A run gets the Country Pack's block (code, never removable) plus exactly one Organization template per kind, chosen by ordered rules over closed predicates, with per-item conditions. Needs that are additive by nature (documents, equipment Kits, training) are resolved by the module that owns them behind one Journey Action each.
- **Journey Actions.** A module registers `{ key, params, start, status, reverse }` in the composition root. A Journey Item names an action; it is one Task; the per-record work lives in the owning module's records and queues, and the Task completes when that module reports done. Cancelling a Journey asks each completed action to reverse itself; nothing is deleted. A Statutory Item whose action has no provider is shown as unsupported and can only be recorded as held outside Huvela with structured evidence; only an Operational Item may fall back to a Task recorded by hand.
- **Gates.** A Journey holds back a domain command only through `people.completeness` findings registered for a purpose, enforced by the command itself. An Operational Item is never a dependency of a Statutory Item and never appears in a gating purpose; the template validator refuses it.

## Alternatives considered

- **One generic Journey with no cases.** Legal states leak into checklist statuses and "ready to confirm" becomes "all ticks done".
- **Three typed flows with no shared run.** Phases, roles, date moves and reversal are built three times.
- **Growing the `tasks` kernel with conditions and stages.** The kernel would read relationship facts and become the workflow engine ADR 0007 rejected.
- **Layered template blocks merged at start**. Additive obligations are real, but a merge algebra over Organization templates makes the result hard to predict ("why does this person have this Task twice"); the additive parts already live in deeper modules. Adding merged blocks later is additive.
- **Plain Tasks with deep links, or events only.** Proof by ticking cannot show that a notebook was delivered or a filing sent, and events leave no place for reversal.

## Consequences

- The `tasks` kernel (built with frozen template versions only) needs the life-cycle operations listed above before the engine can start.
- A running Journey is never migrated to a newer template version.
- Other areas (payroll, time off, health and safety, learning) take part by registering Journey Actions; until they do, their Statutory Items are "held outside Huvela" or unsupported, never silently ticked.

## Amended (2026-11-14)

`journeys` has no Onboarding Survey record: onboarding and anonymous exit surveys are journey Series of `climate`, triggered by this area's events. Journey Action keys are the module's folder name and a snake_case second segment (for example `time-off.settlement`, `worktime.close_timesheet`, `occupational-health.admission_exam`).
