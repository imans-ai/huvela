# 0102 — Ratings are decided by a person, results are versioned, and nothing acts on them

Status: accepted, 2026-11-14

A weighted average that becomes "the rating" is a professional profile produced solely by automated processing (LGPD art. 20), and a score that silently moves pay or ends a contract is a failure of particular concern in Brazil. Some products overwrite the rating when it is calibrated, let an administrator write the formula or let a person be dragged to a 9-box cell that contradicts their ratings.

1. **Computed, decided, calibrated.** Performance computes a value with one closed algorithm in code (items normalised to 0 to 1 on their own scale; item means within a relation; weighted items into a section within the relation; relation weights within the section; section weights overall; "not applicable" and missing answers excluded with renormalisation; a section needs half its weight answered; one rounding, half-up to two decimals on a 0 to 100 value, on exact decimals) and maps it to a suggested label of a versioned **Rating Scale** with lower-inclusive cut-offs. The **decided** rating is always chosen by the reviewing manager, never preselected, with a justification when it differs from the suggestion. Calibration may record a **calibrated** rating with its own justification. All three are kept; the **final rating** is the calibrated one when it exists, else the decided one. No stored formulas.
2. **Explained.** Every result version stores an explanation: algorithm id, template and scale versions, every disclosed input with its weight, every exclusion with its reason, and who decided what. The person never sees the 0 to 100 value in the product and always receives it, with the explanation, in a privacy export.
3. **Versioned.** A released result is immutable. A mistake or an upheld contest produces an **amendment**: a new result version of that one review, permissioned and reasoned, the old one kept and marked superseded, consumers told through `performance.result.superseded.v1`. Calibration can change only the overall and the potential rating; anything else is sent back to the reviewing manager, so a final rating is never detached from its inputs without saying so.
4. **Potential and the Talent Matrix.** Potential is a section answered only by the reviewing manager and a decided potential rating. The matrix cell is always **derived** from the final rating label and the potential label; there is no command that moves a person to a cell. Potential, placements and calibration records carry their own Data Class, `talent`; they are not shown to the person in the product by default and are always in their privacy export.
5. **Nothing acts.** No command or event of this area changes pay, a position, a status or access, and there is no bulk action over ratings. Other areas read the released final rating only through the `PerformanceResults` port, re-authorised at every read, and register a **Result Use** (result version, purpose, reference) when a decision of theirs relies on it; the use appears in the person's export and receives amendment notices.
6. **Contestable.** The person may open a **Result Contest** within a window (default 15 days); it is an Approval Case decided by someone who neither conducted nor calibrated the review. The window is a product default and limits no legal right.

## Considered options

- **The computed value is the rating.** Simple and comparable, and a decision by algorithm with nobody accountable.
- **Calibration edits items, sections and cells freely** (one product offers this and itself advises against it). The explanation becomes fiction.
- **Reopening a closed cycle to fix one review.** Makes every closed cycle editable.
- **Events that carry ratings so consumers can react.** Reactions become automation; an event id is not authority to read.

## Consequences

- A manager cannot finish a review by accepting a default; a conclusion costs a deliberate choice.
- Compensation's guideline matrix (ADR 0062) and succession read a band, never a number, and must handle "no released result" and "contested".
- Human decision is a safeguard of the product, not a claim of legal compliance; the legal basis, the notice text and the contest window are listed for specialist validation.
