# 0141 — Publications live in exactly one Space; other areas enter the feed as Feed Entries; the feed is not ranked

Status: accepted, 2026-11-14

## Context

The intranet has posts, official announcements and events, and must also show what other areas own (a recognition, an internal opening, a survey invitation, a training session) without importing them or copying their content. A common open-source design keeps one polymorphic content row for everything and then needs a separate module for official news; commercial products either have one global feed or no social feed at all.

## Decision

- A **Publication** is one envelope: its Space, author, optional Issuer, lifecycle (`draft | in_review | scheduled | published | archived`, with expiry evaluated when read), a separate moderation state (`clear | held | hidden_under_review | removed`), pin and comment policy. Its typed bodies are `post`, `announcement` and `event`. A poll is a block on a Publication. A Library Item is a Document, not a Publication.
- Every Publication lives in **exactly one Space** and never moves. Space kinds: the Company Space (official announcements only), rule-bound Spaces whose membership is an Audience evaluated when read (the Mural, where anyone posts, is one), Communities with stored membership (open or closed), Representatives' Boards (ADR 0144) and a read-only Welcome Space for pre-hires. A profile is not a container.
- Reading requires, together: Host Permission, Actor Stage, the Space's eligibility and access, lifecycle, moderation state and the Publication's own Audience when it has one. One predicate in the area decides it, for a subject Person, and every reader of the area's data goes through it: feed, search, mentions, notifications, attachments, exports.
- Another area appears in the feed through a **Feed Entry**: a stored row with a kind, a typed reference, a published instant, an expiry and an Audience. The entry holds no title or text. When the feed is read, the owning area renders the cards the viewer may see, in one batch, and can withdraw an entry. Contributors publish their own outbox events; adapters in the composition root record the entries.
- The feed order is fixed: a person's pending Read Confirmation Requests (at most three), then pins (at most three per Space, each with an end), then newest first by publication instant. Comments never move an item. There is no relevance model and no following of people.
- Announcements and events keep immutable versions; an edit is material (obligations are asked again) or minor.
- Text is the App Shell's sanitized allow-list; mentions and record links are side rows; images and files are Documents.

## Alternatives considered

- **One polymorphic table for every kind, including other areas' records.** The intranet would own the shape of a recognition or a training session.
- **No containers, audiences only.** Communities and moderation would have no home, and every social post would need an audience.
- **Contributors calling the intranet directly, or storing their summary in the entry.** The first makes every area depend on the intranet; the second leaves a copy of text the owner can no longer protect or correct.
- **Ranking, or ordering by last activity.** Neither can be explained to a reader or to an author who must show that an official notice was put in front of people, and bumping rewards argument.

## Consequences

- A Feed Entry appears one outbox delivery after its source; the owner's check at render time is the authority, and a page may over-fetch.
- Sharing a Publication into another Space is a link card checked against the viewer, never a copy.
- Volume is controlled by where people may post and which Spaces they belong to, not by an algorithm.
