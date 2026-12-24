# Foundation

The foundation is the kernel every Huvela area builds on. Each kernel module
lives in `packages/huvela/server/kernel/<module>/` and is reached only through its `index.ts`
([ADR 0010](adr/0010-module-layout.md)); the header of that file is the module's full contract. The
data conventions of [ADR 0013](adr/0013-data-conventions.md) apply to all of them. The words are
defined in [`GLOSSARY.md`](../GLOSSARY.md).

## Kernel modules

| Module | Interface in one line | ADR |
| --- | --- | --- |
| `ids` | `newId()`, `deterministicId(namespace, key)`, `Id`, and the `subjectKinds` registry of what a record can be about. | [0013](adr/0013-data-conventions.md) |
| `time` | `Instant`, `LocalDate`, `LocalTime`, `TimeZone`, `today(clock, zone)`, and injected clocks (`systemClock`, `fixedClock`, `manualClock`). | [0013](adr/0013-data-conventions.md) |
| `quantities` | Exact `Money`, `Rate`, `Ratio`, `Duration` and `roundingPolicy`. | [0013](adr/0013-data-conventions.md) |
| `errors` | `HuvelaError(code, …)`, the closed list of error codes and their copy keys. | [0013](adr/0013-data-conventions.md) |
| `numbering` | `defineNumberSeries(…)`, then `nextNumber(ctx, series, scope)` inside a command: no duplicates, gaps allowed. | [0013](adr/0013-data-conventions.md) |
| `http` | `defineCommand` / `defineQuery` (one transaction each, audited commits), `defineHuvelaRoute` for thin routes, `afterCommit`. | [0010](adr/0010-module-layout.md) |
| `people-port` | `people(ctx)`: the kernel's only way to ask about people, answered by the people area (or a fake in tests and the cast in the demo). | [0014](adr/0014-person-and-employment-relationship.md) |
| `outbox` | `defineEventType`, `publish` inside a command, `subscribe` from composition; at-least-once delivery, `failedDeliveries`, `purgeDeliveredEvents`. | [0010](adr/0010-module-layout.md) |
| `scheduler` | `defineWorkKind`, `schedule(ctx, kind, { subject, key, due, payload })`, `cancel`; the hourly tick runs due work, `failedDueWork` lists what gave up. | [0012](adr/0012-time-driven-work.md) |
| `audit` | `recordAuditEvent` in every command, `writeAccessLog` for sensitive reads, the evidence chain (`appendEvidence`, `verifyEvidenceChain`), `auditTrail`. | [0011](adr/0011-audit-evidence-and-erasure.md) |
| `seeding` | `defineDefaults` / `ensureDefaults` for reference data, the demo marker and `registerExistingDataProbe`. | [0010](adr/0010-module-layout.md) |
| `structure` | Legal Entities, Establishments and Work Locations; `employmentContext(ctx, { relationshipId, date })`, `timeZoneFor`, natural-key `plan*` / `save*`. | [0004](adr/0004-legal-entity-and-establishment.md) |
| `country` | `packFor(entity)`, `capability`, `portFor`, `dataset(entity, key, date)` with its pin, `validateIdentifier`. | [0005](adr/0005-country-layer.md) |
| `rules` | `defineRuleParameter` and `resolveRuleParameter(ctx, { parameter, relationshipId, date })` over law, Collective Agreements, Company Policies and individual agreements. | [0005](adr/0005-country-layer.md) |
| `timeline` | `timelineTable` and `defineTimeline` give `change`, `correct`, `cancelFuture`, `at`, `atMany`, `history` for effective-dated facts. | [0006](adr/0006-effective-dating.md) |
| `periods` | `definePeriodOwner` gives `lock`, `reopen`, `impacts`; writes to watched streams record Period Impacts against overlapping locks. | [0006](adr/0006-effective-dating.md) |
| `calendar` | `calendarOf*`, `isBusinessDay`, `addBusinessDays`, `deadline(ctx, { calendar, rule, anchor })` with the versions it used. | [0005](adr/0005-country-layer.md) |
| `approvals` | `defineRequestType`, `openCase` inside the area's command, `decideCase`; routes, stages, quorum and Substitutes stay inside. | [0007](adr/0007-approvals-tasks-acceptance.md) |
| `tasks` | `publishTemplateVersion`, `instantiateChecklist`, `completeTask`, `reassignTask`; owners and due dates from rules. | [0007](adr/0007-approvals-tasks-acceptance.md) |
| `inbox` | `inbox(ctx, …)` and `inboxCount`: one list of the approvals, tasks, Acceptances and registered area items waiting for the viewer. | [0007](adr/0007-approvals-tasks-acceptance.md) |
| `access` | `readWithAccess`, `population`, `authorize`, `registerCapability`; Access Profiles, Grants and involvement rules. `accessSignature`, `covers` and Aggregate Entitlements constrain aggregate reads. | [0008](adr/0008-access-profiles-and-data-classes.md), [0174](adr/0174-one-involvement-rule-and-area-released-classes.md) |
| `audience` | Versioned Audiences and evaluation through `people-port`, with declared criteria and guarded previews. | [0140](adr/0140-audience-kernel.md) |
| `disclosure` | `suppressionLattice`, `aggregateDecisions` and membership checks implement minimums, complementary suppression, dominance and membership-change rules. | [0063](adr/0063-protected-aggregates-and-the-disclosure-kernel.md), [0161](adr/0161-disclosure-tiers-and-composition-releases.md) |
| `questionnaire` | `publishQuestionnaire`, `openCollection`, `admitRespondent`, `submitAnswers`; Collection protocols and sealed Releases use `disclosure` for suppression. | [0009](adr/0009-questionnaire-engine.md) |
| `devices` | `enrolDevice`, credential verification, `issuePinCode` / `setPin` and `identify`; registered capabilities control what each Device can attest. The caller records the Acceptance or confirmation. | [0173](adr/0173-a-devices-kernel.md) |
| `custom-fields` | `createCustomField`, `setCustomFieldValue`, `customFieldValues`, `customFieldFilter` on registered record kinds. | [0009](adr/0009-questionnaire-engine.md) |
| `catalog` | `defineCatalogKind`, `catalogItems`, `addCatalogItem`, `mapCatalogItem` to official codes read from the pack. | [0005](adr/0005-country-layer.md) |
| `documents` | Versioned storage, access-checked read links, templates and renditions; `requestAcceptance`, `acceptDocument` and `acceptBundle`, including on-behalf and kiosk ceremonies. | [0011](adr/0011-audit-evidence-and-erasure.md), [0007](adr/0007-approvals-tasks-acceptance.md), [0156](adr/0156-one-issuance-front-over-separate-ppe-and-asset-records.md) |
| `notifications` | `defineNotificationType`, then `emit(ctx, { type, recipients, subject, params, key? })` inside a command; preferences, Contact Windows and the Host activity source. | [0010](adr/0010-module-layout.md) |
| `privacy` | Processing Registry, record instances, purpose restriction, `admitRead`, exports, Legal Holds and disposal; restricted records count only under the allowed open-tier workforce-statistics purpose. | [0011](adr/0011-audit-evidence-and-erasure.md), [0162](adr/0162-restricted-records-count-in-workforce-statistics.md) |
| `import` | `registerSheet({ … })` from composition; runs validate, preview, commit and revert through the owner's commands and can declare when history becomes complete. | [0018](adr/0018-import-and-opening-state.md) |
| `agenda` | `registerAgendaSource`, `agendaItems`, Organization items, Responsibility Matrix, completion marks and digests. | [0033](adr/0033-agenda-kernel.md) |
| `action-plans` | `registerOriginKind`, `draftPlan`, `addAction`, `recordPlanUpdate`, `plans` and `myActions`: plans shared across areas without moving the originating record. | [0172](adr/0172-an-action-plans-kernel.md) |
| `analytics` | Registers Fact Sources, Dimensions, Metrics and Released Cells; evaluates cells with Explanations, logs queries, freezes or exports results, and serves population projections and Official Figures. | [0160](adr/0160-metrics-registered-by-areas-evaluated-by-one-kernel.md), [0161](adr/0161-disclosure-tiers-and-composition-releases.md) |
| `nav` | Home cards plus `registerSearchSource` / `search` and `registerForYouSource` / `forYouNow`. | [0010](adr/0010-module-layout.md) |

