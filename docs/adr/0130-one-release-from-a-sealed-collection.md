# 0130 — Anonymous results are one Release, computed at close from a sealed buffer

Status: accepted, 2026-11-14. Amends ADR 0009.

## Context

ADR 0009 made anonymity a storage mode and let areas ask the engine for aggregates of an anonymous Collection, with a minimum group size and complementary suppression on each query. Building the climate area on it showed three things the query model cannot fix. Repeated and combined queries defeat suppression decided one query at a time. The response row is written in the transaction that marks participation, so a plain database dump, read in physical order beside the audit trail, pairs answers with people. And a stored response keeps its group values, so anyone alone in a combination of values is identifiable in the table for as long as the row exists.

## Decision

- An anonymous Collection is opened with a **Release Plan**: its Group Dimensions (each with its own minimum, possibly nested in another), the views that will ever be shown (the total, single dimensions, a nested pair), the band maps and composites the area needs, and the expected group values. The engine refuses shapes it cannot protect; there is no free cross-tabulation until a verified joint disclosure check exists.
- A submission marks participation and writes the answers to a **sealed buffer** with no person, Admission or time.
- Closing the Collection computes one **Release** from the buffer, under one joint suppression rule over every view, every item and the detail of small cells, stores it as immutable, writes comment texts with no key to anything, and deletes the buffer. No response row of an anonymous Collection exists after close. A Collection that closes under its minimum releases nothing and deletes its buffer.
- `aggregateCollection` refuses anonymous Collections. Every screen, export, trend and alert reads the stored Release. A minimum is a property of the dimension, the same for every viewer.
- The Organization-wide minimum is a dated engine policy; lowering it has its own Permission.
- The promise to Respondents says what remains: someone with technical access to the database, its backups or logs from the time the survey was open could link answers; identical answers in a small group, comments and comparisons across surveys can reveal a person.

## Alternatives considered

- **Keep ad hoc queries with a query budget.** Every guarantee would depend on each caller and on accounting across callers.
- **Flush the buffer in batches of k while open.** Successive batches can be differenced, and results wait for the close anyway.
- **Keep responses without group values for later recomputation.** Nothing can be recomputed without the groups, and scale answers without them serve no purpose.
- **Blind tokens redeemed in an unlinked request.** Both requests come from the same signed-in session and the Host's logs link them.

## Consequences

- A past Release never changes, even when a suppression bug is fixed later, and nothing can be re-cut after the fact: a breakdown not planned before opening is lost.
- The joint rule is preliminary suppression, not a proof; a statistical review gates any breakdown beyond the total and the hierarchy.
- Release rules for `confidential` Collections remain performance's to decide; the same mechanism can serve them.

## Amended (2026-11-14)

This ADR describes the `survey` protocol. The 360 rater Collections of ADR 0101 use the `rater_group` protocol, which `aggregateCollection` still serves; the Organization minimum is per family and the survey minimum does not bind rater groups; there is no "confidential" level; the joint rule is implemented in the `disclosure` kernel (ADR 0171).
