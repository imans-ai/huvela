# 0070 — Recruiting has no candidate entity; requisitions authorise Slots that offers consume

Status: accepted, 2026-11-14

ADR 0014 made a candidate a Person held because of a candidacy. Existing products either keep a second human record for recruiting and copy it into an employee at the hire, or merge the request to hire, the selection process and the advertisement into one "job" whose headcount is a number nobody enforces.

Recruiting stores no human. Its records are the **Hiring Requisition** (the authorisation to hire: one Legal Entity, Establishment, unit and Job, a budget range and N **Requisition Slots**), the **Opening** (one selection process, with exactly one requisition), the **Posting** (versioned content of an Opening for one audience), the **Candidacy** (one Person in one Opening, at most one per pair, ever) and the **Talent Profile** (the reusable recruiting data of a Person). Whatever is submitted for an Opening (answers, the CV version, the source, the notice shown) belongs to the Candidacy, as submitted.

Every hire consumes a Slot. Sending an offer reserves one, acceptance consumes it, and a decline, an expiry, a withdrawal or a cancelled pre-hire releases it; an offer with no free Slot, or above the requisition's budget ceiling, is refused until the requisition is amended, which is a new revision and a new approval. An Organization may switch requisition approval off; the requisition still exists and records that a permitted person authorised it directly. With Positions on (ADR 0017), a Slot names or proposes a Position, and the approval's effect opens it through the `org` entry point in the same transaction.

## Considered options

- **A recruiting-owned candidate until the hire.** Splits identity, deduplication, merge and retention that ADR 0014 put in one place, and ends in a copy.
- **One job object.** Cannot show who approved which headcount and budget, and cannot hold a second selection process for the same approved need.
- **Informational headcount.** Nothing stops a hire nobody approved; the approval loses its meaning for finance.
- **Requisitions optional as records.** Two code paths for where headcount and budget live.

## Consequences

- "Candidate" is a derived role of the people area and UI copy, never a table or an identifier in recruiting.
- A small Organization pays for a requisition row it did not ask for; one creation flow hides it when approval is off.
- Slot accounting needs row locks and an event trail, and a hire that falls through after acceptance must release its Slot (ADR 0075).
