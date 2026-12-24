# 0053 — An obligations register; filings as fact notices now, official payloads and transmission later

Status: accepted, 2026-11-14

Labour and payroll duties have dates, owners and evidence, and most of them are fulfilled outside the HR system: by an accounting office, a bank, a government portal. No product reviewed keeps a register of them. eSocial requires separating the HR record from the accepted event and filing a rectification as a new filing that cites the original receipt, and it is an open question whether Huvela has a mandate to transmit at all. With an external office, the office's system is normally the transmitter of every event from its own registration; transmission needs a certificate or a power of attorney in a secrets vault that the Host does not offer; termination events carry remuneration only the processor has; and the Demo Organization never transmits.

An Obligation is its own record (not a Task): a definition from the Country Pack or the Organization, a subject, a due date computed by the Calendar kernel with its explanation, a responsible, attempts with evidence at a level (`claimed`, `document`, `receipt`), and stored states `open`, `delivered`, `fulfilled`, `returned`, `not_applicable`, `waived` (Organization-defined duties only) and `cancelled`. Urgency is computed. Producers are declarative (`expected(subject)`), registered in composition and reconciled by the register, so that an annulled trigger cancels what it opened. The register is the authoritative Agenda Source of its families; who answers comes from the Agenda's Responsibility Matrix.

A Filing Requirement is an Obligation to declare one fact as one event. Who files is a dated setting per Legal Entity and event family, `processor` by default; periodic events can be Huvela's only with an authoritative pack engine (ADR 0050). A Filing Revision is immutable and says what it is: a Fact Notice (the facts the filer needs, built by the pack from Huvela's records) or an official payload, a capability the pack declares per event type later, with XML rendering and transmission as further capabilities behind the same Dispatch. An Authority Response records a receipt or a rejection; acceptance is never claimed without a receipt, and the filer's word alone is shown as weaker. Predecessors are checked by the pack; unknown history outside Huvela blocks until an External Filing Record is entered. A correction of a declared fact raises a Filing Impact through a lock of kind `filing`; the pack proposes a rectification, an exclusion, a new event or nothing, and a person confirms.

## Considered options

- **Track only.** Admissions keep being retyped by the accountant, which is how the day-before deadline is missed, and a later move to official payloads would start from nothing.
- **Official payloads and transmission in the first release.** Certificates with no vault, a duplicate declarant beside the accounting office, and incomplete "official" payloads that give false assurance.
- **Obligations as Tasks.** Completing a checklist is not acceptance by an authority; a Task has no counterparty, evidence level or response.
- **Imperative producers.** Every area would have to remember to cancel what it opened when its trigger is reversed.

## Consequences

- "Inputs handed to the accountant" never marks a filing accepted; the material duty and the filing duty are two linked Obligations.
- Layout versions and domain tables are Statutory Datasets; a fact date beyond coverage keeps a requirement in draft while the duty and external evidence are still recorded.
- Direct transmission waits for a Host secrets seam and operational support; the model does not change when it arrives.
- The Journey Actions of `journeys` for admission and termination filings are backed by Filing Requirements.

## Amended (2026-11-14)

The "who files" setting stays per Legal Entity and Filing Family (an open code in the core; the Brazil pack declares `tables | non_periodic | sst | periodic`), with a dated override per event type that may name an External Party; a filing payload declares a Data Class per section. The Agenda Sources of `obligations` use the Agenda Family codes of ADR 0033 as amended.
