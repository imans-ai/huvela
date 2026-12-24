# 0152 — The clinical line: what Huvela never stores, and who may hold the clinical class without being a clinician

Status: accepted, 2026-11-14

## Context

ADR 0008 separates `health_occupational` (fitness, restrictions, dates) from `health_clinical` and keeps the second out of the administrator profile and of break-glass. ADR 0032 let a non-clinical person review medical certificates and left it to the owner of the clinical class, the health areas, to confirm or withdraw that. The area also meets clinical data it cannot avoid: the statutory accident report requires a diagnosis code, and a quota assessment rests on a medical report. Free-text fields are where clinical reasons leak into administrative records.

## Decision

- **Never stored**: the clinical reason of a restriction or of an "unfit" conclusion, exam results, anamnesis, the medical record, individual measurements. The medical record stays with the physician or clinic; Huvela holds a custody pointer.
- **`health_occupational`**: an exam's purpose, dates and appointment; the **Fitness Determination** (the country's official conclusion, its scope and date); procedures required and performed; **Work Restrictions** as functional statements generated from a typed Catalog value, with no reason field; the fitness certificate file, raised to clinical when flagged; the identity of an injured person and the injury coding of an accident.
- **`health_clinical`**, each in a separate record: the medical certificate of an absence, the medical attestation and diagnosis code of an accident report, a procedure's result indicator when a filing through Huvela needs it, the disability characterisation report.
- A person's Exposure Assignment is `employment`: it describes the work.
- The person reads everything of their own that Huvela holds.
- A non-clinical person may hold `health_clinical` only as a **Designated Reviewer**: a named Grant that ends within twelve months, over a stated population that excludes the holder and the holder's reporting line, effective after a confidentiality Acceptance, reaching one named operation (certificate intake, or completing the clinical section of an accident report), one file at a time, with every open logged and counted for the privacy officer. An Organization may forbid it; the worker is always told who can open a file and may hand the document to the physician instead.
- The fitness result is stored as the country says it and read as `fit | restricted | unfit | pending | unknown`; "restricted" is a fit conclusion with restrictions in force and is never sent to an authority as a third value.

## Alternatives considered

- **Clinical data only for clinicians.** Most customers have none; certificates and accident attestations would travel by messaging app and the statutory report could not be completed.
- **A certificate without a diagnosis code as occupational data.** The file still shows the specialty and often the condition.
- **A clinical module for the in-house physician.** See ADR 0150.
- **Free text for restrictions.** A diagnosis typed once cannot be recalled from exports and notifications.

## Consequences

- Holding the clinical class opens nothing by itself: a Grant must also carry the capability of the operation (ADR 0008), so the certificate reviewer cannot open an accident attestation.
- Managers and safety staff act on restriction statements and clearances; nobody outside the health professional and the adaptation handlers sees why a plan was opened.
- The certificate file follows the retention of the absence, not the decades of a medical record.
