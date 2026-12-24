# 0101 — Review input is attributed or anonymous, and pooled below the minimum

Status: accepted, 2026-11-14

Most products promise that peer and upward feedback is "anonymous" while storing the author (sometimes "anonymous to the reviewee, visible to admins"), and show per-relation averages next to a total from which a hidden group can be subtracted. Once a rater learns that a promise of anonymity was soft, the answers already given cannot be taken back.

Performance offers two disclosure levels and no third:

- **Attributed** (engine mode `identified`): `self`, `manager` and `previous_manager`. Readers who may see the answer see who gave it.
- **Anonymous** (engine mode `anonymous`): `peer`, `report` and `other`. The response has no author for anyone, including HR, an administrator, break-glass and a data-subject export. Abuse is handled by redacting the text by an opaque handle, without learning who wrote it; a threat or harassment report belongs to the ethics channel, which the form links to.

The engine's `confidential` mode (author stored, revealed by a rule) is not used by performance.

The minimum number of answers for an anonymous group to be shown is 3 (the engine floor; a template may raise it; the engine's default of 5 is never left in place). Performance knows how many of each relation answered from its own rater records and decides the grouping **before** asking the engine: when every anonymous relation that has answers reaches the minimum, relations are shown one by one; otherwise only one pooled group, "other raters", is requested and shown, weighted with the sum of the pooled relations' weights; when the pool itself is below the minimum, anonymous input is excluded from numbers, comments and the score, and the review is flagged `insufficient_input` for HR to add raters while input is open or to accept the exclusion. A per-relation figure is never shown beside a pooled one.

No number shown to someone is computed from a cell hidden from them: the computed result uses only the disclosed groups, with weights renormalised, and the explanation says "excluded: fewer than the minimum" without a count. Comments of anonymous raters are one mixed list for the whole Collection; the template says whether the reviewee receives them verbatim (default) or only the manager's summary, and the rater is told which before answering. Anonymous answers are final: no draft on the server, no reopening, no re-collection after results were seen.

## Considered options

- **A confidential level with an audited reveal.** A promise HR can break later protects nobody at the moment of answering, and every stored author is exposed to a future export, Grant or legal demand. If a real need appears it is added as a third, explicitly worded level; the reverse (taking authors out of stored answers) is impossible.
- **Minimum of 5 by default.** Peer and report groups are rarely that large; most 360 input would vanish.
- **Hide a small relation and still publish the weighted total.** With published weights the hidden mean can be solved for.
- **Auto-fill raters to reach the minimum.** Fills an anonymous group with people who do not know the reviewee.

## Consequences

- A labour claim cannot recover the author of an anonymous comment. The notice shown before an anonymous form says so, and its version is recorded on the rater record, never on the response.
- An upward group of two direct reports is never shown alone; in a small team it is pooled or dropped.
- Anonymity is a storage property plus a threshold, not a guarantee against inference: wording, a known rater list and a unanimous score can still identify someone. The rater is warned; the reviewee sees whom they nominated and how many answered, never who.
- The result version keeps the aggregates and released comments it showed, so disposing of raw anonymous answers later (24 months after the cycle closes by default) changes no result.

## Amended (2026-11-14)

The anonymous rater Collections use the engine's `rater_group` protocol, with their own Organization minimum (default 3, floor 3) separate from the survey minimum; the engine returns only the one cut the pooling rule selects (ADR 0171).
