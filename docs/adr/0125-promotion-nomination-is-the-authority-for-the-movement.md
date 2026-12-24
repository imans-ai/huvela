# 0125 — An optional Promotion Nomination decides a promotion outside a review and is the authority for its Movement

Status: accepted, 2026-11-14

## Context

A promotion is a `job_change` Movement to another Job (ADR 0060). Inside a Compensation Review it is decided in a Decision Package and lands as an authorised Movement (ADR 0062). Outside a review, a manager starts the Movement and its Approval Route decides. Some employers also want conditions checked, waivers recorded and a committee decision, which a Movement has no place for; adding a second approval before the Movement's own would decide the same promotion twice.

## Decision

- An Organization may switch on **Promotion Nominations** (off by default) for promotions outside a Compensation Review. A review never uses them and supersedes an open one.
- **Promotion Conditions** are versioned per Job Level or Job (months in level, a released result at or above a label, the target's expectations met, Certifications held, a human check). `career.promotionFacts` answers each as `met`, `not_met`, `unknown` or `not_shown`; anything not assessed is `unknown`. No score is returned.
- Conditions inform and never block: nothing computed stops a submission or an approval. To approve, an approver waives each `not_met` condition with a reason.
- The approved nomination is the authority for the `job_change` Movement, created `authorized` with exactly the payload approved and applied when the outcome is communicated. The payload carries the pay when compensation contributed its section and check before submission, with its own seat on the case; otherwise it carries the Job only and pay follows compensation's process.
- With nominations off, `career` contributes the same facts as a panel on the Movement form.

## Alternatives considered

- **Nothing in career; conditions as a read only**. Waivers and a committee decision would have no record.
- **Approval drafts an ordinary Movement that runs its own route.** Two approvals of one decision, and an approved nomination can be followed by a rejected promotion.
- **Conditions that block.** A missing review in a site with no performance cycle would stop a promotion a manager can justify, and an automated finding would decide.
- **Never pay in the authorised payload**. The Job would change on a date with the pay unsettled when compensation was able to check it.

## Consequences

- The Movement engine accepts an approved nomination as authority, as ADR 0062 asks for Decision Packages.
- A change of Job or pay after approval needs a new nomination.
- The use of a released result is registered with performance, which re-flags the nomination if that result is superseded.

## Amended (2026-11-14)

The Promotion Nomination is the authority kind `career.promotion_nomination` of the Movement engine's single mechanism (ADR 0175).
