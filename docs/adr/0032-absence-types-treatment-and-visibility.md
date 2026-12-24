# 0032 — Absence Types, pinned treatment, and who sees what of a leave

Status: accepted, 2026-11-14

## Context

The same absence may interrupt or suspend the contract, be paid by the employer or by social security, count or not for seniority, vacation and the annual bonus, and all of that depends on dates and on a later decision by a third party. Existing products put it in flags a customer edits on the leave type. An absence also carries the most sensitive data an HR system holds: that someone is sick or pregnant, and a medical certificate that may name a diagnosis. In small Brazilian companies the personnel department, not a physician, receives the certificate.

## Decision

- An **Absence Type** is an area record that references a Catalog item: statutory types come from the Country Pack (immutable, with legal source and official code), Organization types from the customer. Each has one **category** from a closed core list, which drives labels, analytics and the visibility floor and never a legal effect.
- The **treatment** of a segment (contract effect, payer, what it counts for, provisional or final) is answered by the Country Pack and stored on the segment as a snapshot with its pins. A later decision re-asks the pack and writes a Correction. An Organization type declares its effects from a small closed set instead.
- Three layers of confidentiality:
  - dates and "away" are `time`;
  - the identity of a health type, the administrative facts of a certificate, benefit and return cases and a pregnancy notice are `health_occupational`;
  - the certificate file, a diagnosis code and the link between two spells of the same cause are `health_clinical`, in a separate record, reachable only under the Permission `huvela.time_off.certificates_review` together with a Grant that carries the class.
- A line manager sees dates and the expected return, and the type only when the type's visibility says so; the core forces "dates only" for sickness and work accident. `people.status().away` is viewer-aware and carries no reason. The directory shows "away until" under an Organization setting.
- A diagnosis code is never required, never an approval fact, never in a notification, a file name or a search index.

## Alternatives considered

- **Flags on the type.** A customer could turn statutory vacation into working days or make an accident leave unpaid.
- **The category deciding effects.** Countries differ inside one category.
- **Certificates only for health professionals.** Most customers have none; the certificate would travel by messaging app instead.
- **A diagnosis column on the absence.** It would leak into exports, manager routes and filings.

## Consequences

- The reviewer of certificates may be a non-clinical person holding an explicit Grant; every open is access-logged and the worker is told who may open the file. The health areas, which own `health_clinical`, may narrow this (ADR 0152).
- Payroll staff need `health_occupational`: the payer of a segment already tells them who is on a medical leave.
