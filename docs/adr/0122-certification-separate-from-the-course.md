# 0122 — A person holds a Certification, not a course; safety owns the legal parameters, learning the evidence

Status: accepted, 2026-11-14

## Context

Mandatory training needs validity, renewal, equivalence (a certificate from a previous employer, a longer course that covers a shorter one), initial versus refresher content, and extraordinary events that create a new duty while the old proof is still in date. Products that put a validity on the course cannot express any of these. In Brazil NR-1 lets an employer reuse or convalidate earlier training, with the validity counted from the oldest training reused, and requires retraining after a change of risks, a serious accident or a long absence. The design of the safety area had it own Training Standards, compute which standard a relationship needs and from which date a completion counts, and expect exactly one provider of training evidence.

## Decision

- A **Certification** is a named proof. A Learning Item grants it as `initial` or `refresher`; a **Training Recognition** accepts earlier training, keeps the original dates and issues the employer's own certificate; a **Certification Holding** records that a Person holds it, certified by a Legal Entity, from a date until a date. A renewal is a new holding; validity never stacks.
- A requirement asks for a Certification, never for an item.
- A Certification is **bound** to one safety Training Standard by code, or unbound. Bound, it stores no hours, validity or triggers: they come with each requirement from the safety area, and `learning` registers as the provider of `safety.trainingEvidence`. Unbound, it carries its own validity and `learning`'s own Certification Requirements.
- Nothing suspends a holding automatically. An extraordinary event makes the requirement unmet: the safety area states `completedOnOrAfter` for a bound Certification, a Retraining Trigger does the same for an unbound one, and the compliance read answers `eventual_due` while the holding stays active. Suspending or voiding a holding is a person's act with a reason.
- A holding of an employer-scoped Certification never counts for another Legal Entity without a recognition. Permission to do risky work is the safety area's `clearance`, never a holding.

## Alternatives considered

- **Validity on the course.** No equivalence, no "still valid but not enough", and a new course version changes what people hold.
- **A competency of kind certification with dates.** A legal record becomes a level.
- **Automatic suspension on a trigger.** One mis-scoped procedure note grounds a plant, and history says a valid certificate was not valid.
- **Legal parameters stored in learning for safety items.** Two catalogues drift, and a certificate states a period the safety area no longer uses.

## Consequences

- One matrix, one reminder and one certificate serve safety and non-safety training.
- The Brazil pack of `learning` ships the NR-1 mechanics of the record (certificate fields, signers, distance-delivery checks, log retention) and no NR hours or periodicities.
- The design of the safety area had its own Recognition decision; here it is `learning`'s record, decided for bound Certifications by the safety professional.

## Amended (2026-11-14)

`learning` is the only store of training evidence. `safety` registers a requirement source (`learning.registerRequirementSource`), reads `learning.certificationStatus` and calls `learning.raiseRetraining`; there is no `safety.trainingEvidence` provider, no interim store and no adoption. Statutory content ships as the pack's statutory Certifications; there is no Training Standard entity.
