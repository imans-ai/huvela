# 0100 — A review is composed from relations and instruments and stored in per-review Collections

Status: accepted, 2026-11-14

The product scope lists 90, 180 and 360 degree reviews, reviews by competencies and reviews by goals as separate capabilities, and some products build them as separate types, others as one flat list of weighted questions. The questionnaire engine (ADR 0009) admits a Person once per Collection and knows nothing about who is being reviewed.

A **Review Template** has immutable published versions and is a composition: **sections**, each of one instrument (`competencies`, `goals`, `questions`, `overall`, `potential`), and **relations** (`self`, `manager`, `peer`, `report`, `other`), with a matrix saying which relation answers which section and with which weight. "90", "180" and "360" are shipped presets of this one model. A **Review** is about one Employment Relationship in one Cycle. When its answering stage opens, performance generates one form per relation group from the pinned template, the competency profile resolved for that relationship and the goals snapshot, publishes it as a Questionnaire under a key derived from the hash of the form's shape, and opens **one Collection per form per review**: an identified one for `self`, an identified one for `manager` (and for a `previous_manager` contributor), and one anonymous Collection for `peer`, `report` and `other` together, with `relation` as its only group dimension. Texts, anchors and scale points are copied into the definition, so a closed review always shows what was asked, whatever the library says later. Performance keeps the process (`review`, `review_rater`, stages, results); the engine keeps the answers.

A cycle pins its template version at launch and never migrates. Weights, items, scales and disclosure never change after launch; dates, population and raters may.

## Considered options

- **A "subject" on the Collection**, so one cycle-wide Collection holds answers about many reviewees. It puts reviewee semantics into a kernel that is meaning-free by design, makes every aggregate need per-subject suppression, and lets one rater's anonymous writing be linked across reviewees. Recruiting asks the kernel for an "about" subject for identified scorecards; if that lands, performance still keeps per-review Collections for anonymous input.
- **Answers in performance's own tables**, using the engine for form definitions only. Rebuilds anonymous storage and suppression, the two things ADR 0009 exists to get right once.
- **One superset form with items hidden per person.** "Hidden" in the engine means retired for everybody; aggregates would mix meanings and the form would leak other Jobs' competencies.
- **Review types as separate features.** Every new combination (a 180 with upward feedback, a 360 without ratings) becomes a new type.

## Consequences

- A cycle of five hundred people opens about fifteen hundred Collections and many Questionnaire keys; both are cheap, and the key is content-addressed so identical forms share one.
- All anonymous relations of a template answer the **same** form, because one Collection has one Questionnaire version. Relation-specific anonymous forms need an admission-bound item set in the kernel and are deferred.
- The engine must gain: drafts and revisions for identified admissions, an explicit "not applicable" answer, withdrawal of an unanswered admission, exact sums in aggregates, and redaction of one free-text answer by an opaque handle.
- Performance enforces deadlines and chooses the grouping it asks the engine for; the engine learns neither stages nor relations.
