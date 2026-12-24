# 0140 — An Audience addresses people and never authorises them; it is a kernel module

Status: accepted, 2026-11-14

## Context

Announcements, events, Library Items and communities need "the Manaus plant", "analysts of the logistics company", "everyone but contractors". Nothing of the kind existed: the Policy Document has a hand-filled member list, and three areas had each designed a private predicate set (time-off policy assignment, document requirements, Journey Template rules). The journeys design already assumes that a Policy Document has a rule. A common design materialises the audience when an announcement is saved, so people who join a department later never see it.

## Decision

- A kernel module, `audience`, owns **Audience** definitions: immutable versions made of an OR of groups of closed organisational criteria (Legal Entity, Establishment, Work Location, Organisational Unit with or without descendants, Job, Relationship Kind, Worker Category, work arrangement, tenure band, heads a unit or has reports), plus listed Persons, minus exclusions.
- Inside a group every criterion must hold for **the same Employment Relationship** in force on the date; a Person matches when any of their relationships does. Unknown facts do not match.
- No criterion may come from protected, health, pay, performance or disciplinary data, age, sex, nationality, union or representative facts, or a custom field. There is no override.
- **An Audience says whom something is addressed to. It grants nothing.** Host Permission, Actor Stage, the container's access rule and the owning area's checks still decide what a person may read. It is a different concept from a Population, which says whom an actor may act on.
- A Visibility Restriction does not remove a person from an Audience: they must still receive communication. It hides them where they would appear.
- Who may **see** targeted content is evaluated when it is read. Who is **obliged** to do something (confirm an announcement, accept a document) is stored per person by the consumer, which also decides how late entrants are enrolled and how a person who leaves the Audience is released. Counts are taken over the stored cohort.
- The kernel owns the expression semantics; the people area supplies typed predicates through the people port, in SQL and in memory with the same result.
- A consumer stores the definition version it used; editing a named Audience never retargets what is already published.
- Previews show a total; a breakdown hides cells under five; names appear only inside the author's Grant population.

## Alternatives considered

- **Audiences inside the intranet.** Every later area would write a fourth and a fifth predicate set, and Policy Documents could not use it without importing an area.
- **Extending the Policy Document member list into a rule.** It ties addressing to a module whose concern is Evidence, and each added member opens an Acceptance request.
- **Snapshot at publication for visibility.** Simple and stable, and wrong for a newcomer, who would never see the safety notice of their own plant.
- **Read time for obligations.** The list of who has not confirmed would change with every transfer and could not be worked.

## Consequences

- Other consumers (Policy Documents, surveys, knowledge articles, training assignment, the earlier predicate sets) can adopt the module one by one; each keeps its own assignment lifecycle.
- The people port must expose Job, Relationship Kind, Worker Category, Establishment, Work Location, arrangement and service start as predicates before the first targeted Publication.
- "All women" or "all union members" cannot be addressed. Affinity belongs in a Community a person chooses to join.

## Amended (2026-11-14)

Adopted as a kernel module. Consumers: intranet, `services`, the invitation of a Survey Round, Policy Document member lists, Learning Rules for non-statutory learning and recognition's Celebration scope. Rules that decide a right or a duty keep their own versioned records over the same typed predicates of `people-port`. `people.inAudience` is not built.
