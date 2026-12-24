# 0143 — No direct messages and no secret communities; Moderation Access is the only way a non-member reads a closed Community

Status: accepted, 2026-11-14

## Context

A social intranet usually comes with private messaging and hidden groups. An employer's database cannot offer end-to-end privacy; the employer answers for acts of employees towards one another; and supervision of a corporate channel is acceptable only under a prior clear policy, never as a sweep of personal content. Private messages also create an expectation of being reachable outside working hours and a store of records to retain and disclose.

## Decision

- Huvela has no one-to-one or group private messaging, now or planned. Discussion happens in comments on Publications; requests to HR are cases of the employee portal; confidential complaints go to the ethics channel. No feature may become a substitute (private comment threads, a "message the author" box).
- Communities are **open** or **closed**, never secret: every Community appears in an administrative list with its name, owners, size and state. That list shows neither content nor members.
- Member lists are visible to members only, may be hidden from them too, and never appear on profiles, in exports, in metrics or in a search by person, because membership can reveal a protected characteristic.
- The content of a closed Community is readable by a non-member only through **Moderation Access**: a case under its own Permission, never derived from line management, with a purpose, a scope, reviewers and an expiry. An open moderation case opens the reported item and its thread; an ethics or legal request with a reference opens one Space for a date window and needs a second approver; an orphaned Community opens metadata only. Every view is in the access log, and the owners are told afterwards unless the privacy officer records a dated deferral.
- An export of a Space exists only under a Legal Hold with two approvers, one of them the privacy officer; a Legal Hold alone authorises no reading.
- People are told these rules in the Community Guidelines, confirmed before the first post, comment or reaction and never before reading.

## Alternatives considered

- **Messaging the employer cannot read.** A workplace record the employer is liable for and cannot act on, and for workers without e-mail it would become the real inbox.
- **Messaging with moderation access.** Monitoring of personal messages.
- **Secret communities.** A place the employer answers for and cannot see, and a false promise of privacy to its members.
- **Administrators reading closed Communities at will.** The surveillance the area is designed not to be.

## Consequences

- People keep using their existing chat tools for private conversation.
- Nothing in the data model assumes a per-person container, so a separate messaging area could still be added by a later decision.
- A closed Community is restricted, not confidential, and the guidelines say so.
