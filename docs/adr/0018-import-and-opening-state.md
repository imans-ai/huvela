# 0018 — Import kernel and the Opening State

Status: accepted, 2026-11-14

## Context

Every customer starts by importing people who were hired over many years. The spreadsheet holds the facts as they are today, not their history. Writing today's job as if it had been true since admission fabricates time in role; inventing a hire Movement would trigger approvals, documents and statutory obligations for a decision Huvela never took. Later areas (leave balances, pay, schedules) will need the same import path.

## Decision

1. **One `import` kernel.** Areas register sheets: columns with Data Classes, match keys, dependencies, `validate(rows, context)` and `plan(rows)`, which returns the area's own commands. Stages: upload to private storage, column mapping, validation into staged rows (background job), preview with a per-row create, update or unchanged diff, commit (background job) in dependency order, all or nothing per Import Run. The Country Pack validates identifiers and official codes. Passwords and Host Users are never importable. The file and the staged rows are disposed 30 days after the run.
2. **Opening State.** An imported Employment Relationship starts on its real admission date. Every other Timeline gets one row valid from the cutover date of the run, or from a per-fact "since" date the customer vouches for, carrying the Import Run and no Movement. Ended relationships are imported with their dates, reason class and last unit and job, for rehire detection and retention.
3. **Unknown is a value.** A Timeline read before its first row returns `unknown`, never a guess, and every area must handle it. History sheets are optional and load as imported Timeline rows, not as Movements.
4. **After go-live** a spreadsheet of changes is a sheet that produces a draft Movement Batch (ADR 0015); it is not a second way to write Timelines.

## Alternatives considered

- **Current facts valid since admission.** False history that contaminates seniority, time in role and any calculation that reads the past.
- **A synthetic hire Movement per person.** Fires the side effects of a decision that was not taken here.
- **Per-row partial commit.** Leaves a half-migrated company and makes "what was imported" unanswerable.
- **One importer per area.** Diverging validation, preview and disposal of files holding personal data.

## Consequences

- The recommended cutover date is the first day of the first period Huvela processes, so that nothing calculated needs facts from before it.
- Undoing a run is possible only while nothing else has touched what it created; afterwards corrections are ordinary commands.
- The `timeline` kernel gains the `unknown` result and an origin marker for imported rows.
