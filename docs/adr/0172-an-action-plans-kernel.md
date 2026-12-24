# 0172 — A kernel module for Action Plans; safety's Actions stay in safety

Status: accepted, 2026-11-14 

## Context

Compensation (equity findings), climate (what was heard) and insights (a finding from a Metric) each designed an Action Plan with an owner, actions with owners and dates, check-ins and nearly the same states. The climate design decided against a kernel because three areas built in parallel would have edited it; the analytics design recommended one. Safety has Actions with a control level and a verification of effectiveness, born from occurrences and inspections.

## Decision

- A kernel module `action-plans` owns the plan (title, origin kind and reference, scope, owner, dates), its actions (each backed by a Task), Plan Updates (its progress entries; a Check-in is the onboarding record of `journeys`), the states `draft → active → completed | not_pursued | cancelled` and one shared view.
- An area registers an **origin kind** from its composition file: the Permission to manage, a visibility predicate evaluated per row, the Data Class, an activation guard run in the activating transaction, retention and the route of its page. Fields about the finding stay in the area's table keyed by plan id.
- `compensation`, `climate` and `insights` use it. Completing a Task never closes an action by itself where the origin says so.
- `safety` keeps its Action record (`open → done → verified | ineffective`) and registers a summary source for the shared view.
- Being listed in the shared view opens nothing.

## Alternatives considered

- **Separate records and a registry of summaries** (the interim design of the analytics area). Three copies of one life cycle, its reminders and its Task linkage.
- **Safety on the kernel too.** The verification loop and the visibility beside a named occurrence would make the kernel as complex as its callers.

## Consequences

- `analytics.registerActionPlanSource` is not built; the shared view is the kernel's read.
- A Development Plan and a Technical Document of type action plan are not Action Plans.
