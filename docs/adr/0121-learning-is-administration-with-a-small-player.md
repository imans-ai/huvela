# 0121 — Learning administers training and plays a few content kinds; the record is immutable and claims nothing legal

Status: accepted, 2026-11-14

## Context

An HR suite must own who was trained in what, when, by whom, with what result and for how long it counts. A learning management system also hosts and runs content: packages, attempts, grading, authoring. Every benchmark that has one sells it as a separate product; a mature one shows what it takes and still has no validity, recertification or legal evidence. NR-1 asks of a training record things no player proves: content, hours, date, place, instructors, a technical responsible and two signatures.

## Decision

- `learning` administers learning wherever it happens (classroom, external course, a link, another system) and has a small player for a closed list of activity kinds: a document, a link, a video, a quiz on the questionnaire engine. Classroom delivery is a Training Session with attendance per date and practical sign-offs. Anything else arrives through a content-provider port (`launch`, `outcomes`); SCORM, LTI and xAPI are later adapters behind it.
- A Learning Item has immutable versions made of ordered activities; a blended training is one item with one certificate. People in progress keep their version.
- Completion is an immutable **Training Record** that snapshots programme content, hours in person and at a distance, dates, place, instructors and the technical responsible. A correction supersedes; nothing is reset or deleted.
- Each activity kind records what it can prove (an Acceptance, a confirmation, a scored attempt, attendance recorded by the instructor) and no more. The certificate is a generated Document whose required signers sign through the `documents` kernel in the app, through a signature provider, or on a scanned hand-signed copy, which is the default for a person without a login. The product lists which required items are present and never states that a record is sufficient for an inspection.

## Alternatives considered

- **A full LMS.** A second product inside HR, with a security and maintenance surface (uploaded packages, authoring) unrelated to the record an employer must keep.
- **Administration only.** "Read the policy and answer five questions" would have nowhere to live, and distance training would have no record of its own.
- **Completion as a recalculable state.** A reset or a new version would erase what an inspection asks for.

## Consequences

- A customer with a large content library connects it through the provider port and still gets one catalogue, one record and one compliance read.
- The questionnaire engine needs only the changes ADR 0074 already asks for; a quiz retake is a new "about" subject in the same Collection.
- `documents` gains required signers on a Document version and an Acceptance recorded on behalf from a scan.
