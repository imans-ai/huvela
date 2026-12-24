# 0142 — A Read Confirmation is not an Acceptance; addressed, opened, confirmed, accepted and attested are different facts; reading data is aggregate

Status: accepted, 2026-11-14

## Context

Organisations want "confirm that you have read this" on announcements. Huvela already has Acceptance in the `documents` kernel, which is Evidence with a content hash, and in Brazilian Portuguese "ciência" names its acknowledgement level. Many products blur delivered, viewed and confirmed, and some show authors a "viewed by" list. There is no general authority to monitor employees. Many operational workers cannot sign in at all, and no external channel exists, so nothing is ever "delivered".

## Decision

- A **Read Confirmation** is an operational record owned by the intranet: a Read Confirmation Request stored per addressed Person at publication, and the person's confirmation of a named version. It is not an Acceptance, is not in the Evidence chain and is never a consent. In pt-br it is "confirmação de leitura", never "ciência".
- Anything that must bind a person is a Policy Document with Acceptance; an announcement links to it and shows the reader's Acceptance state. The announcement form does not offer two levels.
- Five facts stay apart in storage, on screens and in exports: **addressed** (a request exists), **opened** (the person opened the version), **confirmed** (the person confirmed it, personally or on a kiosk), **accepted** (an Acceptance exists in `documents`), **attested** (a supervisor recorded that named people were told in person). Nothing is called delivered. An Attestation never closes a request and is never added into confirmed; the person sees it and may dispute it.
- A request is created for people who enter the Audience later only until the announcement's enrolment date; a person who leaves the Audience is released; a person keeps read access to the versions they were asked to confirm while still a worker. A confirmation-required announcement addressed to fewer than three people is refused.
- **Individual opens are shown to nobody but the person**, stored as a date and deleted 90 days after expiry. Individual lists exist only for confirmation-required announcements, as pending or confirmed without instants, to publishers within their Grant population and to a line manager for direct reports.
- Aggregates show addressed, with a linked sign-in, opened, confirmed and attested side by side. Breakdowns by one organisational dimension exist only at fixed checkpoints, with cells under five suppressed, and not at all for an Audience under ten.
- Refused by design: "opened by" lists, time to read, rankings of readers or posters, engagement scores, and any use of these records by performance, pay or analytics beyond the aggregate query.

## Alternatives considered

- **Every confirmation as an Acceptance.** The Evidence chain fills with canteen notices and the real Acceptances lose weight.
- **Both levels on the form.** Authors would pick the light one for the document that needed the strong one.
- **Counters only, no per-person open.** The unread state and the banner could not work.
- **"Opened by" lists.** They are a monitoring record and a lever for pressure, and cannot be taken back once customers rely on them.
- **Attestation closing the request.** A supervisor's tick would stand in for the worker's own act and could fabricate reach.

## Consequences

- A low confirmation rate at a plant is shown next to how many people there have a sign-in.
- Safety rules that need proof go through Policy Documents, which the editor prompts for.
- These records form their own Data Class, held by no Access Profile beyond the person's own.

## Amended (2026-11-14)

Managers and the publishing team must be able to tell, for announcements that people must confirm, who has not opened it yet and who opened it and did not confirm. This overrides, for those announcements only, the line above that individual opens are shown to nobody but the person and that individual lists carry only pending or confirmed.

- For a **confirmation-required** announcement, the list shown to the publishing team (within their Grant population) and to the line manager (current direct reports as of today) has one state per addressed Person: not opened yet; opened, not confirmed; confirmed; told in person; not applicable. A person who cannot sign in, who is away or who was told in person is shown as that, never as "not opened".
- The reader is told **before opening**, on every surface that leads to the announcement, that opening and confirming are visible to their manager and the publishing team, without dates. "Opened" is the person opening the full view after that notice and nothing else. The notice shown follows a flag stamped on the request at publication.
- Only the state is shown: never a date, an order or a time to confirm; one announcement at a time, never one person across announcements; no export, no outbox event, nothing on the Person Record, nothing for analytics, performance, pay or discipline; every reading of the list is access-logged.
- The opened state is told to others only while the request is pending and the announcement has not expired. The stored open keeps its own short retention (deleted 90 days after expiry) and never takes the confirmation's.
- The detail is on by default. An Organization or a Legal Entity may switch it off and a Country Pack may force it off; off takes effect at once, on only for announcements published afterwards. It does not apply to announcements addressed to fewer than ten people.
- When the announcement links a Policy Document, the same list shows each person's Acceptance of its current version as accepted, pending or not required, read at view time from `documents` and never copied; the two facts stay labelled apart.
- Confirmation cannot be added to a published announcement and always passes review, so that it is not used as a pretext to see who opened something.
- The records stay in their own Data Class, held by no Access Profile; the list is a fixed projection of the area's entry point.

Everything else in this ADR stands: announcements without confirmation have no individual reading data for anyone but the person; no "opened by" lists, time to read, rankings or engagement scores; a Representatives' Board has no reading data and carries no confirmation-required announcement; aggregate floors and checkpoints are unchanged.
