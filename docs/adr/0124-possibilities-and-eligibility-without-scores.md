# 0124 — Career possibilities are computed and promise nothing; eligibility is shown with its reason; nobody is ranked for fit

Status: accepted, 2026-11-14

## Context

The product scope asks for career paths "without promising promotions" and for matching people to opportunities without excluding anyone automatically. ADR 0073 forbids marker-based exclusion and ranking by score in recruiting. A list of "people who may fit" makes everyone missing from it look unfit; a percentage of readiness reads as a forecast; a hidden eligibility rule is a silent exclusion.

## Decision

- `career.possibilities` is a read, never stored: `org`'s typical next Jobs, Jobs of the same family and rank, and curated **Career Links** (additions and suppressions), each with its reason in words and compared with the person through `competencies.compare` and the Certifications the target Job names. Education, experience and languages are shown as the Job states them, with no verdict. No date, probability, percentage or count of expectations met. The page says: "A possibility is a way to prepare. It is not a vacancy, an offer or a promise of promotion or pay."
- Internal eligibility is a closed set of rules an Organization may switch on (months in the Job, months in the Organization, trial over, relationship kinds, same Legal Entity, not under notice), counted in calendar months so that no leave stops the count. A person who does not meet one sees the Posting and the reason and may ask the Opening's recruiter, never their manager, for an exception. Disciplinary, performance, absence, health and protected data are never a rule.
- "Suggested for you" is shown to the person in groups named by the reason, with no score. There is no "people who may fit". A host or career administrator has only a logged filter over people who opted in to be discoverable, by criteria the user types, listed alphabetically.
- Review results, potential, placements, exit-risk judgements, succession data, absences, age, health, discipline, protected characteristics and pay are never an input to a suggestion or the filter.

## Alternatives considered

- **Curated edges only** or **derived only.** The first is never maintained; the second cannot hide a nonsense edge.
- **Observed moves ("people like you moved to...").** Small sites cannot meet a minimum group, and past moves replay past bias.
- **Eligibility that only flags, with everyone allowed to apply**. An internal tenure rule is a published policy; showing it with a human exception keeps it contestable without pretending it does not exist.
- **A fit score for hosts and planners.** A profile of professional aptitude used to choose people, with the review and contest duties that brings and little evidence it helps.

## Consequences

- Recruiting shows a not-eligible internal Posting with its reason instead of leaving it out.
- A Movement that starts from an Opportunity Participation does not restart the months counted by eligibility.
- Adding a recommendation for hosts later is a new decision with its own privacy review.
