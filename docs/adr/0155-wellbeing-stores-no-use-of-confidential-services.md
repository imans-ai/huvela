# 0155 — Wellbeing stores no use of a confidential service, and the programme's category decides what may have a roster

Status: accepted, 2026-11-14

## Context

Wellbeing programmes range from a running group to psychological support through an employee-assistance provider. For the second kind the employer must not learn who used it, and "restricted access" is a weak promise in a system the employer administers: administrators, break-glass, exports and analytics all exist. A new Data Class excluded from every profile was proposed; ADR 0008 keeps its list of classes closed because every class multiplies the access matrix.

## Decision

- `wellbeing` is its own area, importing neither `safety` nor `occupational-health`, and imported by neither.
- A **Wellbeing Programme** has a category and a kind. Categories whose participation reveals health or a similar circumstance (mental-health support, addiction, smoking cessation, vaccination, screening, chronic conditions, weight) allow only `information` and `confidential_service`. A `confidential_service` shows how to reach the provider and stores nothing about anyone's use, not even that a link was opened; sign-up happens at the provider.
- Ordinary categories may be `enrolment` programmes. Their roster is read by the organiser only, never by a manager, is excluded from search and analytics and is deleted ninety days after the programme ends.
- An organiser who needs a head count for a sensitive category asks through an anonymous collection.
- Figures a provider reports are stored per quarter or longer; a cell under five is stored as "under five".
- Audience predicates never use a health, restriction, absence or quota fact.
- No new Data Class.

## Alternatives considered

- **A `wellbeing_participation` Data Class** outside the administrator profile and break-glass. Protects a fact that is better not held, and reopens a closed list.
- **Wellbeing inside occupational health.** The physician's Grants would cover participation in a support programme.
- **A free "sensitive" checkbox per programme.** A new title would bypass it; the category table is enforced.

## Consequences

- A vaccination campaign cannot keep a sign-up list in Huvela; the provider or a paper list does. That is the safe failure.
- Usage reporting for a confidential service is whatever the provider gives in aggregate.
