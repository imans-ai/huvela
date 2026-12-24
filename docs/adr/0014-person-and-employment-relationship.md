# 0014 — Person, Employment Relationship kinds and the subject of access

Status: accepted, 2026-11-14

## Context

ADR 0004 fixed that an Employment Relationship belongs to one Legal Entity for life. This ADR fixes what a Person is, which kinds of relationship exist, how relationships follow one another, and whom an access decision is about. Existing products keep one "employee" row per human and company, advise a second employee record for simultaneous contracts or block re-entry on a duplicate CPF. Brazilian law allows simultaneous relationships, keys filings by CPF plus a registration number that is never reused, and treats day-to-day subordination of contractors and outsourced workers as evidence of disguised employment.

## Decision

1. **Person.** A Person is a human the Organization holds an identity for because of a candidacy, an Employment Relationship or an on-site placement. It stores no type or status: worker, candidate and former worker are derived from related records. Dependants and emergency contacts are rows owned by a Person, with an optional link when that human is also a Person. External reviewers stay Guests.
2. **Identity.** Identifiers are rows typed by a scheme the Country Pack declares, with a primary and unique scheme per pack (CPF in Brazil), unique per Organization. A Person may exist without one; the pack requires it when a relationship is confirmed. Similar records are only proposed for review. A reviewed, audited merge exists from the first release and has no inverse.
3. **Relationship Kind** is a closed core enumeration: `employee`, `intern`, `officer`, `contractor`, `external_worker`. The pack's Worker Category catalog (eSocial Tabela 01 in Brazil) maps every category to one kind; an apprentice is a category of `employee`. Other areas never branch on kind or category: they read `people.traits(relationship, date)` (on payroll, counts as headcount, tracks time, accrues leave, may manage, subject to performance and disciplinary processes).
4. **Non-employee kinds are Employment Relationships, with guardrails in code.** For `contractor` and `external_worker` the Legal Entity is the engaging entity and the employer of record is an External Party (required for `external_worker`). They get no number from the employee registration series, no reporting line (a Contract Coordinator instead, which confers no approval or team rights), no payroll, leave accrual, performance or disciplinary features, and may not manage. The pack refuses employment filings for them. Copy follows the kind and never says hire, employee or matrícula. A confidential, human Classification Review records indicators of disguised employment; nothing is concluded automatically.
5. **Chains.** A rehire, a transfer to another Legal Entity of the group, a succession and a conversion (intern or contractor to employee) each create a new relationship with a new Registration Number, linked to its predecessor with the reason. Timelines and relationship documents are never copied; the Person, their documents and their Host User link continue. A reinstatement reopens the same relationship. `recognised_service_from` is a stored date; statutory seniority is computed by packs and payroll.
6. **Registration Number.** Unique per Legal Entity forever, allocated when the relationship is confirmed, immutable (one permissioned correction the pack may veto), never reused. An optional Person Code survives rehire and is never the registration number.
7. **The subject of access** (complements ADR 0008). Relationship-scoped Data Classes (`employment`, `compensation`, `time` and the like) are decided per relationship. Person-level classes (`personal_identity`, `directory`, `protected`) are readable when one Grant by itself carries the class and covers at least one of the Person's relationships. Access to one relationship reveals neither the facts nor the existence of another outside the population, beyond what the directory publishes. A Person with no relationship belongs only to the recruiting population or to an Organization-wide Grant. A Grant never authorises a write about oneself.

## Alternatives considered

- **A separate placement entity for outsourced and contracted workers.** Legally tidy, but directory, access, org chart, site presence and safety would each handle two kinds of subject. The risk it addresses comes from what the product lets a company do to those workers, which the guardrails remove; a different table name would not.
- **Pack categories without a core kind.** Every area would reassemble behaviour from country data.
- **An Organization-editable list of employment types.** Customers would invent worker categories, which eSocial does not allow, and skip the rules attached to a kind.
- **Reusing the relationship on rehire.** Reuses the registration number and corrupts the pins of closed payrolls.
- **Dependants as Persons.** Puts children in search, deduplication and merge.

## Consequences

- The core kinds are expensive to change; new legal forms arrive as pack categories.
- No toggle makes a classification legally safe: the guardrails prevent the product from normalising employee-style management of non-employees, and the Classification Review needs a lawyer's judgment.
- The access kernel must know Person-level from relationship-level classes and carry the cases as test data.
