# 0008 — Access: Host Permission as capability, population and data classes in Huvela

Status: accepted, 2026-11-14

## Context

A Host answers only `can('huvela.<resource>.<action>')`; Huvela never sees Roles (ADR 0001). HR access is always action × population × data class: an employee sees themself, a manager their team, an HR partner some units, payroll staff pay but not health. The standalone Host has four fixed Roles and gives `viewer` to anyone who registers, so Roles cannot express any of this. In existing products, scope checks live in each view and get forgotten, bypasses spread (a `sudo()` escape), and none of those studied logs reads of sensitive data.

## Decision

The `access` kernel module decides every read and write of personal data.

- **Capability**: the Host Permission. Necessary, never sufficient.
- **Population**: derived rules (self; current reporting line) plus Huvela-side **Grants**. A Grant assigns an **Access Profile** (a named bundle of capability codes and Data Classes) to a Host user over a population (Legal Entities, Establishments, organisational units with descendants, or everyone), with validity dates, a reason and a kind (`standard`, `temporary`, `break_glass`).
- **Effective access** = `can(code)` ∧ (self rule ∨ reporting-line rule ∨ one Grant that by itself covers the capability, the subject and every Data Class touched). Capabilities, populations and classes are never combined across Grants.
- **Data Class**: a closed enumeration in code, declared on every column and custom field that holds personal data. Sensitive classes also have their own Permission codes. Output is projected: fields of classes the actor lacks are removed, not the whole row.
- **Enforcement**: area entry points take an access context; the population predicate goes into the query, class removal runs on the result, and sensitive reads, downloads and exports write the access log. Routes and pages cannot reach tables (lint).
- **Self and manager defaults** are fixed per Data Class in code. A manager sees directory data, employment basics, schedules, time exceptions and absence dates of current reports; never clinical health, bank data or protected characteristics; pay only by Grant. Authority is evaluated as of now: a former manager keeps nothing.
- **Break-glass** is a short self-service Grant with a reason, immediate notice to reviewers and a review task; clinical health and whistleblowing identity are out of its reach. Granting yourself access by any other path is blocked. Being Host owner exposes neither.
- **First Grant**: on an Organization with no Grants, a user holding `huvela.access.manage` claims the administrator profile in the first-run step, audited.
- **People are not always Host users.** A Host user is linked to a Person by an explicit audited link, never by matching e-mail. A **Guest** (candidate, pre-hire, former employee, external reviewer) acts through a hashed, expiring, scoped link issued by the `guests` kernel module.
- Grants are partitioned by Legal Entity; one that spans entities records a justification.

## Alternatives considered

- **Scope encoded in permission codes** (`view_team`, `view_all`). Multiplies the catalogue, still cannot say "this establishment", and the standalone Host could not assign it.
- **Scope derived only from relationships.** Cannot express payroll staff, HR partners, substitutes or temporary access.
- **Wait for custom Roles upstream.** A stated non-goal of the Host, and Roles would still lack population and class.

## Consequences

- Access Profiles are, in effect, Huvela-side roles. That is deliberate: the Host says what an install may expose; Huvela says to whom and about whom.
- In the standalone Host the suggested Role mapping is deliberately broad (`viewer` holds the self-service and team codes, `editor` the operational ones) because the narrowing happens in Grants.
- Sidebar visibility follows Host Permissions only, so a user may see a section that turns out empty. A session-specific navigation filter, Guest sessions, declared public routes, user provisioning from Huvela and sign-in without e-mail are requests to the Host.

## Amended (2026-11-14)

The closed list of Data Classes gains seven classes: `payroll_restricted`, `compensation_planning` (ADR 0061), `candidate_pay` (ADR 0071), `talent` (ADR 0104), `development` (ADR 0123), `internal_content` and `intranet_activity`. Beside the self and reporting-line rules there is one further derived rule, the Involvement Rule, and an area may release named classes to the two built rules from a list held in kernel code (ADR 0174).

The classes, their Class Permissions and their defaults:

| Class | Sensitive | Class Permissions | Self rule | Reporting line | Break-glass |
| --- | --- | --- | --- | --- | --- |
| `payroll_restricted`: court orders, Payees, loan contracts, advances | yes | `huvela.payroll_restricted.read`, `.manage` | own lines; the pay area leaves a Payee's payment account out of what the subject reads | no | yes |
| `compensation_planning`: unapplied proposals, budgets, planning bands and notes (ADR 0061) | yes | `huvela.compensation_planning.read` (Grant-only) | never | never | yes |
| `candidate_pay`: expected pay, offers (ADR 0071) | yes | `huvela.candidate_pay.read` | no | no | yes |
| `talent`: potential, Talent Placements, succession (ADR 0104, ADR 0123) | yes | `huvela.talent.read`, `huvela.talent.manage` (both Grant-only) | never | never | never |
| `development`: learning, observations, career (ADR 0123) | no | none | when the area releases it (ADR 0174) | when the area releases it (ADR 0174) | yes |
| `internal_content`: what people publish to colleagues | no | none | no | no | yes |
| `intranet_activity`: reading, confirmation, membership and vote records | no | none | when the area releases it (ADR 0174) | no | yes |

A sensitive class keeps its values out of audit events and writes the access log on every read, as the others do. Check constraints hold the closed list in the database.
