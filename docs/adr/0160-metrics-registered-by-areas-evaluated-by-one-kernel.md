# 0160 — Metrics are registered by the areas that own the facts and evaluated by one analytics kernel

Status: accepted, 2026-11-14

## Context

People analytics reads from every area, and ADR 0010 forbids importing another module's schema. There is one PostgreSQL and no warehouse; the standalone Host runs PGlite without extensions. In the products reviewed, reports are live queries per module with no shared definitions, one rebuilt analytics dropped the hierarchy filter, and no product documents the formula, denominator, window and version of a number. This ADR decides where a number is computed, who defines it and what guarantees every number carries.

## Decision

- A kernel module, `analytics`, owns the registries and the single evaluation pipeline: Fact Source ⨝ Population Spine ⨝ the viewer's population → groups → `disclosure` → Explanation. An area, `insights`, sits at the top of the stack (boards, explorer, views, deliveries, alerts, the workforce bridge, official figures, action plans). Nothing imports `insights`.
- The area that owns the facts registers, from its composition file: **Fact Sources** (row-level, coded, versioned, no names or free text; never a `protected`, `health_clinical`, `whistleblowing_identity`, `disciplinary` or `talent` column), **Dimension Sources**, and **Metrics** with immutable **Metric Definition** versions (a closed set of aggregations, numerator and denominator, additivity, allowed dimensions, tier, a `compatible | breaking` change mark and a formula in three locales). An area that already releases aggregates under its own rule registers **Released Cells**, which the engine shows and never re-slices. `insights` declares only Metrics that cross areas. There is no user-written SQL and no formula language.
- `people` owns one **Population Spine**: a derived interval table of coded employment coordinates per relationship, rebuilt in the transaction of every applied Movement. Every Fact Source is joined to it by relationship and date, so a dimension means the same in every Metric. Stocks use the reference date, events the event date; structure is shown as it was.
- Exploration is live, current knowledge. An immutable **Analytics Result** is stored only for what was delivered: an export, a delivery, a fired alert, a frozen view, a frozen Official Figure, the monthly Workforce Baseline. Results are produced only by the engine evaluating a query; no call stores caller-supplied cells.
- Every cell carries a typed **Explanation** (definition and version, formula, components, period, scope in words, filters, exclusions, coverage, freshness, disclosure rule) and a state (`value | suppressed | unavailable | not_applicable | timeout`). Components of a suppressed cell are never returned. Drill-through is a link to the owning area's list, re-authorised there.
- Every evaluation is intersected with the viewer's population before aggregation.

## Alternatives considered

- **Views over other areas' tables.** Breaks schema ownership and couples analytics to every migration.
- **Opaque metric functions per area.** Each area would reimplement population intersection, suppression and explanation; one would get it wrong, and cross-area ratios could not be expressed.
- **A nightly star schema.** A second source of truth that fights Timeline supersession, for a size (a few thousand people) that does not need it.
- **Frozen monthly snapshots as the history.** A second official history; corrections would look like new truths.

## Consequences

- A new area adds its numbers without editing `analytics` or `insights`.
- A number can change when history is corrected; what was delivered does not, and the restatement is shown beside it.
- The engine's interface is the only place a GROUP BY over people's facts may be written for display; areas keep their operational reads.
- `people` must maintain the spine in its own transactions, and the registries become part of every area's definition of done.

## Amended (2026-11-14)

`registerActionPlanSource` is not built: the shared view of Action Plans is the read of the `action-plans` kernel, in which insights' plan is an origin kind (ADR 0172).
