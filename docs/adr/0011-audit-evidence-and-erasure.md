# 0011 — Audit, evidence and erasure

Status: accepted, 2026-11-14

## Context

HR decisions must be explainable years later, some records are legal evidence that may never be altered (original time punches, signed documents, transmitted filings), and privacy law requires that personal data be restricted and disposed of when its purpose and retention end. These pull in opposite directions. No product reviewed logs reads of sensitive data or has retention with disposal; one keeps its log for ninety days without before and after values.

## Decision

Four kinds of record, each with one owner:

1. **Domain history**: Timelines, Movements, decisions and Period Locks (ADR 0006, 0007) are the business truth, owned by areas.
2. **Audit event** (`audit` kernel): append-only, written by every command in its own transaction: actor or machine principal, action, subject, reason, correlation id, and the names of the fields changed with references to the rows that hold the values. It stores no personal values of sensitive Data Classes.
3. **Access log** (`audit` kernel): one row per read, download or export that returns a sensitive Data Class: actor, the Grant or rule that allowed it, entry point, class, subject ids (a count and query descriptor for long lists), never values. Written by the access projection, so it cannot be forgotten. Opening a signed read URL is logged as issuance.
4. **Evidence**: original punches, Acceptances, issued and signed document versions, transmitted payloads and receipts. Append-only, with a per-Organization hash chain over content hashes.

**Acceptance** (`documents` kernel) is the built-in evidence that a person acknowledged, agreed to or signed an exact text: subject, document version, SHA-256 of exactly what was rendered, UTC instant, locale, authentication method, hashed IP, user agent, statement. Three levels, declared per document type and raised by the Country Pack where the law demands: acknowledgement; simple electronic signature (built in); qualified or external signature through a provider port that a Host supplies. Issued and signed versions are never replaced: a correction is a new version or an addendum linked to the original.

**Immutability** is enforced by migration-installed `BEFORE UPDATE OR DELETE` triggers on audit, access-log and evidence tables, and by exporting no update path. The Host gives Huvela one database role, so revoking privileges is not available; triggers stop ordinary writes and the hash chain makes tampering detectable.

**Erasure** does not fight this. Personal values live in identity and area tables; audit and evidence refer to them by id. Each area registers, in the **Processing Registry** (`privacy` kernel), the personal data it holds with its Data Classes, purpose, default legal basis, retention rule, and export and erase handlers. Records move `active` → `retained-restricted` (out of search, analytics and automation, visible only to a dedicated profile with a logged reason) → `disposed`. Country Packs supply legal minimum retention, which an Organization may extend and never shorten. A **Legal Hold** blocks disposal. Disposal is proposed by the system, approved in batches, executed by one privileged function that the triggers recognise, and audited. Evidence rows are deleted whole when their retention ends; the chain stays verifiable because it covers hashes.

## Alternatives considered

- **A generic trigger-based change log on every table.** Captures the "what" without the actor, the reason or the business action, and copies sensitive values into a second store.
- **Event sourcing as the audit trail.** Rejected with ADR 0006.
- **Soft-delete on termination, or automatic purge after the labour limitation period.** Retention has no single period; purging on one clock destroys evidence still owed under another.

## Consequences

- Application controls cannot stop a database owner; stronger guarantees (a restricted runtime role, external anchoring of chain heads, encryption keys for an identity vault) are Host or infrastructure work and are listed as requests upstream.
- Logs are personal data too: the audit and access logs have their own retention entries in the registry.

## Amended by ADR 0162 (2026-11-14)

"Out of analytics" for a retained-restricted record means out of person-level use: lists, drill-through, exploration by person, automation and alerts about a person. A processing activity may declare `countsInOpenTierStatistics` (the workforce-statistics activity of `people`): its records then keep counting in open-tier statistics until disposal, which deletes those rows with the record. The `privacy` kernel admits an aggregate read of such a record (`admitRead` with `aggregate`, `countedInStatistics`) and nothing else; every other read still needs `huvela.restricted.view` and a reason. A data subject's objection (`objectToStatistics`, table `statistics_objection`) removes their rows from new computations and runs the activity's `onObjection` handler. Retention, holds and disposal are unchanged. The legal basis and the objection regime need a privacy specialist's validation before release.
