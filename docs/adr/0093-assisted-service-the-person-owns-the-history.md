# 0093 — Assisted service: the Person owns the history, and delivery is a recorded fact

Status: accepted, 2026-11-14

## Context

Many operational workers have no corporate e-mail and no Host user, and the Host cannot yet provision users, sign people in without e-mail, or serve Guest or device pages. The market's shortcuts (a status page behind a protocol number, WhatsApp with a CPF and a PIN, a shared login) expose HR matters on shared devices. Waiting for the Host would leave a plant with paper outside the system. A service desk that only knows "the user" would also lose a person's history the day they finally get a login.

## Decision

- **Every record of the `services` area is keyed to the Person and the Employment Relationship, never to a Host user.** When a Person is later linked to a user, their Service Requests, Replies, letters and Appointments are simply there.
- **Assisted service is a first-class path.** An agent opens a Service Request on behalf of a person at a counter, on the phone or from paper; the worker is the requester, the agent is recorded as the opener, and the Request Origin is derived from the operation, not typed. A manager may open on behalf only where the Service allows, never a restricted one.
- **Delivery is a fact separate from the message.** A Reply to someone without a login waits in a "to tell" worklist until an agent records that it was told in person or by phone (or that an attempt failed). Printing alone delivers nothing. Only a delivered Reply stops the first-response target.
- **A Protocol Number identifies a record and authorises nothing.** There is no status page reachable by a number or a QR code.
- **A Contact Preference** per Person says how they want to hear back; "through my supervisor" exists only by the person's choice, produces a content-free "please go to HR" list, and is never used for restricted requests.
- **The kiosk as a self-service point is designed and waits**: it needs a device session owned by the `access` kernel with `timeclock` as the verifier, an allow-list (own non-restricted requests, kiosk-allowed Services, Articles, non-restricted booking), and the Host's device route. A badge and assisted service remain alternatives to the PIN.
- **Actor Stages**: a pre-hire gets no Services; a former worker gets only Services and Articles that opt in.

## Alternatives considered

- **Wait for Guest sessions or sign-in without e-mail.** Leaves the workforce the area exists for unserved.
- **A status page by protocol number, or messaging apps as identification.** Numbers are guessable and the status itself is HR information.
- **A delivery flag on the message.** Cannot represent a printout followed by a real conversation, or a failed attempt.
- **Letting the manager act for the worker everywhere.** Makes the manager the gatekeeper of pay questions and confidential matters.

## Consequences

- The desk needs an intake screen and a "to tell" view from its first release.
- Reports separate requests by Request Origin, so assisted service is visible.
- Until the Host offers the seams, a worker without a login depends on a person at HR; the design says so instead of pretending otherwise.
