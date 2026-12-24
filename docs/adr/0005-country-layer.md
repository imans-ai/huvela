# 0005 — Country layer: packs as code, statutory datasets as files, one rule resolver

Status: accepted, 2026-11-14

## Context

Huvela has an international core and must cover every Brazilian specific. Open-source HR products put country rules in customer-editable data or in formulas evaluated from the database, which makes legal correctness untestable and a bad edit a payroll defect. None of the products reviewed models a collective agreement as a versioned instrument with scope and precedence.

## Decision

1. **A Country Pack is code in this repository** (`server/packs/<country>/`). Core areas declare typed ports; a pack implements them. Core code never tests the country. The `generic` pack serves countries without a pack: records, customer policies, approvals and documents work; statutory calculations answer a typed `unsupported`.
2. **Statutory Datasets are files in the pack**: typed, append-only, effective-dated (tax tables, minimum wage, official code tables, national and subdivision holidays). Each version carries `validFrom`, `validTo`, `publishedAt`, `coverageUntil`, sources and a content hash. Customers cannot edit them. A law change is a release. Selection is by the date of the fact, never the server date.
3. **Calculations pin what they used**: pack release, dataset versions and hashes, resolved parameters. A fact date beyond a dataset's `coverageUntil` blocks the statutory calculation and shows which release is needed; recording data still works. There is no phone-home.
4. **Each pack exposes a capability map** (`supported`, `partial`, `unsupported` per port, with dates) that areas and screens read.
5. **Customer rules are data the pack validates**: company policies, Collective Agreements, individual written agreements. There is no stored formula language.
6. **The `rules` kernel resolves Rule Parameters.** `resolve(parameter, relationship, date)` gathers candidates (statutory dataset, confirmed Collective Agreement clause versions, company policy, individual agreement backed by an Acceptance), applies the pack's pure precedence function for that parameter, and returns the value with its provenance, or `needs_review`, `conflict`, `unsupported`. Precedence is per parameter, never one global chain. Algorithms stay in pack code and read resolved parameters.
7. **The Collective Agreement is a core concept** (parties, scope, term, clauses, immutable clause versions, addenda, source file). The pack proposes which agreements apply to an Employment Relationship; a person confirms a recorded **Applicability Decision** (in bulk per Establishment). Only a confirmed "applies" feeds the resolver. A clause that cannot be typed stays as text and forces review.

## Alternatives considered

- **Everything as editable data plus formulas.** Rejected for the reasons above; in Brazil an ambiguous clause must not be automated.
- **Country packs as separately installed packages.** Contradicts "one Huvela" (ADR 0001, 0003) and reproduces the override collisions of plug-in modules.
- **Datasets materialised into database rows or delivered as data packages outside releases.** A second release channel, mutable row ids, and data drifting from the code that interprets it. Pins use (key, version, hash), so a read-only projection can be added later if reporting needs one.
- **A global precedence chain (law, then CCT, then ACT, then policy).** Wrong in Brazilian law: ACT prevails over CCT only on the same matter, some floors cannot be negotiated, and a policy may improve a floor without becoming a collective duty.

## Consequences

- Keeping datasets current is a release duty. Tax tables change every year and sometimes mid-year; an install that does not upgrade stops calculating instead of calculating wrongly.
- Old dataset versions and the code paths that read them must stay in the repository so that pinned calculations can be reproduced.
- Brazilian gross-to-net payroll and eSocial transmission remain separate decisions; this ADR fixes only where their rules and tables live.
