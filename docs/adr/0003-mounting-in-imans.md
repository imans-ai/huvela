# 0003 — Mounting in Imans: the Imans Host mounts the whole layer

Status: accepted, 2026-11-14

## Context

Huvela has to run standalone and as an installable module inside Imans, whose own backend is Django. The question is what serves Huvela there.

## Decision

The same as the other Imans OSS Apps: there is **one Huvela**, and it does not change between Hosts. An Imans Host `extends` the `@imans/huvela` layer, Nitro server included, and fills the App Kit seams (session, database, storage, jobs) over the Imans workspace. Huvela's domain is implemented once, in TypeScript, in this repository.

Imans (Django) stays the owner of the facts it already owns. Where Huvela needs them, or Imans needs Huvela's, they cross through an adapter on the Imans side, with exactly one owner per fact. Huvela's tables are never exposed to Django migrations or the Imans ORM.

The contract the Imans side owes is written here when that work is scheduled, as `docs/imans-host-adapter.md`; the code that satisfies it belongs to the Imans repositories.

## Alternatives considered

- **Port Huvela to Django inside the Imans backend, or keep a second Django implementation of the same API.** Domain rules, payroll calculation among them, would exist in two languages and have to agree to the cent. Rejected.
