# 0017 — Positions are optional; the assignment is the single read truth

Status: accepted, 2026-11-14

Larger employers control headcount with Positions (a slot with a unit, a job, an Establishment and a capacity, which exists whether or not someone holds it); small ones find vacant slots a burden. Enterprise suites let the customer choose (per organisation, or through a "leading hierarchy"), and the products that merged job and slot into one object cannot express either cleanly.

Position management is an Organization setting, off by default. In both modes the assignment Timeline of the Employment Relationship stores the unit and the job, and every reader reads only the assignment. When the setting is on, an assignment must reference a Position and its unit and job always equal the Position's: changing those on a filled Position is one command that also writes Movements for its holders. A Position has a stored state (`planned`, `open`, `frozen`, `closed`); "filled" is derived from assignments; several holders are allowed while their full-time equivalents fit the capacity, plus a dated overlap for a handover. Turning the setting on runs a backfill command that creates one Position per current assignment. A Position never owns the manager (ADR 0016).

## Considered options

- **No Positions, only planned counts per unit and job.** Blocks headcount control, vacancy-based recruiting and succession on a slot.
- **Positions always on, created silently.** Every small customer manages objects they did not ask for, and history is lost when a slot is reused if the slot is the only copy of unit and job.
- **A per-unit setting, as some suites offer.** Additive later; not needed for the first release.

## Consequences

- Recruiting opens requisitions against `open` Positions when the setting is on and against a unit and a job when it is off; succession attaches to Positions when they exist.
- Quota and headcount counts are over relationships, never over Positions.
