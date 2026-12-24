# 0095 — No anonymous Service; confidential assistance is identified, and reports go to the ethics channel

Status: accepted, 2026-11-14

## Context

The product scope lists "atendimento confidencial" among the requests the catalog offers. Brazilian law (Lei 14.457/2022, art. 23) requires companies with a CIPA to receive and follow up reports of harassment with the reporter's anonymity, and Huvela gives that duty to the ethics channel in governance, with its own Data Class outside every profile and outside break-glass, a separated reporter identity and a conflict list. The tempting shortcut is a helpdesk that has a ticket type called "anonymous complaint" whose owner field is required, so anonymity is a label. A service desk whose records name the requester, route by Desk and show agents a history panel cannot keep a promise of anonymity.

## Decision

- **A Service is never anonymous.** Every Service Request has a requester, and no setting hides them from the Desk.
- **"Confidential assistance" is an identified, restricted Service** ("Confidential conversation with HR"): read only by the named members of its Desk, with neutral notifications and no manager visibility (ADR 0091). Its page says plainly that it is not anonymous and points to the ethics channel for reports.
- **The ethics channel appears in the catalog as a Linked Service of governance**; nothing about it is stored in `services`.
- **When an ordinary request turns out to be a report of harassment or violence**, the agent transfers it to the restricted Service, tells the person about the ethics channel, and, only with the person's consent, hands it over through a governance port that creates the intake there under governance's own conflict routing. The Service Request is resolved as `referred`. Without consent nothing is copied; what the agent must then do is a duty outside the tool.
- **Listening is not reporting**: a satisfaction answer on a request is identified and says so; climate surveys and suggestion boxes belong to their own area.

## Alternatives considered

- **An "anonymous" option on a Desk Service.** A label over an identified record; the worst of both.
- **Running the ethics channel as a restricted Desk.** It would inherit Desk routing, history panels, service levels and agent access rules designed for ordinary HR service, none of which fit an investigation.
- **Blocking free text that looks like a report.** Cannot be detected reliably and would silence people.

## Consequences

- Until governance builds the channel and the referral port, an agent gives the person the channel's address and resolves the request as `referred`.
- Requests resolved as `referred` are not disposed while governance holds the referral.
- Whether this arrangement meets Lei 14.457 needs a specialist's confirmation.
