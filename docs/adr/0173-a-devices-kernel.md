# 0173 — A `devices` kernel owns kiosk enrolment, credentials and the worker PIN

Status: accepted, 2026-11-14 (amends ADR 0041's module map)

## Context

The time-tracking design kept the kiosk Device, its credential and the worker PIN inside `timeclock`. The employee portal, the intranet and the issuance front need the same ceremony (a self-service point, read confirmation, a Notice Screen, confirmation of items received) and may import only `people`, `org` and the kernel.

## Decision

- A kernel module `devices` owns Device enrolment for an Establishment (kind `kiosk | notice_screen`), the device credential with rotation and revocation, one worker PIN per Person (six digits, slow hash, rate limits, lock and fallback, never a Host password) and the identification ceremony.
- An area declares a **device capability** in a registry: a code, the enrolment kinds it fits and whether it identifies a worker. The list is code; a device principal carries only the capabilities enrolled for that Device. A Notice Screen identifies nobody and never receives a PIN or personal data.
- `devices` proves only that a person presented the PIN at a Device. What follows (a punch, an Acceptance) belongs to the caller.
- `timeclock` keeps the binding of a Device to a Recorder, the Punch Policy and the journal event of a revocation.
- It is built with the kiosk slice of time tracking, with the punch capability only.

## Alternatives considered

- **Device private to `timeclock`.** A second device table and a second PIN in the next area that needs a kiosk.
- **In `access`.** `access` decides who may see data; it should consume a principal, not own device secrets.

## Consequences

- Serving a page without a Host session still needs the Host's device route.
- Whether a PIN acknowledgement is sufficient for a given act stays a specialist question of the area that uses it.
