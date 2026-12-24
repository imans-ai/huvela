# 0085 — Work Access records what was asked for and what was confirmed; Huvela enforces nothing and stores no credential

Status: accepted, 2026-11-14

## Context

Huvela has no identity-provider integration, the Host cannot provision or deactivate users from an app, and time-driven work runs on an hourly tick (ADR 0012). A screen that says "access revoked at 14:00" would be a claim Huvela cannot back, on exactly the day it matters most.

## Decision

- A Work Access keeps separate facts: requested, approved, **activated** (confirmed by a person or a provider), **removal requested for** an instant, **removal confirmed** at an instant by someone, or **removal failed**, which stays open and visible until resolved. No label says "revoked" before a confirmation exists.
- Granting and removing go through a provisioning port per Work Resource (`grant`, `revoke`, `status`); the only provider now is `manual`, which turns each call into a line in the Custodian's queue. An identity provider later is another provider.
- No password, token, recovery code or card number is ever stored; the record holds an account identifier only.
- An unanswered Access Review becomes overdue and escalates; silence never removes access.
- Huvela's own Grants and the Person-user Link are not Work Resources. They appear in Holdings through adapters to the `access` kernel, which remains their only write path; recording a Communication can end the leaver's Grants in the same transaction because that is inside Huvela.
- Removing access before the person has been told needs its own Permission and a recorded reason.

## Consequences

- The cut-off of a same-day dismissal is as fast as the Custodian acts; the queue shows lateness.
- Activation of Work Access is held back while the relationship is not Cleared to Start.
