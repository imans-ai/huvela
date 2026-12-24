# 0103 — Competencies are an area of their own, below performance, learning and career

Status: accepted, 2026-11-14

Reviews by competencies, competency management and training, career paths and succession, recruiting scorecards and job descriptions all need "a competency", its levels and what a Job expects. Among the products studied, one keeps the expected and the assessed level in one table and rewrites the past when a competency is edited, one lets an edit flow into finished cycles and one has no job profile at all.

A `competencies` area owns the library: versioned **Competencies** (name, description, optional kind `knowledge | skill | attitude`, a Catalog group, behaviours), versioned **Proficiency Scales** with anchors, effective-dated **Competency Profile** rows that set the expected level by scope (organisation, leadership, Job Level, Job Family, family × level, Job), and dated **Competency Assessments** per Employment Relationship with their source. It sits above `org` and `people` and below every area that uses it: performance writes assessments when a result is released; learning links courses and reads gaps; career reads profiles and standings; recruiting reads the catalogue. Its interface hides profile resolution (the union of matching scopes, the most specific expected level winning in a fixed order, each row's source returned) behind `resolveProfile` and `standing`.

Only the reviewing manager's released ratings on a proficiency scale become assessments; self and peer input, relative "meets expectations" ratings and learning completions do not.

## Considered options

- **Performance owns the library.** Learning and career would import the whole review machine to read a level.
- **`org` owns it next to Jobs.** A structural area would gain a proficiency model, personal data (assessed levels) and a Processing Registry entry.
- **A kernel module.** The kernel holds meaning-free mechanisms (ADR 0010); a competency has domain meaning, screens, demo data and personal data.
- **A Catalog of names with no levels.** No expected-versus-assessed gap, which is what the product scope asks for.

## Consequences

- The learning and career areas are assumed to build on this area and not to define a second catalogue; if one of them takes over the library, the entities and interface move there unchanged and performance keeps calling the same reads.
- A review pins competency and scale version ids and copies their texts, so editing the library never changes a closed review; trends are drawn only across versions declared comparable.
- Assessed levels are relationship-level `performance` data: they do not cross to a successor relationship's manager after a transfer between Legal Entities.

## Amended (2026-11-14)

Amended by ADR 0120: `recordAssessments` gains the source `direct` under that ADR's limits, and `competencies` gains the operation group `observations`. Company Values are the Catalog kind `org.company_value`; a competency of group `values` may reference one.
