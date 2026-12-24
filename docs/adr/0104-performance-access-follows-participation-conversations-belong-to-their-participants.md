# 0104 — Performance access follows participation; conversations belong to their participants

Status: accepted, 2026-11-14

ADR 0008 gives access by the self rule, the current reporting line or a Grant, and says a former manager keeps nothing. A review breaks each of these: the manager who must finish a review may no longer be the line manager; a peer must write about someone they have no access to; a calibration participant sees reviews outside their team for one meeting; and an HR Grant over "everyone" must not open the HR person's own in-flight review. Feedback and 1:1 notes break them the other way: products that promise "private" notes while a history permission reads them all lose the conversation.

1. **Participation rule.** Performance registers with the `access` kernel a fourth, area-declared rule beside self, reporting line and Grant: a participant of a record (a review's reviewing manager, previous manager, rater, conclusion approver or calibrator; a party to a feedback, a 1:1 Series or a Development Plan) reads and writes exactly what their role exposes at the current stage, for that record only, until the role ends. A reviewing manager's role ends when the review is released and its contest window has passed, or when the review is interrupted, cancelled or reassigned; a calibrator's when the session concludes. After that the ordinary rules apply: a former manager keeps nothing.
2. **One read per record.** `performance.review(ctx, { reviewId })` returns the sections the actor's role, the stage and the template allow; pages render what came back. A Grant never widens a participant's view, never bypasses a stage (nobody reads anonymous aggregates before the Collection closes) and never applies when the subject is the actor: a person reads their own review only through the self rule.
3. **The line manager** reads, by the reporting-line rule, a **result summary** (final rating, section results, competency levels, the conclusion) of released reviews of the relationship that reports to them today, and the active Development Plan. Nothing in flight, no anonymous comments, no potential. A manager of managers sees progress statuses of the subtree and no content.
4. **Conversations.** Feedback, shared 1:1 notes and action items are readable only by their participants (for feedback: the author, the recipient and, when the author chose so, the recipient's current manager). No capability reads their content, so no Grant and no break-glass can; HR sees counts and cadence. The two exceptions are case-bound: a reported feedback item opens to a moderator, and the privacy export and a Legal Hold reach everything through the privacy kernel, reviewed by the privacy officer.
5. **Author Notes** (the "private notes" of a 1:1) are readable in the product only by their author. They are personal data about the other person and the copy says so: they can be produced in a privacy export or a legal proceeding. Huvela never promises that "not even administrators" can reach them.
6. **Talent.** Potential, placements and calibration records are Data Class `talent`, held by a separate default profile, outside break-glass, every read logged.

## Considered options

- **Stretch the reporting-line rule** to "manager at launch". Authority as of today is what keeps a former manager out of everything else.
- **Require a Grant to finish a review.** Every reassignment and every peer review would need an administrator.
- **A reading capability for feedback and 1:1 content** given to HR "for oversight". The conversations stop containing anything worth reading.
- **Truly unreadable private notes.** Not a promise a controller can keep against an access request or a court.
- **One `performance` Data Class for everything.** Any Grant that shows a rating would show potential.

## Consequences

- The `access` kernel changes: an area-declared participation rule; self and reporting-line capabilities that carry `performance` fields (today `SELF_CLASSES` and `MANAGER_CLASSES` are fixed and exclude it); a per-class flag "no Grant read about oneself"; the `talent` class.
- HR cannot read what a manager wrote to a report unless one of them reports it or a privacy process opens it. Oversight of managers works through cadence, counts, reviews and the ethics channel.
- Dashboards must show the operator's own review as "not shown" instead of failing.

## Amended (2026-11-14)

The participation rule is a registration of the Involvement Rule; the release of `performance` to the self and reporting-line rules uses area-released classes; "no self read through a Grant" is a class flag (ADR 0174).
