# 0081 — Pre-hires and former workers act through an Actor Stage until Guest sessions exist

Status: accepted, 2026-11-14 (amends ADR 0008)

## Context

A pre-hire must send data and documents and sign a contract before being an employee; a former worker keeps the right to their payslips and documents. Both were meant to be Guests, but the Host has no Guest sessions, no public routes and no mail seam. What does work today is a Host User invited by hand and linked to the Person. The standalone Host gives any registrant the `viewer` Role, which holds `huvela.self.use`, `huvela.team.use` and `huvela.directory.view`, so a linked pre-hire or leaver would see the directory, team pages and everything self-service offers employees.

## Decision

- HR-assisted entry always works: HR enters data, uploads files and stores signed scans. Nobody accepts a document on someone else's behalf.
- An Organization may opt in to **an early linked Host User** for pre-hires, and may keep a leaver's link alive for a configured period.
- The `access` kernel computes an **Actor Stage** for every linked actor from the relationships of their Person: `pre_hire` when none has started, `former` when all have ended, `worker` otherwise. Under `pre_hire` and `former` every capability is denied unless it was registered as allowed for that stage. Hiring participation is the only thing registered for `pre_hire`; own documents, payslips, data-subject requests, the exit questionnaire, returns due and Alumni Membership for `former`. Pages cannot forget the rule because it is not theirs to apply.
- Hiring pages are written against one participant facade that resolves from a linked Host User today and from a Guest grant later, so the Guest link changes authentication and nothing else.

## Alternatives considered

- **Wait for Guest sessions.** Every hire stays on paper and no page is ready when the Host delivers.
- **Restrict in pages, or rely on empty populations.** One forgotten route shows the directory to someone who may never join.
- **A dated self Grant instead of a stage**. It keeps ADR 0008 unchanged, but a Grant adds capability and cannot take away what the Host Role already gives.

## Consequences

- ADR 0008 gains the Actor Stage as part of the access context; every capability declares the stages it is allowed in (default: `worker` only).
- Huvela cannot confine a Host User in other apps of the same Host; the opt-in screen says so.
- The link is ended automatically when a hiring is cancelled, and the `former` stage ends when the configured period does; delivering the documents at the end of a relationship never depends on the login.
