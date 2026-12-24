# 0131 — Climate surveys are anonymous only, with product-fixed breakdowns and minimums

Status: accepted, 2026-11-14

## Context

HR suites let the administrator choose between anonymous, confidential and identified surveys, lower the threshold to three, filter results by any employee attribute and, in one case, let a respondent tick a box to be identified. Each option is a way for a promise of anonymity to fail, and a promise broken once ends honest answers for years.

## Decision

- In the `climate` area every climate, pulse, eNPS and journey survey and the Suggestion Box is `anonymous`. `confidential` is not offered; `identified` exists only for `custom` forms, labelled as such. A Respondent cannot attach their name to an anonymous response. The promise shown before answering is fixed product copy.
- The minimum group size in `climate` is 5 and cannot be lowered; a Reporting Group needs 7 (10 in a Series repeating more often than every 90 days); a breakdown by a personal attribute, comments per question and the exit survey need 10; a cell under 10 answers shows three bands only.
- Breakdowns come from a product-fixed catalogue of Group Dimensions (the unit tree with small units merged into Reporting Groups before opening, Legal Entity, Establishment, Relationship Kind, tenure band, work arrangement, and shift and job family when their areas provide them). No protected characteristic, sex or age is ever a breakdown, and `climate` never reads the protected records of ADR 0014's personal data map.
- Across Rounds, one Reporting Group map is reused within 180 days and a Round whose audience or groups differ from a recent one by fewer than the minimum is refused.

## Alternatives considered

- **Confidential mode with a release procedure.** Respondents cannot tell it from anonymous, it stores identifiable opinions, and any release procedure is the single point that destroys trust.
- **A floor of 3, as the engine allows.** A cell of three on a shift is identifying whatever the arithmetic says.
- **Demographic breakdowns from the Voluntary Self-identification record, or from optional questions.** The first writes a protected value beside a person key outside the protected class; the second is the same quasi-identifier under another label. A dedicated inclusion survey is deferred to the analytics area.

## Consequences

- Small Organizations and small teams get the total, or nothing; that is intended.
- An Organization that needs individual follow-up uses another process (the HR desk, the ethics channel, a 1:1), never a survey.
