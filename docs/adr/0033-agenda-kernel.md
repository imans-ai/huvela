# 0033 — The DP calendar is an `agenda` kernel computed from registered sources

Status: accepted, 2026-11-14

## Context

The personnel department works to deadlines that come from every area: vacation notices and payments, benefit requests, filings, payroll closings, instalments of the annual bonus, document expiry, tasks. No product analysed consolidates them. The areas that own those deadlines are separate, and some are built later than this module; "due" and "overdue" must be computed when read (ADR 0012); and a kernel module may not import an area (ADR 0010).

## Decision

A kernel module, `agenda`, is the DP calendar.

- An area registers an **Agenda Source** in the composition root. A source answers, for a window and a set of Legal Entities, its **Agenda Items**: a stable key, a family, a kind, a due date in the entity's time zone, an explanation of the rule, the source-owned completion with a reference to the evidence, a link to the owning page and a Data Class. Items are computed on every read; the kernel adds the timing (upcoming, due soon, overdue, missed).
- The kernel stores only what no source owns: items an Organization enters, the **Responsibility Matrix** (who answers for each family per Legal Entity: an Access Profile, a named Person or an external party as text, on a Timeline), and marks (done with evidence, waived with a reason) on items of sources that declare themselves non-authoritative.
- One source per obligation family. A Country Pack may ship a statutory calendar as a non-authoritative source so that the calendar works before the obligations area exists; an authoritative source registered later for the same family replaces it.
- The kernel filters by access before it counts, reports a source that failed or does not cover the window, shows an empty responsibility as a warning, and sends one daily digest per responsible person.

## Alternatives considered

- **Materialised deadline rows.** They go stale when an absence moves or a dataset changes, and would need the reconciliation that read-time evaluation avoids.
- **Inside time off or inside the obligations area.** Every other area would depend on that area to show a deadline.
- **The `tasks` kernel.** A task is assigned work with evidence; most calendar items are facts owned elsewhere, and the kernel is not built.

## Consequences

- An item's truth stays with its owner: the agenda cannot mark a filing accepted.
- A read is bounded (thirteen months) and sources must answer per Legal Entity.
- A calendar feed and the Inbox source are additions inside this module.

## Amended (2026-11-14)

Agenda Family codes are the Brazil pack's (`payroll`, `thirteenth`, `esocial`, `fgts`, `taxes`, `annual_statements`, `terminations` and `benefit_providers`, `collective_agreements`, `time_off`, `worktime`, `safety`, `occupational_health`, `learning` and `organization` for Organization items, all snake_case); a finer distinction is an item kind inside a family. An Agenda Family is not a Filing Family (ADR 0053).
