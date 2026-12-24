# 0094 — Articles explain, Policy Documents decide; the knowledge base lives with the services it answers for

Status: accepted, 2026-11-14

## Context

The product scope asks for "official answers, policies and instructions with validity, owners and identifiable updates". Three modules could hold them: the `documents` kernel (Policy Documents: immutable text, an explicit audience, an Acceptance per person per version), the intranet's library and a knowledge base next to the request catalog. Other products keep knowledge beside the helpdesk (an FAQ, a knowledge base with review states, a "valid to" date). If an Article could carry a rule of its own, or copy a policy's text, the Organization would have two sources of truth, one of them never accepted by anybody.

## Decision

- **Articles belong to the `services` area** (operation group `knowledge`), owned by a Desk, linked to the Services they answer for, and shown on a Service's form before a request is sent.
- **An Article explains; a Policy Document decides.** An Article links a Policy Document by reference and never copies its text; it never asks for an Acceptance. When the policy publishes a new version, every Article that links it gets a review item and a line saying the policy changed, until the Article is republished.
- **An Article is not a Document.** It has one edition per data locale, each with immutable published versions, a second person to publish (a sole agent may publish, audited), a review date and an optional expiry. Past the review date it stays visible with its "last reviewed on" date and the owner Desk gets a review item; past the expiry it is hidden.
- **A Reply is not an Article.** A Reply answers one person; nothing is copied from a Service Request into an Article, and proposing an Article from a request creates an empty draft.
- **Audiences address, they do not authorise.** Readers are everyone, managers or the owner Desk's agents, narrowed by an audience; pre-hires and former workers see only Articles that opt in.
- **Deflection is only what a person states**: "this answered my question". Abandoned forms prove nothing, and form answers are never sent as search queries.
- **The intranet** owns announcements and the library of files and pages; it lists Articles through a read of this area and links them by key.

## Alternatives considered

- **Articles as Documents of a type "article".** Documents are immutable evidence with retention and Acceptance; guidance must be revised, reviewed and allowed to go stale visibly.
- **The whole knowledge base in the intranet.** Separates the answer from the Service and the Desk that owns it, and from the form where it deflects a request.
- **Hiding an Article at its review date.** Removes the only instructions on the day they are most needed.

## Consequences

- `documents` publishes an event when a policy version is published.
- Authoring rules (headings, link text, alt text, language tagging, no personal data) are enforced at save.
- If one reading page is later given to the library and to Articles, the Article model and its reads stand unchanged.
