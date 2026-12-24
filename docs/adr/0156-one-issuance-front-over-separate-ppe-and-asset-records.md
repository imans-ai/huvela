# 0156 — One issuance front over separate protective-equipment and asset records

Status: accepted, 2026-11-14

## Context

A worker is handed protective equipment (a statutory record with certificate data, guidance and a running card, owned by `safety`) and equipment or uniforms (Custody with a Term of Responsibility, owned by `assets`, ADR 0084). The two models differ for good reasons and neither area may import the other. To the storeroom and to the worker, though, it is one moment: things change hands and the worker should confirm, simply, that they received them. Two screens and two confirmations would be skipped in practice, and the confirmation is the evidence both records need.

## Decision

- Protective-equipment Issues and asset Custody stay with their owners, with their own Acceptances and retention.
- A small area, `issuance`, owns the shared front: an **Issuance** is one sitting for one Employment Relationship, holding who, when, where and lines that reference the owners' records with a label snapshot. It copies no custody, certificate or compliance fact.
- `safety` and `assets` register **Issuance Sources** in the composition root (what is due to a person, the command that writes a line, what the person holds, what awaits acknowledgement, where a dispute goes). Each line is written by its owner's command under the caller's own Permissions and Grants.
- The worker confirms once per Issuance. The `documents` kernel completes every pending Acceptance of the Issuance in one ceremony (`acceptBundle`); each owner keeps its own Acceptance of its own statement. A signed printout, scanned, does the same on the worker's behalf. A line the worker says they did not receive is disputed and returns to its owner.
- Recording a hand-over is never held back by a missing confirmation, and a sitting is not cancelled once owner records exist: owners correct their own records.
- An item is protective equipment when the Country Pack lists its type, a Requirement Rule names it or an Exposure Group's controls list it; everything else is an asset. The asset catalogue refuses a protective item; a wrongly catalogued item is moved with the reason `recatalogued` on both sides.

## Alternatives considered

- **A kernel module**. The registry pattern fits, but counters, custody and storeroom vocabulary would sit below every area, with stored kernel subjects and Permissions.
- **A frame owned by `assets`.** One peer would coordinate the other's statutory record, and an Organization running only a protective-equipment storeroom would need `assets`.
- **One Acceptance of a composite statement.** Honest about what was shown, but it merges statements with different retention and replaces the acknowledgement per record that both owning areas decided.
- **Protective equipment as Asset Types.** Rejected: consumables, certificates and the statutory card do not fit Custody.

## Consequences

- The `documents` kernel gains a bundle operation; `assets` gains a source registration, a question on its type form and a return reason, and no change to its records.
- Removing the front later leaves every owner record and Acceptance valid.
- A person at the counter who may issue only one kind sees that other items wait elsewhere, without detail.
