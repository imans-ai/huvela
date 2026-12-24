# 0154 — A psychosocial risk assessment is anonymous, group-level and concluded by a professional

Status: accepted, 2026-11-14

## Context

Work-related psychosocial factors (overload, lack of support, harassment, unclear roles) are part of the occupational risk inventory, in Brazil expressly since 2026. Vendors answer with a questionnaire whose score becomes "the risk", sometimes with alerts about individuals. That confuses three things the law keeps apart: the organisation of work (the object), a climate survey (another purpose and another promise to respondents) and a person's mental health (never the employer's to measure). No instrument is mandatory, the known ones are licensed, and a questionnaire alone is not the evidence an inspector expects. Huvela already refuses to grade a risk (ADR 0150) and has an engine whose anonymous mode cannot be undone (ADR 0009).

## Decision

- A **Psychosocial Assessment** belongs to `safety` and to the risk inventory. It collects only through the questionnaire engine in `anonymous` mode, with reporting groups fixed when the collection opens, no demographic items, no free-text item, and a minimum of ten respondents per group that an Organization may lower to no less than five. Groups below the minimum are merged upward before opening; a population too small for any group is assessed by a qualitative method recorded with its evidence.
- Huvela ships factors, a template format and a loader, and no instrument.
- Huvela shows descriptive aggregates. The responsible professional attaches complementary evidence and records the **Psychosocial Conclusion** per group and factor, on the scale the risk inventory declares. No scale turns a score into a level.
- The assessment never writes the exposure register. A conclusion becomes a hazard row only when a new version of the signed risk inventory states it and a Group Revision transcribes it.
- No table of the assessment has a person key; no conclusion, hazard row or Action may reference a person or a complaint; participation is shown as a rate.
- A climate survey is never the assessment and never shares a collection with it; its released aggregates may be cited as complementary evidence by reference.
- Managers and the committee see a summary the professional releases, not item aggregates.

## Alternatives considered

- **`confidential` mode with restricted access.** The answers are about one's own manager, inside the employer's system; the respondent link would exist.
- **A computed risk level from an instrument's bands.** Makes the product the author of an assessment it is not qualified to sign, and freezes one instrument into the model.
- **Reusing the climate survey.** Breaks the purpose stated to respondents and is a known error.
- **A lower minimum (the engine's default of five everywhere).** Plant shifts and small units are where one known colleague is identifiable; ten is the default and five the floor.

## Consequences

- A company of eight people gets no questionnaire, only the qualitative record.
- Results cannot be re-cut after the fact, by design.
- Customers load an instrument they are licensed to use; the demo sample says it is not validated.
