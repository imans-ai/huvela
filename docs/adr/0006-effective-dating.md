# 0006 — Effective dating: Timelines with supersession

Status: accepted, 2026-11-14

## Context

Contract terms, pay, position, manager, schedule, establishment, policy versions and agreement clauses change over time, with future-dated changes, retroactive changes and corrections of mistakes. Overwriting plus an audit log cannot answer "who was the manager on that date". No product reviewed tells a correction apart from a real change, yet eSocial does exactly that (alteration versus rectification) and closed payrolls must be explainable years later.

## Decision

Every fact that changes over time is a **Timeline**: rows in the owning area's own typed table, built with the `timeline` kernel module.

- Columns: subject, `valid_from`, `valid_to` (local dates, half-open, null = open), `recorded_at`, `recorded_by`, `kind` (`change` or `correction`), `reason`, `superseded_at`, `superseded_by`, optional `movement_id`.
- Rows are never updated except to close or supersede them. A **Change** closes the previous row and opens a new one at its effective date, which may be in the future. A **Correction** supersedes the wrong row and inserts its replacement for the same interval. "Valid on D" reads unsuperseded rows; "as known at R" reads by `recorded_at` and `superseded_at`.
- There is one Timeline per fact group (pay, position, reporting line, schedule, establishment and work location, contract terms), not one version of the whole Employment Relationship. A **Movement** (hire, promotion, transfer, termination) is a decision record that writes several Timelines in one transaction.
- The kernel module is the only writer: it locks the subject row, checks overlap and writes; a migration-installed trigger re-checks. Exclusion constraints are not used because the standalone Host's PGlite loads no extensions.
- Current state is a read as of today; nothing "activates" a future-dated row.
- Closing something (a payroll competence, a time sheet, an accrual, a review cycle) writes a **Period Lock** in the `periods` kernel registry and pins the row ids it used. A Change or Correction that touches a locked interval never alters the closed artifact: it records a **Period Impact** for the owning area, which adjusts in the next open period or performs an explicit, permissioned, audited reopen.
- Raw events (time punches, acceptances, transmitted payloads) are not Timelines; they are append-only evidence (ADR 0011).

## Alternatives considered

- **Overwrite plus audit log.** History is lost for queries.
- **Event log as the source of truth with projected state.** Every read becomes a projection; heavy for many authors to get right, and a duplicate of the audit trail.
- **Full bitemporal queries everywhere.** Supersession gives the benefit (a correction does not destroy what the system believed) at the cost of one predicate.
- **One version record per employee.** A manager change would version the salary, mix data classes in one row and make pins noisy.

## Consequences

- Retrofitting supersession after the first closed payroll is impractical, so every area starts on it.
- Erasure under privacy law redacts values through the disposal path of ADR 0011; it does not delete rows that pinned calculations reference.
- eSocial's alteration, rectification and exclusion chain is keyed by receipt and belongs to the Brazil pack; `change` and `correction` are its inputs, not its replacement.
