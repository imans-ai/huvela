# 0110 — One goal model: Goal and Key Result, measured without a score

Status: accepted, 2026-11-14

## Context

The goals area must serve OKRs, SMART goals, KPI targets and plain to-do goals. Existing products each pick one shape and pay for it: with a single recursive Goal, "this measures my goal" and "another team's goal supports mine" are the same relation; a hand-typed percentage is averaged up a tree straight into the appraisal score; status and progress contradict each other and a decreasing metric cannot be modelled; a Key Result's type cannot change without deleting it. The product scope asks to serve roles whose results are not easily quantified and to avoid perverse incentives, and labour courts treat rankings of individuals as organisational harassment.

## Decision

- **Two entities.** A **Goal** is the owned commitment in a Goal Cycle (owner, accountable, ambition, visibility, life cycle, links). A **Key Result** is a measured line inside exactly one Goal. A Goal may have no Key Results; its progress is then `null` ("not measured") and it lives on declared status and a declared outcome.
- **Methodology is a form preset.** "OKR", "SMART", "KPI target" and "simple" only pre-fill the shape. No stored field switches behaviour, and no domain rule names a methodology.
- **Values are stored, never percentages.** A Key Result has a closed kind (`number`, `percentage`, `currency`, `milestone`, `binary`), a direction for the numeric kinds (`increase`, `decrease`, `maintain`) and a source (`update`, `indicator`, `goal`). Progress is a pure function of the definition and the Readings; it is always returned with its **coverage** (measured weight over total weight), a missing value is `unknown` and never zero, raw attainment keeps its sign and may exceed 100%, and a Goal's progress uses each Key Result floored at 0 and capped at 100%.
- **Status is declared, not computed.** `on_track`, `at_risk` or `off_track` is declared in a Goal Update; the area shows a pace hint and a separate stale flag and never overrides the declaration. There is no numeric confidence.
- **The outcome is a human judgement.** `achieved`, `partially_achieved` or `missed` is declared at closing, with no suggested value and no numeric grade; a Goal carries an **Ambition** (`committed` or `aspirational`) so that 70% can be read correctly.
- **No score, no ranking.** No page shows an overall attainment for a person, no list sorts people by progress or attainment, and programme statistics are counts per unit above a minimum group size. An overall attainment exists only in the query other areas read, and only when the cycle uses goal weights.

## Alternatives considered

- **A single recursive Goal.** Cheaper to draw, but visibility, approval and roll-up would branch on "is this node a measure or a commitment".
- **A third "project" entity for deliverables.** Milestone and binary Key Results, plus Initiatives that never count, cover it.
- **Derived status from pace.** Produces red goals their owners cannot explain; linear pace is wrong for seasonal, back-loaded and `maintain` measures.
- **An OKR grade (0.0 to 1.0) or a numeric confidence.** A second number that becomes the score people are ranked by.
- **A hidden binary Key Result for every simple goal**. Rejected: it invents a percentage for qualitative work.

## Consequences

- Every consumer receives `{ value | null, coverage, raw }`, never a bare percentage, and must decide what an unmeasured goal means for it.
- Kind, unit, direction and source of a Key Result never change after the plan lock: the line is dropped and a new one added, so old Readings are never reinterpreted.
- Stepped or interpolated attainment curves are not part of this area; a bonus plan applies its own curve to the raw values.
