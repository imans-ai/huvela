# 0145 — External delivery of notifications waits for the person's working window

Status: accepted, 2026-11-14

## Context

Today a notification is an in-app row; push and e-mail wait for the Host. When they arrive, an "important" announcement pushed at 23:00 is the employer contacting a worker during rest: forbidden in Portugal save force majeure, subject to a policy in Spain and France, and in Brazil a fact pattern for on-call and time-at-disposal claims. Adding the rule after channels exist would touch every emitter.

## Decision

- The `notifications` kernel has a **Contact Window**. An in-app row is written at once, because it contacts nobody. Any external delivery is held until the recipient's next working window.
- The window comes from the person's Work Schedule through a port of the time-tracking area (the union of windows when a person has two relationships), else from a setting of the Establishment in its time zone, else from the Country Pack default. The sender never learns anyone's schedule.
- The Country Pack says whether the Organization may relax the rule. `mandatory` and "important" do not break it.
- Only notification types declared `urgent` in code break it, each send under its own Permission with a recorded reason, and a pack may still refuse.
- Deadlines that depend on the reader are counted in the reader's business days and do not run while the person is away.
- The rule, its settings and the pack port are built now; the holding itself is built with the first external channel.

## Alternatives considered

- **Personal preferences only.** Leaves the employer's duty to each worker.
- **Nothing until channels exist.** The first channel would ship without the rule.
- **In the intranet only.** Every other area that notifies would contact people at night.

## Consequences

- An announcement published at night is in the feed at once and reaches a phone at the start of the next shift.
- Authors are warned, never blocked, when most of an Audience is outside working hours.
- Until time tracking supplies schedules, the Establishment setting is the window.
