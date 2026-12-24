# 0072 — Candidate privacy: three legal bases, a consent record, one retention clock per Candidacy

Status: accepted, 2026-11-14

Candidate data has no retention period in Brazilian law, so a conservative and short period is advisable. An application may not be presumed to authorise open-ended contact. Existing products keep candidates forever or behind a single "consent to keep data" checkbox with no text, date, expiry or revocation. ADR 0011's retention record is one per Person, processing activity and Legal Entity, with a legal minimum from the Country Pack that an Organization may only extend.

- **Three situations, three bases.** An application to an Opening rests on steps prior to a contract. Staying in a talent pool after the process rests on a separate, opt-in consent with an expiry and a renewal request (a Legal Entity may record a legitimate-interest assessment instead, with an easy opt-out). A sourced or referred prospect who has not applied rests on legitimate interest, with a privacy notice due within a deadline and disposal when unanswered.
- **The Consent record proves consent by an Acceptance or by evidence.** The governance area's Consent record also stores the exact text version, who gave it (the subject or a guardian), the means (`acceptance`, `guest_link`, `public_form`, or `recorded_by_staff` with a required evidence Document) and an expiry; withdrawal or expiry ends the purpose. The foundation's "consent records reference an Acceptance" becomes "an Acceptance or evidence", because a candidate cannot sign in.
- **One retention clock per Candidacy.** A retention record may name an instance. A Candidacy's selection record stays in ordinary use for an operational window after it closes, is then restricted, and is disposed of when its period ends, whatever the same Person's other Candidacies do.
- **Default periods are policy, not law.** A pack ships a default period next to the legal minimum (zero for candidates), flagged as awaiting validation; an Organization may lower it to the minimum or raise it and confirms it before recruiting at a Legal Entity. The core ships no number.
- **Contact Suppression.** An erasure or an objection leaves an Organization-wide salted digest of the person's contacts so that sourcing, imports, pool invitations and referrals do not bring them back; it never blocks the person's own later application.

## Considered options

- **Talent pool on legitimate interest by default.** Common outside Brazil; for Brazil the pool is treated as optional processing that needs its own statement.
- **One clock per Person and Legal Entity.** A person who applies every year would keep every old Candidacy alive, and a new application would revive restricted records.
- **Recruiting keeping its own periods outside the kernel.** Splits the evidence of the retention policy between two modules.
- **Fixed numbers in the core.** No number is defensible across countries, and the Brazilian one is not validated.

## Consequences

- Changes to what is built: the governance area's Consent record (means, evidence, expiry, purposes owned by an area), and record instances and a default period in the `privacy` kernel.
- A consent recorded by a recruiter is a staff assertion with evidence, and is labelled so wherever it is shown.
- A restricted selection record is absent from history and counts; a re-applicant's earlier process is read only with a logged reason.
