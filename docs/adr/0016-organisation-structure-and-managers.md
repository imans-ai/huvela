# 0016 — Organisation structure, area direction and who the manager is

Status: accepted, 2026-11-14

## Context

"Who is this person's manager on this date" decides the population of "My team", the approver of most requests and what a manager may read (ADR 0007, ADR 0008). Existing products store one current manager on the employee, a manager on the department plus another on the employee, or derive it from team membership; none of those studied dates it, and none has an interim manager. Units and people reference each other, which invites a cycle between modules.

## Decision

1. **Two areas, one direction.** `org` owns the shape of the Organization over time: Organisational Units (one Organization-wide tree that may span Legal Entities, type label from a Catalog, attributes on a Timeline), Cost Centres, Jobs and Positions. It stores no reference to a person. `people` imports `org` and owns every fact about a relationship, including who heads a unit, plus the Movement engine, manager resolution, the org chart and the directory. The two reverse edges are ports: `org` asks whether anything still points at a unit, a job or a position before closing it, and the `structure` kernel reads the work setting for `employmentContext`.
2. **Reporting line.** A Timeline per relationship with a mode: `unit_head` (the manager is the head of the assigned unit, walking up the tree when the person is the head or the headship is vacant) or `explicit` (a named manager relationship). The Organization chooses the default for new relationships. Dotted-line managers are listed on the same row and confer no access and no approval rights.
3. **A manager is an Employment Relationship**, not a Person, and may belong to another Legal Entity. Only kinds whose traits allow it may manage.
4. **Unit Head and Acting Manager are dated appointments in `people`.** An Acting Manager covers a unit headship or a named manager for a period, gets the manager's population and rights for that period, and leaves the substantive holder on record. A Substitute (ADR 0007) only decides Approval Cases and gets no population.
5. **One function.** `people.managerOf(relationship, date)` returns the manager relationship and how it was found (`explicit`, `unit_head`, `inherited`, `acting`, `none`). An explicit manager whose relationship ended resolves to `none` and raises a task for HR; nothing is reassigned silently. Reports, the access predicates and approver resolution all go through it.
6. **Authority is evaluated as of today.** Future-dated reorganizations and transfers confer nothing early; the one exception is an "incoming" directory card with the start date for the future manager of an applied hire or transfer. Cycles are checked over the whole affected interval across reporting lines, headships and acting appointments, under one organisation-design revision lock so that two concurrent edits cannot both pass.
7. **Cost allocation** is copied from the unit's default when a Movement omits it and is stored explicitly; changing a unit's default never rewrites relationships.

## Alternatives considered

- **Always explicit manager rows.** Every reorganization becomes a mass edit, and a new head does not become the team's manager until someone remembers.
- **Always derived from the unit head.** Cannot express a person who reports to someone outside their unit.
- **Position-to-position hierarchy.** Requires positions for everybody (ADR 0017).
- **`org` owning headship, assignment and reporting line.** `org` would import `people` while `people` needs units and jobs.
- **Giving the Substitute the team's data.** Holiday cover would become broad personnel access.

## Consequences

- Appointing a head changes who manages everyone in `unit_head` mode in that unit, so the appointment command shows an access diff before it is applied.
- The dated edges between managers and reports may be kept as a projection with validity intervals, rebuilt on write; it is never authoritative.
- In Brazil a non-occasional substitution may entitle the substitute to the substituted person's pay; an acting appointment is published as an event for payroll and listed for specialist validation.
