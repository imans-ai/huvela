# 0091 — A Service Request is read through two keys; restriction belongs to the Service, not to a Data Class

Status: accepted, 2026-11-14

## Context

A service desk traditionally decides who sees a ticket by queue membership. Huvela decides access by capability, population and Data Class (ADR 0008). Queue membership alone goes wrong: a ticket is shown to the reporting manager, there is no private note, and an "anonymous complaint" is a label on a required owner. The product scope asks which requests must be confidential and invisible to the manager, and a Service Request's free text can contain anything: a pay question, a health matter, a complaint about a manager.

Population and Data Class alone cannot tell apart two differently sensitive requests about the same person, and a Data Class reaches every area: giving agents a wider class to read confidential conversations would also open records elsewhere.

## Decision

- **Key 1, the Desk.** A Desk names the Access Profile(s) whose holders are its Desk Agents and may narrow them with a list of named Persons. A Desk that receives a restricted Service must have that list. Desk Leads are named on the Desk and need both keys to read content.
- **Key 2, the Grant.** The agent holds `huvela.services.handle` and a Grant covering the data subject (the subject when there is one, otherwise the requester) for the Data Class the Service Version declares, taken from the existing closed list and never `health_clinical`, `protected` or `whistleblowing_identity`. No new Data Class.
- **Nobody else.** The administrator profile and break-glass make nobody a Desk Agent. A request no agent can read is a visible routing gap, shown as metadata only; access is never widened to fill it.
- **Restricted** is a property of the Service Version: read only by the Desk's named members; neutral notifications; absent from other Desks' history views, manager views, counts, team summaries, kiosks and event payloads that would name the Service; no Opinion Request; every read logged.
- **The line manager** sees nothing of a report's Service Requests, unless the Service Version says `status`, which exposes label, state and dates only.
- **Requester, subject and opener are different facts.** On behalf: the worker is the requester and sees everything. About: a manager is the requester, a report is the subject, and the version says whether the subject sees it; it is always part of the subject's data-subject export.
- **Conflicts of interest** are excluded inside the module: the requester, the subject, a person named as the other party and that person's management line cannot read as agents, claim or be assigned.
- **Two lenses.** The requester's read and the agent's read are separate queries; nothing chooses a view from who is asking.
- **Reclassification is a transfer** to another Service, which changes the Desk, the class and the attachments' class at once and is audited; a Desk Lead may withhold a message. Neither undoes a disclosure already made, and the access log keeps it.
- **The keys follow the content** into attachments, answers, Tasks and Approval Cases: those are read through the `services` entry point or an owner check, and an approver or a consulted person receives selected facts, never the conversation.

## Alternatives considered

- **Desk membership alone.** A second access system that ignores population scoping.
- **Grants alone.** Cannot express need to know inside HR, and leaves requests visible as rows to agents who cannot open them.
- **A new Data Class `service_confidential`** outside break-glass. It changes ADR 0008's closed list for one area and still does not narrow readership within the holders; the member list does.
- **Profile-only membership for every Desk.** Out of the box it would make every HR generalist in scope a reader of "Confidential conversation with HR".

## Consequences

- The default Employee relations Desk ships with an empty member list, so its Services show as a routing gap until someone is named: uncovered is the default, never "everyone in HR".
- Every derived surface (lists, counts, search, notifications, events, exports, team summaries) must apply the same rule as the detail; the access cases of this area test each one.
- `documents` needs an owner-check seam before Service Requests may carry attachments.
