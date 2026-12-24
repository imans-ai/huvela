# 0090 — The Service Catalog lists; the owner processes

Status: accepted, 2026-11-14

## Context

By the time the employee portal was designed, most self-service already existed: each area owns its own requests (time off, punch adjustments, personal data changes, equipment, Movements started by a manager), with its own states, rules and Approval Routes. What was missing was one place where a person finds every service, and a record for what no area owns (a question about pay, a letter, a workplace need). The obvious product answer, a request catalog whose entries carry a configurable "fulfilment action", is how a product ends up with a second workflow engine: a flexible workflow ends in "one final action" chosen by configuration, and a helpdesk treats every need as the same generic ticket. ADR 0007 forbids a workflow builder.

## Decision

- The **Service Catalog** has two kinds of Service. A **Linked Service** is declared in code by the area that owns the process (label, summary, keywords, audience, who may open it, the route that starts it, fulfilment `launch` or `instant`) and creates no record in the `services` area. A **Desk Service** is Organization data defined by HR and opens a Service Request handled by a Desk.
- **The rule.** If the outcome creates or changes a record another module owns, or that module has a command or a Request Type for it, the catalog only launches it. A Desk Service never writes another area's records: an agent acts in the owning area under their own Grants and links the result as a related record.
- **HR's overlay** on a Linked Service may hide it, re-label it, move it to another category, re-order it, link Articles and narrow its audience. It never widens the audience and never changes the route, the fulfilment or who may open it.
- **An owner that does not exist yet** is covered by a Desk Service whose copy says the request is recorded for the team and changes nothing in Huvela. When the owner ships, its Linked Service declares `replaces`, HR retires the Desk Service, and nothing is migrated or replayed.
- **Statutory documents** (payslips, income statements, occupational-health and termination papers) are always Linked Services of their owners. A Desk Service may issue only letters built from Merge Fields registered in code; automatic issue is limited to requests with no approval, no restriction, the requester as the data subject and closed-choice answers.
- The registry lives in `services` and is filled from each area's composition file; a merged "My requests" read is fed the same way by request sources.

## Alternatives considered

- **Only HR-defined entries with fulfilment actions that call area commands.** A configured back door around the module that owns the validations, the access checks and, in Brazil, the filings.
- **A generic cases kernel** that Custodian queues, certificate review and change requests would also use. Those records have their own legal states; a generic case would be a shallow layer duplicating approvals and tasks.
- **No catalog, only For me rows per area.** A person who opens Huvela twice a month does not find services spread over a dozen pages.

## Consequences

- Every area that offers something to workers or managers registers a Linked Service and a request source; an unregistered process is not found.
- A Desk Service can never "do" a bank-account change or a benefit enrolment; until the owner exists the work happens outside Huvela and the Service says so.
- The catalog stays a list plus a thin record; the complexity of each process stays in its owner.
