# 0150 — Occupational health and safety: an administrative layer over a transcribed exposure register

Status: accepted, 2026-11-14

## Context

Occupational health and safety is a chain: the Establishment and its activity, the group of people exposed to the same conditions, the hazards and controls a safety professional assessed, the medical monitoring a physician prescribed, and the events, evidence and filings that follow. The assessment and the clinical work are done by legally qualified professionals, usually in their own systems or on paper, and a small company receives signed PDFs from a provider. HR products either ignore the area or keep a list of exam dates on the employee, from which nothing can be derived: which exam a person needs, which training, which equipment, whether hazard pay is due, what to report to the authority. Inferring risk from the job title is a standing failure in Brazil.

## Decision

Huvela is the administrative layer of the area and holds a **transcribed exposure register**.

- An **Exposure Group** at an Establishment describes the activities actually performed and lists **Hazards** with official agent codes, evaluation, controls and, for each fact, the **Technical Document** version it was copied from and the professional who signed it. Groups are versioned on a Timeline; a new version is applied to the people assigned through a Group Revision with a preview, never silently.
- A person is in a group through an **Exposure Assignment** on the safety area's own Timeline, several at once when the work calls for it. Mapping rules over Establishment, unit, Job, Function and Position only propose; a safety professional confirms, except when a single rule matches the group the person is already in. A hire or a Movement opens an Exposure Review at decision time, before its effective date.
- A person nobody has assigned is `unknown`. "No harmful agent" is an explicit conclusion with a source document.
- Requirements (exams, trainings, protective equipment, instructions to acknowledge), the exposure facts a filing needs and the conditions for hazard pay derive from confirmed assignments and from rules that name their source: the Country Pack, a Technical Document version, or the Organization.
- Huvela never assesses or grades a risk, never authors a risk inventory, a health-monitoring programme or a technical report, never issues a fitness certificate, never holds a medical record, and never concludes by itself that hazard pay is due or that protection neutralises a hazard. A risk level, an "effective protection" and a hazard-pay conclusion exist in Huvela only as statements of a named document.
- Huvela records and warns; it does not enforce. A clearance says that the recorded prerequisites of an activity are met, not that the work is safe or physically prevented.

## Alternatives considered

- **Administrative layer only, requirements by Job.** Cannot tell two people with the same Job and different work apart, cannot supply exposure facts to a filing or dates to hazard pay, and encodes the inference the law warns against.
- **A fuller SST system** (risk matrix, authored programmes, the clinical record). Makes the product answer for engineering and medical content, needs custody of clinical records for decades and key management the Host does not offer, and competes with the systems professionals already use.
- **Exposure as a fact group of `people` Movements.** HR would choose a technical conclusion in a personnel form, and a revised technical document would require hundreds of personnel acts.

## Consequences

- A small company transcribes one group per kind of work from its provider's document; until then requirements that depend on exposure show as unknown, and statutory requirements that do not (an admission exam) still apply.
- Depth is one schema with nullable fields and a completeness profile per use; transmitting exposure facts through Huvela demands more than computing requirements.
- Adding a stated risk level or an authored action plan later is additive; a computed score would be an unsourced professional conclusion and is excluded.
