# 0114 — Access to goals: visibility levels, `performance` for person goals and every assessment, classes released per capability

Status: accepted, 2026-11-14. Amends ADR 0008; reuses the Involvement Rule of ADR 0071.

## Context

Goals mix two kinds of record. A company or unit goal is a business record that most of the Organization should see; a person's goal, its notes and its assessment are `performance` data. ADR 0008's derived rules do not reach `performance`: the Self Rule and the Reporting-line Rule carry fixed class lists without it, on purpose, and a capability registers only the reach of each rule. Contributors, the people who report a Key Result's value and the manager of someone who left need access without a Grant. Public individual progress with notes is the surveillance the product scope refuses.

## Decision

- **Data Classes.** A goal owned by an Employment Relationship, with its Goal Updates, comments, evidence and Goal Results, is `performance`. A goal owned by the Organization or a unit, its updates, Indicators and Readings are business records with no Data Class. **Every assessment** (self or reviewer) is `performance` about the person assessed, the owner or the accountable, whatever the goal's owner kind, and is stored apart from the goal.
- **Three visibility levels**, one predicate inside `goals` used by every query, count, map cell, statistic, export, notification render and event: `organization` (everyone who may use goals), `restricted` (the people involved, the owner's or accountable's management chain, Goals Stewards whose Grant covers it, and for a unit goal the members of the owning unit) and `confidential` (the people involved, the chain, named viewers and holders of a Grant-only capability; absent from lists, counts, the map, statistics and events for everyone else). Collective goals default to `organization`, person goals to `restricted`.
- **What colleagues see** of an `organization`-visible person goal: the definition, Key Result values and progress, the declared status and links, until the cycle enters closing; never notes, comments, evidence, assessments or the outcome.
- **Authority is as of today.** A former manager keeps nothing, except two Involvement roles: the author of one hand-over note within 30 days of the change, and the assessor of record of someone whose relationship ended, until the cycle closes.
- **No person goals where the `performance` trait is off.** A contractor or an external worker may be a contributor or a Reporter of a collective goal, never the owner of an individual goal.
- **Asked of the `access` kernel:** (1) a capability may release extra classes on a derived rule (`huvela.goals.use` releases `performance` to the Self Rule and the Reporting-line Rule), from a kernel-held list of area-released classes; (2) the Involvement Rule registration that ADR 0071 specifies; (3) a read of the units and Legal Entities an actor's Grants cover for a capability, so that records with no person subject can be scoped.

## Alternatives considered

- **All goal data as `performance`.** Company goals would sit behind Grants and alignment would be impossible.
- **Adding `performance` to the manager class list.** Would open every future review, calibration note and 1:1 to every manager.
- **A kernel concept of non-person subjects with an audience.** The kernel would model something only this area owns; the narrow Grant-scope read is enough.
- **Two visibility levels**. A restricted unit goal is naturally visible to the unit; an acquisition or a restructuring needs something narrower.
- **Person goals public by default.** Narrowing later does not pull copies out of exports and inboxes.

## Consequences

- The predicate is tested as a table of role, level, owner kind and lens; a Ritual never widens access.
- Notifications store references and render titles at read time through the predicate.
- Performance will need the same released-class mechanism; it is asked for once.
