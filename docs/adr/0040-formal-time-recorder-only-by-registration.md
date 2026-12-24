# 0040 — A formal time recorder only by registration; the claim belongs to the Recorder

Status: accepted, 2026-11-14

Brazil's Portaria MTP 671/2021 defines three electronic time recorders. A recorder that is a program (REP-P) needs a software registration at INPI, a technical certificate and term of responsibility signed by its developer, and receipts and raw files signed with the developer's ICP-Brasil certificate; it may never restrict, automate or alter a punch. Huvela is open source, may be self-hosted or modified, and ships no registration and no certificate. Every commercial product reviewed declares itself a REP-P without publishing the evidence. Customers also keep physical clocks.

The recorder core always behaves as a formal recorder: an append-only, gapless, hash-chained Recorder Journal; a punch is accepted whatever the schedule, place or device says; nothing punches automatically; a receipt is available after each punch. The formal claim is separate from that behaviour and attaches to a **Recorder**, never to a Legal Entity or an installation. A Country Pack gives each Recorder a **Recorder Classification**; Brazil's are `managerial`, `rep_c`, `rep_a` and `rep_p`. `rep_p` is selectable only while a **Program Registration** is complete: the developer's identity, the INPI number, the covered release and build fingerprint, the certificate document and a qualified-signature provider bound to the developer's certificate. The developer is whoever registers and signs a build. Without a complete registration, receipts, screens and files of a built-in Recorder say that they are not a REP record, and no file is named AFD. A punch keeps its Recorder for ever; turning the claim on creates a new Recorder. When the build, the certificate or the document stops matching, the Recorder keeps recording, journals the event and labels its output a draft.

## Considered options

- **Management tool only, beside external recorders.** Honest and cheap, but the punch model would not need the invariants, and becoming a recorder later would mean rewriting it.
- **Always a REP-P.** A legal claim the project cannot back for any installation, and meaningless outside Brazil.
- **A mode per Legal Entity or Establishment.** Cannot express a plant clock and browser punching side by side, and makes a later change of mode look retroactive.

## Consequences

- Out of the box, the Brazilian posture is a treatment program with `managerial` and imported external Recorders. A registered REP-P needs a signature provider from the Host and a developer of record, both outside this repository.
- The pack warns when an Establishment above the legal threshold relies only on `managerial` Recorders; the product never calls that compliant.
- Demo data never contains a complete registration.