The foundation also ships one small area, `governance` (data-subject requests, incidents, consents and
the audit and access-log viewers, and ethics referrals, over the `audit` and `privacy` kernels).

## People and structure

The `people` and `org` areas are the two every other area reads about people and the shape of the
Organization. Each is reached through its `index.ts` (one re-export line per
operation group, whose own `index.ts` header is its contract); kernel modules reach people only
through `people-port`, which the `people` area answers.

| Module | Interface in one line | ADR |
| --- | --- | --- |
| `org` | Organisational Units, Cost Centres, Job architecture and optional Positions over time, including `planPositions`; it never names a person. | [0016](adr/0016-organisation-structure-and-managers.md), [0017](adr/0017-positions-are-optional.md) |
| `people` | Persons, personal and protected data, Employment Relationships, Positions, Movements, managers, Directory, retention and import sheets. Answers `people-port` and owns the Population Spine and Cost Allocation history. | [0014](adr/0014-person-and-employment-relationship.md), [0015](adr/0015-movements-and-fact-groups.md), [0162](adr/0162-restricted-records-count-in-workforce-statistics.md) |
| `import` (kernel) | The sheets of `people` and `org` register with it (`registerSheet`); the Opening State of an Organization that starts with history. | [0018](adr/0018-import-and-opening-state.md) |

## How the foundation is checked

- `test/demo/full-story.test.ts` loads the reference defaults and the whole demo story into an
  empty Organization. It checks dependency order, a row fingerprint per table before and after a
  second run, business records from every data-owning area, past Climate Rounds, historical board
  data and production registrations for recruiting capacity and device capabilities. It checks
  audit coverage by written table (with documented exceptions), the evidence chain and that demo
  audit events are never dated in the future.
- `test/db/migrations.test.ts` applies the migrations to the in-memory database and compares them
  with the schema in code; CI's `postgres` job applies them to PostgreSQL and runs concurrent
  writers there (`test/db/postgres.test.ts`). The migration test also checks the journal and snapshot.
  See [`drizzle/README.md`](../packages/huvela/drizzle/README.md).
- CI's last step looks for the demo story and runner in the production server bundle
  (`scripts/check-demo-absent.mjs`).
- `test/areas/people/merge-coverage.test.ts` fails for a column holding a Person id that no
  re-pointing registration of a merge names; `test/areas/people/processing-registry.test.ts`
  checks the retention rules of the people area against the expected table.
- `test/manifest.test.ts` lists every foundation Permission with its suggested Roles;
  `scripts/i18n-parity.mjs` checks that every module and pack file has the same keys in `pt-br`,
  `en` and `es`.

## Parts of a module

A module has a server entry point and only the parts it uses: tables, personal data declarations,
reference defaults, demo facts, a composition registration, a Manifest fragment, a client entry. The
list that reads a part (the composition root, the schema index, the demo seeds, the Manifest, the
client entries) has one line for each module that has it. `test/layout.test.ts` compares the files
with the lists, so a part that nobody lists fails there.
