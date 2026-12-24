# 0061 — Compensation planning is its own Data Class, and a review issues its own temporary Grants

Status: accepted, 2026-11-14 (amends ADR 0008)

## Context

ADR 0008 gives every person their own `compensation` data through the self rule and gives managers pay only by Grant. A Compensation Review produces proposals, budgets, planning bands and notes about named people, and a manager who plans needs their team's pay for a few weeks. Under the existing classes, a person would read the proposal about themself, an administrator with a Grant over everyone would read their own, and a planner would need a standing Grant somebody remembers to end.

## Decision

1. **`compensation_planning` joins the closed list of Data Classes**, with the Permission `huvela.compensation_planning.read`. It covers proposals that were not applied and their revisions, planning bands, budgets, calibration notes, Pay-review Requests, outlier lists and unreleased awards. It has no self rule and no manager default.
2. **No rule reaches a person's own planning rows**: not the self rule, not a Grant, not the administrator profile. They leave only through a data-subject export that the privacy officer reviews. The applied outcome becomes `compensation` data through its Movement.
3. **Launching a review issues the access it needs.** For each planner the review issues one `temporary` Grant of the "compensation planner" profile per Legal Entity, over a population kind the compensation area registers (`compensation.review_assignment`: the rows assigned to that planner in that review). The Grant names the review, so it opens that review's planning rows only, with pay and its history back to the review's lookback. A reassignment re-issues it; closing the review ends it. Launching requires its own Grant-only capability, and the launcher is recorded as the grantor.
4. **The standalone Host's `viewer` Role is suggested both pay class codes and the plan capability**, because a planner is an ordinary user and a class Permission exposes nothing without a Grant. Every specialist capability of the compensation area is registered Grant-only.

## Alternatives considered

- **Keep `compensation` and add a "released" flag, as performance has.** A forgotten flag shows people their proposed raise and the pool; budgets are not the subject's data waiting to be released.
- **Treat planning records as not being personal data.** A proposal about a named person's pay is personal data under LGPD and GDPR.
- **Access derived from participation in the review, with no Grant.** A fourth rule beside self, reporting line and Grant; the Access tab and the access log could no longer explain every access by one Grant.
- **Standing Grants given by hand before each cycle.** Not maintained, and they outlive the cycle.

## Consequences

- `access` must accept population kinds registered by an area, Grants issued and ended by an area command, a Grant bound to a resource, and a class with a self-exclusion.
- The planning population is frozen at launch and changes only by an audited reassignment; a change of manager during a review moves nothing by itself.
- A payroll analyst and an HR generalist do not see planning by default; an Organization that wants them to clones a profile.
