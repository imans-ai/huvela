# 0092 — One Service Request lifecycle; closed is final; service levels are internal targets in business days

Status: accepted, 2026-11-14

## Context

A simple helpdesk may let any status move to any other and never clear the resolution date on a reopen, with "resolved before the deadline" as its only measure. Commercial service desks measure several clocks in working hours with pause conditions. No HR product reviewed documents service levels at all. An internal service level must not be presented as a legal deadline. The `calendar` kernel knows days, not hours, and ADR 0012 requires "due" and "overdue" to be right even when the scheduler stalls.

## Decision

- **States**: `open`, `waiting_requester`, `on_hold` (reason `opinion`, `third_party`, `approval`, `scheduled`), `resolved` (a closing Reply and a code from a closed set), `closed`, `cancelled`. Assignment is a fact, not a state. A draft is a separate expiring row on the server, with no Protocol Number.
- **Reopening** happens only while `resolved`, inside a window (default five business days), by an explicit action; it keeps the record. **`closed` is final**: nobody posts, and a follow-up is a new Service Request linked to the old one. A duplicate is closed with a reference to the survivor; messages do not move.
- **Two targets per Service**, both optional: first response and resolution, in whole business days on the Desk's calendar. First response stops at the first substantive Reply that was delivered (in the app to a person with a login, or recorded as told in person or by phone) and never pauses. Resolution pauses while waiting for the requester, for an approval or for a date the requester chose, and keeps running while the Desk waits for an opinion or a third party.
- **The requester sees an expected date**, worded as an aim, and never a breach mark. Priority is a sort key set by agents and changes no target.
- **Nothing happens automatically on a missed target** beyond notifications and worklist views: no reassignment, no priority change.
- **Events are the truth**; due dates stored on the request are a cache maintained with each event, and one pure function computes them.

## Alternatives considered

- **A Service Hours schedule per Desk with targets in working hours**. Honest for a desk with opening hours, but it needs windows, time zones and daylight-saving arithmetic for targets HR states in days. It can be added later behind the same due-date function.
- **A "next reply" clock.** It turns a thank-you into an obligation.
- **Pausing for every hold reason.** Flattering numbers: an internal delay is the Desk's.
- **Reopening closed requests.** It breaks every measure and edits history in place.
- **Showing "overdue" to the requester**. It reads as a promise broken and invites treating the target as a right.

## Consequences

- A Desk serving another country counts its own holidays; a requester's holidays count only if the request is routed to a Desk there.
- Reports state business days and within-target rates, with holds reported separately.
- An Organization may switch service levels off, and a Service may have none.
