# 0071 — Access to candidates: recruiting reach rows, the Involvement Rule and the `candidate_pay` class

Status: accepted, 2026-11-14

ADR 0008 gives three ways to reach a person's data: the Self Rule, the Reporting-line Rule and a Grant over Legal Entities or units. Recruiting does not fit. A candidate has no Employment Relationship, so a Grant over a unit reaches nothing; a hiring manager or an interviewer is an ordinary employee with no Grant who must see the candidates of the Openings they work on and nothing else; and what a candidate expects to earn or is offered is as sensitive as pay, but the `compensation` class in a recruiter's Grant would also open employees' pay.

Three changes, all inside the `access` kernel so that the population predicate, class projection and Access Log stay in one place:

1. **Reach rows with a unit and a source.** Recruiting contributes one row to the Person Reach per Candidacy (the Opening's Legal Entity and unit) and one per Pool Membership (its Legal Entity). Every reach row says which source it comes from, and a capability travels only through the sources it declares: recruiting capabilities through recruiting rows, people capabilities through relationship rows. A recruiter's Grant over a plant reaches that plant's candidates and none of its employees.
2. **The Involvement Rule**, a third derived rule that an area registers: a person reads the records of work they are assigned to, with Data Classes fixed per role in code. Recruiting registers the hiring team (`recruiter`, `hiring_manager`, `interviewer`) and the approvers of an open case about an offer or a requisition. Like the other rules it stands alone: it is never added to a Grant, and membership is evaluated as of now.
3. **`candidate_pay`**, a new sensitive Data Class for expected pay, offer amounts and the Documents that hold them, with its own Host Permission and Access Log entries. This amends the closed list of ADR 0008.

A **confidential Opening** contributes no reach row to ordinary Grants: only its team, and a Grant naming a Grant-only capability, reach it, and it is absent from lists, counts, exports, events and datasets for everyone else.

## Considered options

- **Automatic Grants for team members.** A Grant's population would have to learn "an Opening", and every team change would create and end Grants.
- **A check inside recruiting, outside the access kernel.** The first forgotten query leaks, unlogged; this is the failure ADR 0008 exists to prevent.
- **Pay expectations as `recruitment`.** The most contested values of a selection would be read with no log.
- **Pay expectations as `compensation`.** A recruiter's Grant would carry employees' pay wherever another capability travels.

## Consequences

- The shipped `recruiter` Access Profile loses the people capabilities, so the people area must let recruiting create a Person and write a contact under a recruiting capability.
- Field-level differences inside the `recruitment` class (an interviewer sees less than a hiring manager) are recruiting's projection per role; a role never sees more than its classes.
- Performance calibration and similar assigned work can register the same rule.

## Amended (2026-11-14)

The Involvement Rule is the one derived rule beyond self and reporting line for every area: performance's participation rule (ADR 0104), goals' and learning's roles register it too. Membership is dated; a result carries the role and the record (ADR 0174).
