# 0004 — Legal Entity and Establishment inside the Organization

Status: accepted, 2026-11-14

## Context

A Host gives Huvela exactly one Organization per install. Real employers are often a group: several legal entities (in Brazil, each a CNPJ root), each with registered units (a 14-character CNPJ, a municipality, a main activity) and places where work happens. Labour law, eSocial, collective agreements, holidays and privacy responsibility attach to those, not to the Organization and not to the org chart.

## Decision

The Organization stays the technical scope and nothing more. Inside it, the `structure` kernel module owns three records, separate from the management structure (departments, teams, reporting lines):

- **Legal Entity**: the employer. Country, tax identifier (an opaque string validated by the Country Pack), currency, default time zone.
- **Establishment**: a registered unit of one Legal Entity. Registration number, address, jurisdiction (country, subdivision, municipality code), time zone.
- **Work Location**: optional; where work physically happens, remote included. Address or remote, jurisdiction, time zone.

An Employment Relationship belongs to exactly one Legal Entity for its whole life; moving to another Legal Entity of the group is a new relationship linked to its predecessor. Its Establishment and Work Location are effective-dated assignments (ADR 0006). The country comes from the Legal Entity. `structure.employmentContext(relationship, date)` returns entity, establishment, work location, jurisdictions and time zone; the Country Pack decides which jurisdiction matters for which rule.

A customer with one company and one site answers a first-run screen that creates one Legal Entity and one Establishment; every picker is hidden while there is only one. Access Grants, retention and data-subject requests are partitioned by Legal Entity (ADR 0008), which is the default privacy controller of its workers' data.

Brazilian tax allocation (lotação tributária, eSocial S-1020) is Country Pack data attached to an Establishment and assigned on the relationship; it is never modelled as an Establishment or a department.

## Alternatives considered

- **One Organization per employer.** Splits a person's two relationships, group reporting and shared HR staff across a boundary the Host will not join. Rejected.
- **One generic organisational-unit tree with typed nodes.** Mixes legal facts (rare changes, audited, drive statutory filings) with management structure (frequent changes). Products that merged them needed escape hatches: a null company meaning "visible to all", or a new employee record on a company change. Rejected.

## Consequences

- Every area's foreign keys, scoping and reports attach to these ids; changing the shape later is a rewrite of history and of pinned calculations.
- Huvela keeps its own Legal Entities even inside Imans; whatever Imans knows about companies reaches Huvela through the adapter of ADR 0003, with one owner per fact.
- Tax identifiers are text everywhere (the CNPJ becomes alphanumeric).
