# Psychosocial Assessment

Use `safety.psychosocial` to plan an assessment of one Establishment, unit (including descendants), or Exposure Group. A professional registration must be in force. Survey openings resolve the cohort once, merge small residual groups upward, and freeze the resulting partition. Only the questionnaire kernel receives admissions. The assessment exposes neither a collection ID nor an answer export; For me uses the kernel's normal questionnaire flow.

The Organization has a separate psychosocial minimum (10 by default, configurable down to 5). The effective minimum is the greater of this setting and the questionnaire kernel's survey minimum. If the opening cohort falls below it, the assessment moves to qualitative collection instead. Qualitative collection requires a scope-level Document before closing.

## Template file

Supply a licensed instrument as JSON with these fields:

| Field | Meaning |
| --- | --- |
| `title` | Instrument title, including any qualification the respondent should see |
| `items[]` | Required scale questions about work organization |
| `items[].id` | Unique snake_case item code |
| `items[].text` | Question wording |
| `items[].factor` | Factor code from the psychosocial factor Catalog |
| `items[].direction` | `ascending` uses the listed bands from the lowest point to the highest; `descending` reverses them |
| `items[].bands` | Two to eleven snake_case band codes, one per scale point; adjacent points may share a band |

The loader rejects extra fields, free-text items, demographic dimensions and conditional questions. No instrument ships with the product. The caller is responsible for the licence and for ensuring the wording asks about work organization, not a worker's identity or health.

## Evidence and release

Evidence is cited by reference. For a Document, use the Document ID. Cite a Climate Round ID with a released theme code, or a Goal Cycle ID with `total` or a unit ID. Those sources check the reader's access and suppress results under their own rules. Safety never copies their aggregates into its evidence records.

`recordConclusion` records the professional's conclusions together, with one conclusion per factor for the assessment scope. The level is on the professional's inventory scale; the system does not derive it from a band. `releaseSummary` makes the summary and conclusion levels visible under the summary permission and the reader's structural Grant, or the committee's existing site access. The `safety.psychosocial_reader` reference profile is for managers with a scoped Grant. No assessment command modifies the exposure register.
