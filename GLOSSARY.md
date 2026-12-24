# Huvela

Huvela is an open-source HR and payroll administration application by Imans ("gestão de DP e RH": departamento pessoal and recursos humanos). It runs standalone (one company) or inside Imans as an installable module.

User-facing copy is Brazilian Portuguese first, with English and Spanish; this glossary is in English and gives the Portuguese term where the UI uses one.

## Language

### Product shape

**Huvela**:
The application itself, as a product and a codebase (`@imans/huvela`).
_Avoid_: the HR module, Imans HR

**Imans OSS App**:
A Nuxt layer written against the App Kit that a Host mounts. Huvela is one of them.
_Avoid_: plugin, module (inside this repo), microfrontend

**Host**:
A runtime that implements the App Kit seams and mounts the App Shell plus one or more Imans OSS Apps under one login. The standalone Host is `@imans/host`; Imans is a second Host.
_Avoid_: container, platform, backend

**App Kit**:
The versioned contract (`@imans/app-kit`, MIT) every Imans OSS App is written against: the seams (session, database, storage, jobs) plus the app manifest. Pure TypeScript, no UI.
_Avoid_: SDK, framework, core

**App Shell**:
The chrome every Host renders around an app: layout, navigation, tokens and the `Imans*` components (`@imans/shell`, developed in the App Shell's repository).
_Avoid_: design system (that is the wider one of the App Shell's repository), template, theme

**Manifest**:
What Huvela declares to a Host in `huvela.app.ts`: navigation, permissions, the Postgres schema it owns and its migrations asset.
_Avoid_: config, registration

**Organization**:
The scope every Huvela row belongs to. Exactly one per standalone install; one per Imans Workspace inside Imans. Always from the Host session, never from a request body.
_Avoid_: tenant, account, company (when the scope is meant; an employer is domain data)

**Permission**:
A code `huvela.<resource>.<action>` declared in the Manifest and checked through the Host session's `can()`. Huvela never sees Roles.
_Avoid_: role, access level

**Role**:
A Host concept that groups Permissions (`owner`, `admin`, `editor`, `viewer` in the standalone Host). The Manifest only suggests a mapping.
_Avoid_: profile, job title (those are domain data)

**Kernel module**:
A unit of shared foundation code under `server/kernel/<module>` (ids, time, access, approvals and so on) that areas call; it never calls an area (ADR 0010).
_Avoid_: core, common, utils

**Area**:
A functional part of Huvela (time off, payroll, recruiting, governance) with one server entry point and one client entry point.
_Avoid_: module (when an area is meant), feature, app

**Entry point**:
A module's `index.ts`, the only file other code may import from it: named commands and queries that take the request context and an input.
_Avoid_: service, facade, API (that is the HTTP surface)

**Composition root**:
`server/composition/`, the one place that sees every module: it runs each module's registration once at boot, wiring Country Pack implementations to ports and area handlers to kernel ports.
_Avoid_: container, bootstrap, registry

**Manifest fragment**:
One module's part of the Manifest (`manifest/<module>.ts`): its Permissions, suggested Roles and navigation items, merged into `huvela.app.ts`.
_Avoid_: sub-manifest, module config

**Module part**:
A file through which a module contributes to a shared list (schema, Manifest fragment, registration, privacy declaration, demo seed, defaults, client entry). A module has only the parts that hold something, and the list has one line for each.
_Avoid_: stub, placeholder

**Operation group**:
A cohesive part of an area (`identity/persons`, `movements/engine`) with its own files for whatever it contributes to the area's lists: entry points, schema, ports, privacy declaration, defaults, demo and registration. The area's files are one line per group.
_Avoid_: submodule (the internal submodules of `people` group several operation groups), feature folder

**Frame**:
A shared page that collects contributions through a registry instead of being edited by those who contribute: the Person Record's tabs, the people list's worklists and filters, the Movement form's steps, the sections of People settings.
_Avoid_: slot (a component slot is something else), plugin, extension point

#### Navigation and screens

How the app is laid out for its three audiences, provided by the navigation fragment, the `nav` kernel module and the client conventions.

**Nav section**:
A group of rows in the sidebar, declared once in `manifest/navigation.ts`: `home` (Home, Inbox, Directory), `me`, `team`, and the specialist sections. A module adds a row to a section by id from its own Manifest fragment; a section with no row is not sent to the Host.
_Avoid_: menu, group (a collapsible row is a group in the App Shell)

**Specialist section**:
A drill-down Nav section for the people who run an area (People, Personnel administration, Compensation and benefits, Talent and culture, Insights, Settings, Governance), under `/huvela/<area>/*`.
_Avoid_: admin area, back office

**Home**:
The first page, `/huvela`: Home cards chosen for the viewer by one server query.
_Avoid_: dashboard, overview

**Home card**:
A block on Home contributed by a module: a rule on the server (Permission, visibility, data) and a component in the module's client entry point, under the same id `<module>.<card>`.
_Avoid_: widget, tile

**Search source**:
A module's search over its own records, registered with the `nav` kernel module (`registerSearchSource`). Huvela search asks every source the viewer may use at once, each under its own visibility, and shows the results grouped by source; there is no shared index and no `search` kernel. A source that fails or is too slow is shown as unavailable, which is not the same as finding nothing.
_Avoid_: search provider, index, crawler

**For you now** (Para você agora):
The Home block, a Home card (`nav.for-you-now`), that lists the few things that need the person now. Each module that has such things registers a For you source (`registerForYouSource`); `nav` merges them, dated items first.
_Avoid_: feed, to-do list (Tasks are the Tasks kernel's)

**For me** (Para mim):
The section and pages of one's own data, time, time off, payslips, documents, requests and development, under `/huvela/me/*`. Phone-first: large actions, no tables.
_Avoid_: self-service portal, ESS, my area

**My team** (Minha equipe):
The section and pages of a manager's view of their reports, under `/huvela/team/*`.
_Avoid_: MSS, manager portal

**Team summary** (pt: resumo da equipe):
The block on `/huvela/team` where other areas each show a count about the manager's current reports and a link to their own My team page (`registerTeamSummarySource`). Counts and links only, never a reason, a content or a restricted item.
_Avoid_: team dashboard, team KPIs

**Lens query**:
A query of the owning module written for one view (`timeOff.myRequests`, `timeOff.teamCalendar`). For me and My team pages call lens queries; they never reuse a specialist page with a filter.
_Avoid_: filtered view, scoped endpoint

**Landing page**:
The page that opens a section (`/huvela/me`, `/huvela/team`, `/huvela/settings`) and lists the section's rows the viewer may open.
_Avoid_: hub, index page

**Client entry point**:
`app/kernel/<module>/index.ts` or `app/areas/<area>/index.ts`: the only file pages and other client code import from a module. Its composables, components and Home cards.
_Avoid_: frontend module, plugin

**Nothing here for you**:
The explanatory state of a page the viewer may open but that has nothing for them (no rows of the section apply, a manager with no reports). It stands in for session-specific navigation, which a Host cannot do yet. Not an error, and not the no-access state.
_Avoid_: empty (that is "nothing exists yet"), forbidden

### Domain: foundations

Terms shared by every area. Area terms are added as each area is resolved, before the code that uses them.

#### Data conventions

The value types and table conventions of ADR 0013, provided by the kernel modules `ids`, `time`, `quantities` and `errors` and the schema helpers.

**Tenant table**:
A table of one Organization's rows: it always has `id`, `organization_id`, the unique pair of both and `created_at`, and its foreign keys include the Organization.
_Avoid_: multi-tenant table, scoped table

**Subject Kind** (pt: tipo de registro):
A closed code, registered by the module that owns the records, for one kind of record that other modules may refer to (`legal_entity`, `document`). A reference to a subject is its kind plus its id.
_Avoid_: entity type, model name, polymorphic type

**Local Date** (pt: data):
A calendar day with no time zone, such as an effective date or a birth date.
_Avoid_: date-time, timestamp

**Instant** (pt: instante):
A moment in time, recorded in UTC, such as when something was recorded or a time punch happened.
_Avoid_: timestamp, date (alone)

**Money** (pt: valor monetário):
An exact amount in a currency whose number of minor-unit places is data (two for the real, none for the yen).
_Avoid_: price, float, value (alone)

**Rate** (pt: alíquota, percentual):
A fraction such as a contribution rate, stored as `0.075` rather than `7.5`.
_Avoid_: percentage (as a stored value), factor

**Duration** (pt: duração):
A length of time in whole seconds. Days and months are separate units and are never derived from hours.
_Avoid_: hours (as a stored value), interval

**Rounding Policy** (pt: regra de arredondamento):
The mode, the number of places and the step of a calculation at which a quantity is rounded, declared by a Country Pack for a Rule Parameter and recorded by the calculation that applied it.
_Avoid_: precision, rounding setting

**Enumeration** (pt: lista fixa):
A closed set of codes fixed in code, giving the type, a text column and its check constraint. Lists a customer may extend are Catalogs instead.
_Avoid_: enum type, lookup table

#### Requests and operations

How a request reaches a module, provided by the `http`, `numbering` and `people-port` kernel modules.

**Request context**:
What every operation receives: the Organization of the Host session, the actor, the clock, the Host seams and a correlation id. Inside an operation it also carries the transaction. Operations never build one.
_Avoid_: request, session (the Host's), ctx object

**Actor**:
Who an operation runs for: a Host User, or a machine principal (an API key or a background job).
_Avoid_: user (when a machine may act), caller

**Command**:
An entry-point operation that changes state. It runs in exactly one transaction, together with what the commit checks require.
_Avoid_: mutation, action, service method

**Query**:
An entry-point operation that only reads. It runs in a transaction and never calls a command.
_Avoid_: getter, finder

**Route wrapper**:
`defineHuvelaRoute`, the one way a route under `/api/huvela/ui/` calls an operation. It checks the Host Permission, validates the input, builds the request context and maps typed errors to HTTP.
_Avoid_: controller, middleware, handler (alone)

**Expected Version**:
The version of an aggregate that a caller last read and states when it changes the aggregate. If the current version differs, the result is a version conflict.
_Avoid_: etag, revision (that is a Timeline or Approval Case term)

**Idempotency Key**:
A key the caller chooses for one attempt at a command. Repeating the key returns the first result without running the command again. The same key with different input is refused.
_Avoid_: request id, dedup token

**Commit Check**:
A rule another kernel module registers that runs before every outermost command commits, such as "the command wrote its audit event". A failing check rolls the command back.
_Avoid_: hook, validator

**Outbox**:
The kernel module through which one module reacts to what another did. A command publishes an event in its own transaction. The event is delivered later to each subscriber, at least once, with retries, if and only if the command commits. It is never a way to authorize or to keep a constraint atomic: that work stays in the command.
_Avoid_: message bus, queue, signal, webhook

**Event type**:
A declared kind of event, named `<module>.<entity>.<past-tense>.v<n>`, with the schema of its data. The data holds references (ids and codes), never personal values. A new shape of data is a new version.
_Avoid_: topic, channel, message type

**Subscriber**:
A named reaction of one module (`<module>.<name>`) to an event type, registered from that module's composition file. It runs in a transaction of its own, may run more than once for the same event, and so must be idempotent.
_Avoid_: listener, handler (alone), consumer

**Event Delivery**:
The progress of one event towards one subscriber: pending, delivered, or failed after its last attempt. A failed delivery is kept and shown. A subscriber receives the events of one subject in publication order.
_Avoid_: message, job

**Scheduler**:
The kernel module that is the only place dealing with time-driven work: a module schedules Due Work for an instant and the scheduler runs it once when it falls due, even after downtime. Nothing else in Huvela enqueues timed jobs. "Due", "overdue" and "expiring" shown on screens are still computed when read; Due Work is for what must happen while nobody is looking.
_Avoid_: cron, timer, job scheduler

**Due Work**:
One durable piece of time-driven work: a Work Kind, a subject, the instant it falls due and an idempotency key, with its status (scheduled, done, cancelled, or failed after its last attempt). Its handler re-reads state and does nothing when the work is done or no longer relevant, and is told when it runs late.
_Avoid_: job, task (a Task is work for a person), reminder (one use of it)

**Work Kind**:
A declared kind of Due Work, named `<module>.<name>`, with the schema of its payload; the owning module registers its one handler from its composition file.
_Avoid_: job name, job type

**Tick**:
The scheduler's hourly wake-up per Organization. It runs every Due Work that has fallen due, drains the outbox as a backstop and enqueues the next one. A request of the Organization in an hour with no tick restarts a broken chain; missed ticks are never replayed.
_Avoid_: cron, heartbeat

**Number Series** (pt: numeração):
A declared sequence of human-facing numbers (a protocol, a registration number) with a scope and a format. It may have gaps but never duplicates. The numbers are never keys.
_Avoid_: sequence, counter, auto-increment

**People port**:
The facts about Persons and Employment Relationships that the kernel needs: employment facts, Work Setting, managers and reports, units, display names and picker search. A test fake, a demo adapter and later the people area serve it.
_Avoid_: people service, HR facade

**Access case**:
A check, declared as data and run by the shared matrix, that a route refuses what the actor may not see: the Host denies, another Organization, population exclusion, Data Class removal.
_Avoid_: permission test, security test

#### Demo data and reference defaults

How every screen gets fictional data in development and every Organization gets the reference data it needs, provided by `server/demo/` and the `seeding` kernel module.

**Demo story**:
The one fictional group (Grupo Taruvel) every screen shows in development and demonstration installations: its structure and cast declared once with stable keys and never edited. Modules add their own facts to it.
_Avoid_: fixtures, sample data, seed data (alone)

**Demonstration installation**:
A hosted Huvela installation explicitly set up for trying the product with the fictional demo story and real sign-in, separate from installations that handle real records.
_Avoid_: staging, production data sandbox

**Cast**:
The Persons, Employment Relationships and personas of the demo story, with the named cases each played by a different person.
_Avoid_: test users, dummy employees

**Demo seed**:
A module's part of the demo story (its `demo.ts`): the modules it depends on and the operation that adds its facts through its own entry point.
_Avoid_: fixture loader, migration

**Anchor date**:
The day every date of the demo story is relative to, captured once when the story is loaded into an Organization and kept inside dataset coverage.
_Avoid_: base date, today (alone)

**Demo Organization**:
An Organization the demo story was loaded into. It never transmits anything outside Huvela.
_Avoid_: sandbox, test tenant

**Persona**:
A fictional Host User of the demo story who stands for a kind of user so the product can be seen through that user's eyes. Most are a member of the cast (administrator, HR generalist, payroll analyst, payroll approver, manager, employee); the external processor's contact is linked to no Person.
_Avoid_: role (that is the Host's), test account

**Reference default**:
Versioned data production needs too, such as the default Access Profiles, declared by a module and inserted once per version into every Organization, never over a customer's edit.
_Avoid_: seed data, fixture, preset

#### Employer structure

**Legal Entity** (pt: empresa, pessoa jurídica empregadora):
The employer: a company or person that hires, identified by a tax identifier and belonging to one country. In Brazil, a CNPJ root (or a CPF employer).
_Avoid_: company (ambiguous with Organization), tenant, business unit

**Establishment** (pt: estabelecimento):
A registered unit of one Legal Entity with its own registration number and address. In Brazil, a 14-character CNPJ, CAEPF or CNO.
_Avoid_: branch (when the registered unit is meant), location, department, lotação

**Work Location** (pt: local de trabalho):
Where work physically happens, remote included. It carries a jurisdiction and a time zone and is not a registration.
_Avoid_: site, office, establishment

**Employment context** (pt: contexto do vínculo):
What the structure module answers for an Employment Relationship on a date: its Legal Entity (always known), the Establishment, Work Location and arrangement of its Work Setting (each possibly unknown), their jurisdictions with the place of work, and the time zone to use (Work Location, else Establishment, else Legal Entity), flagged as a fallback when the Work Setting is unknown.
_Avoid_: assignment, org context

**Jurisdiction** (pt: jurisdição):
Where a record's law comes from: a country, and inside it a subdivision (a state) and a municipality. The place of work is the Work Location's jurisdiction, else the Establishment's; the Country Pack decides which one a rule uses.
_Avoid_: locality, region

**Pack data** (pt: dados do pacote):
A value attached to a Legal Entity or an Establishment that only the Country Pack serving its country reads and validates, such as Brazilian tax allocation; never a column of the core tables.
_Avoid_: custom field (that is customer-defined), extra attributes

**First run** (pt: configuração inicial):
The one screen that creates a single-site customer's Legal Entity and its head-office Establishment from a few answers, with every other structure choice defaulted.
_Avoid_: onboarding (that is a people process), wizard

**Natural key** (pt: chave natural):
The business identifiers that find a record without its id, so an import can create or update it: a Legal Entity's country and tax identifier, an Establishment's Legal Entity and registration number. Saving by natural key reports created, updated or unchanged.
_Avoid_: external id, upsert key

**Person** (pt: pessoa):
A human being Huvela holds an identity for because of a candidacy, an Employment Relationship or an on-site placement, independent of any login. Worker, candidate and former worker are derived from related records, never stored on the Person.
_Avoid_: employee (that is a Person with an Employment Relationship), user

**Employment Relationship** (pt: vínculo):
One engagement between a Person and exactly one Legal Entity, of any kind (employee, apprentice, intern, contractor and others), from its start to its end. A Person may hold several, at once or over time.
_Avoid_: contract (a contract is a document of the relationship), employee record, employment

**Host User**:
The login identity a Host provides. It is linked to a Person only by an explicit, audited link.
_Avoid_: account, employee

**Guest** (pt: convidado):
Someone who acts in Huvela without being a Host User, through a scoped, expiring link: a candidate, a pre-hire, a former employee, an external reviewer.
_Avoid_: participant, external user, anonymous user

#### Country layer

**Country Pack** (pt: pacote de país):
The code and Statutory Datasets that implement one country's rules behind the interfaces the core declares. The `generic` pack serves countries without one.
_Avoid_: localization, l10n module, plugin

**Statutory Dataset** (pt: tabela legal):
A versioned, effective-dated table published by an authority (tax brackets, minimum wage, official codes, public holidays), shipped with a Country Pack and never edited by a customer.
_Avoid_: configuration, parameter table, seed

**Port** (pt: porta):
A typed question a module declares for Country Packs to answer, such as validating an identifier or listing holidays. A pack implements a port from a date, fully or partially; core code asks the port and never tests the country. A statutory port is one the `generic` pack never implements.
_Avoid_: hook, adapter (an adapter is a module's implementation of a kernel seam), plugin point

**Capability** (pt: capacidade):
Whether a Country Pack supports a port on a date: supported, partial or unsupported, with notes. The capability map is derived from the ports packs register, never declared apart from them. A screen reads it to show a "records only" notice.
_Avoid_: feature flag, coverage (coverage is a dataset's)

**Dataset Coverage** (pt: cobertura do conjunto de dados):
The last fact date a release vouches for a Statutory Dataset. A statutory calculation for a later date stops with a stale-dataset result naming that date, while recording data still works.
_Avoid_: expiry, validity (validity is when a version is in force)

**Dataset Pin** (pt: fixação da tabela):
What a calculation stores to say which table it used: the pack, its release, the dataset key, the version and the content hash.
_Avoid_: snapshot, reference

**Incomplete Dataset** (pt: tabela incompleta):
A Statutory Dataset version that ships only the rows confirmed from the official source, because the whole table could not be obtained in a form the pack can commit. Its version says what it leaves out, the Country packs page marks it, and a code outside it is refused, never guessed.
_Avoid_: partial table, sample

**Needs-validation list** (pt: lista de pontos a validar):
A Country Pack's list of the readings it encodes that a specialist must still confirm: each entry names the point, the reading implemented, its source and what to confirm, and the code implementing it carries a `needs-validation: <id>` marker. A test fails when a marker has no entry.
_Avoid_: TODO, legal disclaimer

**Countries in use** (pt: países em uso):
The countries of the Organization's Legal Entities, which the Country packs page shows next to the pack serving each.
_Avoid_: enabled countries, locales

**Calendar** (pt: calendário):
The days that count for a Legal Entity, an Establishment or an Employment Relationship's place of work: the pack's national and subdivision holidays, the Organization Days on it, and the pack's Day Kinds. Areas compute deadlines from a calendar, a rule and an anchor date and never do business-day arithmetic.
_Avoid_: holiday table, work schedule (a schedule is a person's)

**Day Kind** (pt: tipo de dia):
A purpose a business day is counted for (`labour`, `banking`), defined by each Country Pack: which weekdays are rest days and which holidays close the day. There is no single notion of business day; in Brazil a Saturday is a labour business day and not a banking one.
_Avoid_: working day (as a global notion), business calendar

**Organization Day** (pt: dia da organização):
A day the Organization adds to a calendar on a Legal Entity or an Establishment: a public holiday the pack does not ship (a Brazilian municipality's, or any holiday in a country on the `generic` pack) or a day the employer observes. Where the pack ships no holidays for a level, the calendar says that only the Organization Days are known there, or that holidays are unknown.
_Avoid_: custom holiday, company holiday (an employer-observed day is one kind of it)

**Rule Parameter** (pt: parâmetro de regra):
One typed value the law lets vary by source, such as the overtime premium or the hour-bank compensation window, resolved for an Employment Relationship on a date together with where it came from.
_Avoid_: matter, setting, rule (a rule is the algorithm that reads parameters)

**Qualifier** (pt: qualificador):
A named dimension, declared by a Rule Parameter in a closed schema, along which its value may differ for different relationships, such as the Job or the weekly-hours band of a salary floor. A source then sets the parameter in rows, each naming some qualifiers and a value; the resolver uses the one row that matches the relationship and keeps it as provenance. No matching row needs review; two matching rows are a conflict.
_Avoid_: dimension, filter, tag

**Collective Agreement** (pt: instrumento coletivo; in Brazil a CCT or an ACT):
An agreement negotiated with a union that sets or changes Rule Parameters for the workers it covers, for a limited term.
_Avoid_: union contract, policy, convention (as a generic word)

**Agreement Scope** (pt: abrangência):
Where a Collective Agreement may apply: a Legal Entity, or one of its Establishments, optionally with the professional category the agreement declares. The Country Pack reads it to propose applicability; it never decides.
_Avoid_: coverage (as a decision), union base

**Clause Version** (pt: versão de cláusula):
One wording of a clause of a Collective Agreement, with its literal text and, where the clause sets a Rule Parameter, the typed value or none (a narrative clause, which forces review). It has its own dates of economic effect, separate from the agreement's term. Once approved it never changes: a change is a new version.
_Avoid_: clause edit, rule

**Applicability Decision** (pt: decisão de enquadramento):
A recorded, dated human confirmation of whether a Collective Agreement applies to an Employment Relationship: applies, does not apply, uncertain or conflict. It is recorded for an Establishment (everyone working there) or for one relationship (which then prevails over its Establishment's). The Country Pack proposes; only a person's confirmed "applies" feeds the resolver, and a change in the employment context or a new agreement asks a person to confirm again.
_Avoid_: union assignment, automatic matching

**Individual Agreement** (pt: acordo individual escrito):
A written agreement between the employer and one Employment Relationship that sets a Rule Parameter where the law allows it (in Brazil, an hour bank of up to six months), backed by the Acceptance that carries the agreed value.
_Avoid_: exception, personal policy

**Company Policy** (pt: política interna):
A rule the employer sets for itself within what law and Collective Agreements allow.
_Avoid_: configuration, collective rule

**Candidate** (pt: candidato):
One value a source offers for a Rule Parameter on a date (the Statutory Dataset, a confirmed Collective Agreement clause version, a Company Policy, an individual agreement), with its origin. The resolver gathers candidates; it never ranks them itself.
_Avoid_: option, override

**Precedence function** (pt: função de precedência):
A Country Pack's pure function for one Rule Parameter that chooses among its candidates, or answers that a person must review or that two candidates conflict. There is one per parameter, never a global chain.
_Avoid_: priority list, hierarchy, most favourable rule

**Floor check** (pt: verificação de piso):
The test of one candidate against a limit the law puts on it (a minimum, such as the 50% overtime premium, or a maximum, such as six months of hour bank by individual agreement). A candidate that fails it is never applied.
_Avoid_: validation, cap

#### Time

**Timeline** (pt: histórico com vigência):
The dated sequence of values of one fact about a subject, where each value holds from one date until the next.
_Avoid_: history table, audit log, version

**Change** (pt: alteração):
A new value that takes effect on a date because reality changed.
_Avoid_: update, edit

**Correction** (pt: retificação):
A replacement of a value that was recorded wrongly, keeping what was recorded before.
_Avoid_: fix, edit, change

**Supersession** (pt: substituição de registro):
How a Timeline row stops being believed without being edited or deleted: the row keeps its values and records when, and by which row, it was replaced. A Correction, a cancelled future Change and a row shortened by a later Change all supersede, so "as known at" an earlier instant still returns what was believed then.
_Avoid_: overwrite, soft delete

**Origin** (pt: origem):
The Movement or the Import Run that wrote a Timeline row; at most one of them.
_Avoid_: source, provenance

**Movement** (pt: movimentação):
A dated business decision about an Employment Relationship (hire, promotion, transfer, termination) that produces Changes on one or more Timelines.
_Avoid_: event, transaction

**Movement Review** (pt: revisão da movimentação por outra área):
An advisory reading of a whole Movement proposal that another area registers (compensation's range check); its warnings show on the proposal and never block it. Not an authority.
_Avoid_: approval, check (a Movement Guard refuses; a review only warns)

**Movement Guard** (pt: pré-condição da movimentação):
A precondition another area registers on a Movement type (a termination carries an Offboarding Case with a current assessment); while it refuses, the Movement cannot be submitted. Not run for a Correction or an Import Run. Not an authority.
_Avoid_: validation (a fact group's), authority

**Movement Origin** (pt: origem da movimentação):
The record of another area a Movement was proposed from, as the area and that area's own reference (an Offboarding Case), stored on the Movement and fixed when it is created.
_Avoid_: source, origin (a Timeline row's, which is the Movement or Import Run that wrote it)

**Period Lock** (pt: fechamento):
The record that an area closed an interval (a payroll competence, a time sheet, a review cycle) and what it used.
_Avoid_: freeze, close flag

**Period Impact** (pt: impacto em período fechado):
The notice that a later Change or Correction touches a locked interval and needs a decision from the area that locked it.
_Avoid_: recalculation, reopen (a reopen is one possible resolution)

**Watched Stream** (pt: fluxo observado):
A named kind of write that is not a Timeline row (a punch, a treatment, a calendar day), declared once by the module that writes it, which a Period Lock may watch for a subject; the writer reports each write and the lock's owner gets a Period Impact (ADR 0044).
_Avoid_: feed, event (an outbox event is not the guarantee)

#### Decisions and work

**Approval Case** (pt: aprovação):
One request for a decision on a specific revision of something, with its stages, deciders and decisions.
_Avoid_: workflow, request (the request is the area's own record)

**Approval Route** (pt: rota de aprovação):
The ordered stages, and who decides each, that an Approval Case follows.
_Avoid_: workflow, flow, route (alone)

**Request Type** (pt: tipo de solicitação):
A kind of request an area registers with the approvals kernel: the subject it is about, the typed facts conditions may use, its default Approval Route in code and what the area does when a case resolves.
_Avoid_: workflow type, form

**Route Variant** (pt: variante de rota):
An Organization's own Approval Route for a Request Type, published as immutable numbered versions and chosen by its conditions; without one that matches, the default route in code applies.
_Avoid_: custom workflow, override

**Stage** (pt: etapa):
One step of an Approval Route: a set of Seats decided in parallel, with a quorum (all, any or a number of Seats). Stages follow each other in order.
_Avoid_: level, step (a step is one person's part in a stage)

**Seat** (pt: assento):
One approver rule of a Stage (line manager at level n, Unit Head, holders of an Access Profile in scope, a named person); any one person the rule resolves to may fill it, and the quorum counts Seats.
_Avoid_: slot, approver (alone)

**Fallback Holder** (pt: responsável subsidiário):
Who decides a Stage nobody else can decide, named by every Approval Route. A Stage never approves itself.
_Avoid_: default approver, admin

**Sole-authority Decision** (pt: decisão por autoridade única):
The recorded exception to "nobody decides their own request": when the Fallback Holder is the requester alone, the requester decides with an explicit statement. Never on a Stage a Country Pack requires, nor for a Request Type that switches it off.
_Avoid_: self-approval, auto-approval

**Substitute** (pt: substituto, suplente):
A person who stands in for an approver for a dated period.
_Avoid_: delegation, proxy

**Task** (pt: tarefa):
A piece of work assigned to someone with a deadline, usually an item of a checklist instantiated from a template.
_Avoid_: to-do, activity, ticket

**Task Template** (pt: modelo de checklist):
The items of a checklist: for each, its owner rule, its deadline relative to an anchor date, the evidence it requires and the items it waits for. A published Task Template version never changes; a change is a new version, and a Checklist already started keeps the version it was started from.
_Avoid_: workflow, process definition

**Checklist** (pt: checklist):
The Tasks one Task Template version, or one definition an area resolved for the run (stored on the Checklist), produced for named anchors and a context (a newcomer's onboarding, the review of a break-glass), with owners and deadlines fixed when it started. A deadline counts from a named anchor or from the day another item is done or waived. Tasks can be added later with a reason, anchors can be moved (rescheduled, after a dry run that says what would move), and a participant can be bound after it started. It is done when every Task is done, waived or cancelled.
_Avoid_: task list (the table's name only), project, case

**Hidden Checklist** (pt: checklist oculto):
A Checklist opened ahead of time that shows in no Inbox and sends no notification until its area releases it (a preboarding opened before the offer is accepted).
_Avoid_: draft checklist

**Waived Task** (pt: tarefa dispensada):
A Task closed without being done, with a reason class and a note; a Cancelled Task is closed because it is no longer needed. Both are terminal states distinct from done, and neither holds back the Tasks that wait for it.
_Avoid_: skipped task

**Completion on behalf** (pt: conclusão em nome de):
A user completing the Task of an owner who has no Host User (a plant worker), recorded as done on that person's behalf, with a note.
_Avoid_: proxy completion

**Required Evidence** (pt: evidência exigida):
What completing a Task needs: nothing, a confirmation, a Document of a type, a Questionnaire answered, an Acceptance, or a record of a kind another module answers for (a Delivery, a Work Access). The tasks module checks it by asking the module that owns it.
_Avoid_: attachment, proof

**Inbox** (pt: pendências):
Everything that waits for the current person: approval steps, Tasks, Acceptances and what areas add through Inbox Sources. Its items are grouped by urgency (overdue, today, the next seven days, later); its History lists what the person already decided, completed, accepted or saw.
_Avoid_: notifications, bell, feed

**Inbox Source** (pt: fonte de pendências):
What an area registers so that its own pending work for a person (review work, a Read Confirmation Request, a due Formality) joins the Inbox, with the renderer its items are shown with. Each source gives work, acted on where the item links, or Inbox Acknowledgements.
_Avoid_: feed, provider, inbox item

**Inbox Acknowledgement** (pt: aviso):
An Inbox item that asks a person only to see something; they clear it with "seen", which its source records. It decides nothing, and it is neither an approval nor an Acceptance: no exact text is kept and nothing is evidence.
_Avoid_: ciência (the Acceptance level), acceptance, read receipt

**Notification** (pt: notificação):
A message that something happened. Reading it completes nothing.
_Avoid_: alert, inbox item

**Notification Type** (pt: tipo de notificação):
The kind of a Notification, declared in code by the module that emits it: its copy, its default channels, whether it is mandatory (never muted) and whether it is sensitive.
_Avoid_: template, event (an outbox event is something else)

**Notification Category** (pt: categoria de notificação):
The group a Notification Type is shown under in the preferences and the Organization's settings (Approvals, Tasks, Access), by default the module that declares the type. A person or an Organization can reset a whole category to its default at once.
_Avoid_: topic, section, group

**Required channel** (pt: canal obrigatório):
A Channel that cannot be turned off for a Notification Type, shown locked with its reason: for a person, every channel of a mandatory type; for the Organization, the app channel of a mandatory type.
_Avoid_: floor, locked channel

**Channel** (pt: canal):
A way a Notification reaches its recipient: the app (the list and the Host's bell) or, once the Host can send it, e-mail, which carries only a generic notice and a link.
_Avoid_: medium, transport

**Contact Window** (pt: janela de contato):
When a channel outside the app may reach a person: their working time, from their Work Schedule, else their Establishment's setting in its time zone, else the Country Pack's default, the union over their relationships. An in-app Notification is written at once; external delivery waits for the next window. An Establishment that works in shifts may declare it has no single window. The pack says whether the Organization may relax it (ADR 0145).
_Avoid_: quiet hours, delivery window, do-not-disturb

**Urgent notification type** (pt: tipo de notificação urgente):
A Notification Type declared urgent in code, the only kind that breaks the Contact Window, unless the pack refuses (the intranet's safety alert). Mandatory and important types never break it.
_Avoid_: priority, emergency flag

**Batched notification** (pt: notificação agrupada):
One unread Notification that counts repeated events of a type sharing a batch key for one recipient ("comments on my post", one per Publication); once read, the next event starts a new one.
_Avoid_: digest, summary

#### Access

**Data Class** (pt: classe de dado):
A category of personal data with its own access rule, such as compensation, clinical health or protected characteristics. Every field holding personal data has one.
_Avoid_: sensitivity level, field permission

**Access Profile** (pt: perfil de acesso):
A named bundle of Permissions and Data Classes that can be granted, such as "payroll analyst". Versioned: a Grant keeps the version it was made with. An Organization's own profile can be retired once none of its Grants is in force or scheduled; a retired profile gives no new Grant.
_Avoid_: role (a Host concept), profile (alone), person record

**Reference Access Profile** (pt: perfil de acesso padrão):
An Access Profile Huvela ships as reference data (employee, manager, HR generalist and the others areas add), named by copy and extended only by new versions. The profile editor offers each one, at its current version, as a starting point for a profile of the Organization's own; it is never retired.
_Avoid_: preset (the editor's word for the act of starting from one), template, system role

**Grant** (pt: concessão de acesso):
The dated assignment of an Access Profile to a Host User over a population.
_Avoid_: role assignment, share, delegation

**Population** (pt: população):
The subjects one rule lets an actor act on: themself (Self Rule), their current reports (Reporting-line Rule), or a Grant's Legal Entities and organisational units with their descendants (or everyone), narrowed by a Population Kind for an Area Grant. Decided as of today; never added up across rules.
_Avoid_: scope (alone), visibility, audience

**Population Kind** (pt: tipo de população):
A population an area defines for its Area Grants, named `<area>.<snake_case>` and registered once at boot: the people the area's own records assign, as of the moment of each read (`compensation.review_assignment`: the people one planner plans in one Compensation Review).
_Avoid_: audience, custom population, predicate

**Area Grant** (pt: concessão da área):
A Grant an area command gives, in its own transaction, of one of that area's reference Access Profiles over a Population Kind it registered, bound to one record of the area (a Compensation Review, a committee seat). The launching actor is its grantor; reassignment re-issues it, and the area ends it when the record closes. It shows on the Grants page like any other Grant, with its area and record, and an administrator may end it there, which the area is told.
_Avoid_: review Grant (alone), automatic Grant, temporary access

**Self Rule** (pt: regra do titular):
A linked Person reads their own data of the classes fixed in code, clinical health included, and changes it only where the owning area offers a self-service operation.
_Avoid_: own access, me-access

**Reporting-line Rule** (pt: regra da linha de gestão):
A manager reads directory, employment and time data of the relationships that report to them today, built by the people area. A former manager keeps nothing; a Contract Coordinator, a Dotted-line Manager or a Substitute gets nothing from it.
_Avoid_: team scope, hierarchy filter

**Break-glass** (pt: acesso de emergência):
A short Grant a user gives themself in an emergency, with a reason reviewers are told about at once. It never reaches clinical health, whistleblower identity or talent, never carries an Aggregate Entitlement or an aggregate code of Insights, and never opens the diversity page.
_Avoid_: sudo, superuser, override

**Designated Reviewer** (pt: revisor designado):
A person without a clinical profile who may open clinical health data (a medical certificate, an accident attestation) through a named Grant that ends within twelve months, whose Population never includes the reviewer or the reviewer's reporting line, and which gives nothing until the reviewer accepted a confidentiality Policy Document. Every open is counted for the privacy officer.
_Avoid_: medical reviewer (unless a clinician), certificate admin

**Grant Constraint** (pt: restrição da concessão):
A limit a Grant carries, declared by its Access Profile or by the command that gives it: a maximum duration, its holder's own line left out of its Population, or an Acceptance required before it takes effect. The three together make a Designated Reviewer.
_Avoid_: grant condition, policy (alone)

**Person-user Link** (pt: vínculo de usuário):
The explicit, audited statement that a Host User is a given Person, made by an administrator and never by matching e-mail. It gives the Self Rule and, through the Person's relationships, the Reporting-line Rule.
_Avoid_: account mapping, user match

**Seen User** (pt: usuário visto):
A Host User Huvela has seen sign in to the Organization. Only Seen Users can be linked or given a Grant; listing others needs the Host.
_Avoid_: member, registered user

**Person-level Data Class** (pt: classe de dado da pessoa):
A Data Class about the Person rather than one relationship: directory, personal identity, protected. Readable when one rule covers at least one of the Person's relationships. Every other class is relationship-level and decided per Employment Relationship.
_Avoid_: global field, shared data

**Self-only Record** (pt: registro só do titular):
A record no Grant, Access Profile or break-glass opens: only its subject reads it, and a data-subject export includes it. The Voluntary Self-identification is one.
_Avoid_: private record, hidden record

**Access Projection** (pt: projeção de acesso):
What the access module does to rows an area reads: keeps those inside the actor's Population, removes the fields of classes the one rule a row is read under lacks, and writes the Access Log.
_Avoid_: field masking, filter

**Person Record** (pt: ficha):
The page that shows what the viewer may see about one Person and their Employment Relationships.
_Avoid_: profile (collides with Access Profile), employee page

#### Records

**Questionnaire** (pt: questionário):
A versioned set of questions that areas use for reviews, surveys, assessments, interviews and forms.
_Avoid_: form, survey (a survey is one use), instrument

**Respondent** (pt: respondente):
A person invited to answer a Questionnaire.
_Avoid_: participant, guest

**Collection** (pt: coleta):
One run of a published Questionnaire version, in one Identity Mode, with a Minimum Group Size, the Group Dimensions its Respondents are admitted with and the Data Class of its answers and participation, which the area that opens it declares. An area opens it, admits Respondents and closes it.
_Avoid_: survey, campaign, round

**Identity Mode** (pt: modo de identificação):
How a Collection stores who answered: `identified` (the response names the Respondent), `confidential` (it does, but areas receive only aggregates) or `anonymous` (the response has no link to the Respondent at all). Fixed once the first response arrives.
_Avoid_: anonymity flag, privacy setting

**Admission** (pt: convite para responder):
The permission for one Respondent to answer one Collection, once. Its record is the Participation. The owning area may withdraw an Admission nobody answered; a withdrawn Admission cannot be seen or answered and is not counted.
_Avoid_: token, invitation link, assignment

**About Subject** (pt: assunto da resposta):
The record an Admission and its response are about, named by the admitting area as a subject kind and id (one evaluation of a Candidacy, one learner's attempt). A Respondent is admitted once per Collection and About Subject, so one interviewer scores two candidates in one Collection. Never in an anonymous Collection.
_Avoid_: target, reviewee (one use), topic

**Response Draft** (pt: rascunho de resposta):
The unsent answers of one Admission to an identified or confidential Collection, kept on the server so that the Respondent resumes on any device. Replaced under its version, deleted on submission, and disposed after 30 days without a save. An anonymous Collection never has one: its drafts stay on the device.
_Avoid_: autosave, partial response

**Response Revision** (pt: revisão da resposta):
One of a Respondent's submissions to an identified Collection: 1, then one more each time the owning area returns the response with a reason and the Respondent submits again. Every revision is kept; results count only the effective one, the latest not returned.
_Avoid_: version (that is a Questionnaire's), amendment, resubmission record

**Answer on behalf** (pt: resposta registrada em nome de):
A response to an identified Collection that staff record for a Respondent who cannot answer in the app (a candidate, a plant worker, a pre-hire), received on paper, by phone or in person. Allowed only under the Host Permission the area declared when it opened the Collection; the response names the means and who recorded it in every read. Never in an anonymous or confidential Collection.
_Avoid_: proxy answer, assisted response

**Item Condition** (pt: condição da pergunta):
The `showIf` of a Questionnaire item: the item is shown only when an earlier choice or yes/no item was answered with one of the options it names. One level only: the item it names has no condition of its own. A hidden item is not required and its answer is not stored.
_Avoid_: skip logic, branching, conditional section

**Not Applicable** (pt: não se aplica):
An answer a scale or eNPS item may offer when its definition allows it. It is stored as an answer of its own, counted apart in aggregates and left out of means and scores.
_Avoid_: N/A as a scale point, blank, skipped

**Participation** (pt: participação):
The record that a Respondent was admitted to a Collection and whether they answered, kept apart from the response with no key to it.
_Avoid_: completion, attendance

**Group Dimension** (pt: dimensão de agrupamento):
An attribute an area gives each Respondent at admission (a unit, an establishment), by which a Collection's results may be filtered and broken down. Codes or ids, never names.
_Avoid_: demographic, segment, cut

**Minimum Group Size** (pt: tamanho mínimo de grupo):
The fewest responses a cell of anonymous or confidential results must have to be shown, never below 3. An anonymous Collection takes the larger of its Protocol's Organization Minimum when it opens and the one the opening area asks for; an identified or confidential one defaults to 5.
_Avoid_: threshold (alone), k

**Organization Minimum** (pt: mínimo da organização):
The Minimum Group Size an Organization sets for one Protocol family, kept as dated rows with the reason and who set it: 5 for surveys and 3 for rater groups until it is changed, never below 3. Raising it and lowering it need separate Permissions; a change applies only to Collections opened afterwards, and changing one family never changes the other.
_Avoid_: global threshold, k-anonymity setting

**Sealed Buffer** (pt: área selada):
Where a `survey` Collection keeps its answers while it is open: one row per submission with a random id, the group values and the answers, and no Person, Admission or time. Closing the Collection computes its Release from the buffer and deletes it.
_Avoid_: staging table, queue, pending responses

**Survey Seat** (pt: vaga anônima de pesquisa):
An Admission to a `survey` Collection held by a one-time code instead of a Person, for people without a login. Designed in the schema; no command issues or redeems one yet.
_Avoid_: token, ticket, Seat (that is an approver rule)

**Complementary Suppression** (pt: supressão complementar):
Hiding further cells of a result so that a hidden cell cannot be computed from the shown ones and their total.
_Avoid_: masking, secondary hiding

**Joint Rule** (pt: regra conjunta):
The suppression a Release applies to all its views, items and detail at once (ADR 0130): each cell is shown, hidden or shown as bands only, so that no hidden cell can be computed from the released ones; a hidden total releases nothing. Decided by the `disclosure` kernel, the only implementation of suppression.
_Avoid_: joint check, k-anonymity

**Custom Field** (pt: campo personalizado):
An attribute an Organization adds to a kind of record, with a type and a Data Class.
_Avoid_: extra field, property, question

**Extensible Entity** (pt: entidade extensível):
A kind of record an area registers so that an Organization may add Custom Fields to it (a Person, an Employment Relationship, a Position). The area says how a record is found and whom it is about; nothing else can carry Custom Fields.
_Avoid_: custom object, model

**Catalog** (pt: catálogo):
A coded list an area uses (leave types, reasons, document types), holding official items from a Country Pack and items the Organization adds.
_Avoid_: enum, lookup, type table

**Catalog Kind** (pt: tipo de catálogo):
One Catalog, declared in code by an area or a pack: its key (`people.movement_reason`), its name and the Statutory Dataset its official items come from, if any. Where that dataset is a statutory table in the area's own shape (time off's Absence Types), the kind declares a projection that reads its codes and labels as official items, so one dataset serves the area and the Catalog.
_Avoid_: list type, category

**Official Item** (pt: item oficial):
A Catalog item read from a Country Pack's Statutory Dataset: a code and table version fixed by the law or an official table, never edited, relabelled or reused by the Organization.
_Avoid_: system item, default item

**Organization Item** (pt: item da organização):
A Catalog item the Organization added (or that a reference default added for it), with its own code, labels per data locale and active dates. It may be mapped to an Official Item, and must be wherever the pack requires a mapping.
_Avoid_: custom item, user item

**Official Mapping** (pt: correspondência oficial):
The link from an Organization Item to the Official Item it stands for in a pack, with the table version it was made against; what an area sends to a government system instead of the Organization's own code.
_Avoid_: translation, alias

**Document** (pt: documento):
A file Huvela keeps about a subject, with a type, versions and a Data Class. A Person's identity papers are Documents of specific types.
_Avoid_: attachment, file

**Document Version** (pt: versão do documento):
One file of a Document, with its content hash, the media type read from its content, and how it came to be (uploaded, generated or signed). It is a draft until issued; an issued version is Evidence and never changes. A correction is a new version that supersedes the issued one and says why.
_Avoid_: revision, copy, replacement

**Document Request** (pt: solicitação de documento):
Asking a Person for a Document of a type by a due date the calendar computes. The Person fulfils it by uploading, which leaves a draft for review, or an HR user by storing the Document; it may be the evidence a Task waits on.
_Avoid_: document task, upload request

**Write-only Upload** (pt: envio sem leitura):
A Document Version whose uploader is told that the file was sent and is never served its content, such as a worker's medical certificate. Others read it by the usual rules.
_Avoid_: blind upload, sealed file

**Clinical Review** (pt: revisão de conteúdo clínico):
A staff member's answer on an uploaded file that may say more than it should: confirming it has no clinical content, or flagging it, which raises its Document to the clinical health class for good. A Person's own upload of occupational health data waits for it before it is issued.
_Avoid_: clinical check, medical screening

**Rendition** (pt: representação):
One named form of a Document Version's file: the `original` as stored, or a `display` image or `thumb` image made from it. A rendition belongs to its version, is stored with it and never changes; it is never a version of its own. It is read through the same check as its version.
_Avoid_: thumbnail version, preview file, derivative

**Read Link** (pt: link de leitura):
A short-lived address from which a viewer who may see a Document Version downloads it. Issuing one is checked by the access rules and written to the Access Log; storage keys and permanent addresses never reach the client.
_Avoid_: download URL, public link, share link

**Acceptance** (pt: aceite; ciência when it only acknowledges):
The evidence that a person acknowledged, agreed to or signed an exact text at a moment.
_Avoid_: approval (a decision by someone with authority), consent (a legal basis), read receipt

**Acceptance Level** (pt: nível de aceite):
How strongly an Acceptance binds: acknowledgement (the person states they read it), simple electronic signature (the person agrees to it; built in), or qualified signature (through a Signature Provider). Each Document Type and each request states the level it needs; a Country Pack may raise it, never lower it.
_Avoid_: signature type, strength

**Acceptance Request** (pt: pedido de aceite):
Asking one Person to accept one Document Version at a level, with the statement and, where the agreement carries one, the agreed value. It waits in the Person's Inbox until accepted, superseded by a newer version, withdrawn, or closed by an Acceptance on behalf that records a refusal or an inability to sign; only that Person can accept it in the app.
_Avoid_: signature request (unless the level is a signature), approval request

**Acceptance on behalf** (pt: aceite registrado em nome de):
An Acceptance Request answered from paper by someone other than the Person (a Custodian, a storeroom clerk, a training coordinator): signed, with the scanned hand-signed copy attached; refused; or unable to sign, both with a note and optional witnesses. The recorder is named from their session. Only a signed copy completes the request; a refusal or an inability leaves it not accepted.
_Avoid_: proxy signature, assisted acceptance, signature by delegation

**Acceptance Ceremony** (pt: cerimônia de aceite):
One moment and one gesture that complete several pending Acceptance Requests of one Person (the items handed over at once), each keeping its own Acceptance, statement and hash; on paper, one signed copy is attached to all of them. It fails as a whole when one request is no longer pending. Never one composite statement replacing each owner's Acceptance (ADR 0156).
_Avoid_: bundle signature, combined acceptance, batch accept

**Required Signer** (pt: signatário obrigatório):
Someone who must sign one Document Version, under a role the requiring area names: a Person, asked through an Acceptance Request, or an external party (a school, a training entity) who signs only on paper. Each is pending until signed, refused or unable, with the means (in the app, a Signature Provider, or on behalf); the version's signatures are complete when every one signed.
_Avoid_: co-signer, approver, witness

**Kiosk Acknowledgement** (pt: ciência no quiosque):
An Acceptance at the acknowledgement level given by a worker at an enrolled kiosk after presenting their Worker PIN, recorded with the method `kiosk_pin` and the Device. Never a signature; the same version may be acknowledged again later from the person's own session.
_Avoid_: kiosk signature, PIN signature

**Signature Provider** (pt: provedor de assinatura):
An external service, supplied by a Host behind a port, that collects a qualified or external signature, or signs files Huvela generates with the developer's or the employer's certificate (a Detached Signature). Without one, the qualified level is not available, generated files stay unsigned drafts, and nothing pretends otherwise.
_Avoid_: e-signature integration, signer

**Detached Signature** (pt: assinatura destacada):
A signature kept in its own file beside the file it signs (CAdES), made by a Signature Provider with the developer's or the employer's certificate, such as the signature of an AFD or an AEJ.
_Avoid_: signed file, embedded signature (that is PAdES, inside a PDF)

**Document Template** (pt: modelo de documento):
Text with Merge Fields from which Huvela generates Documents. A published Template Version never changes; a change is a new version.
_Avoid_: form, layout, mail merge

**Merge Field** (pt: campo de mesclagem):
A named value a template may insert, declared in code with its Data Class. A template names fields only; it holds no expressions, conditions or formulas.
_Avoid_: variable, placeholder, tag

**Policy Document** (pt: política documental; documento de política):
A Document the employer publishes to the people on its Member List, each asked to accept every version it publishes. A new version never carries an earlier Acceptance over. Each publication is announced to other areas (the services area's Articles, the intranet). Not a Company Policy, which is a rule value.
_Avoid_: policy (alone), announcement, Company Policy

**Member List** (pt: lista de membros):
Who a Policy Document asks to accept its versions: people added by name, or the members of an Audience version, stored on the day of each publication. Nothing re-evaluates the Audience later and nobody is taken off the list by it; a person added later is asked for the version in force.
_Avoid_: audience (of a policy), distribution list, recipients

**Evidence** (pt: evidência):
A record that must never change because it proves what happened: an original time punch, an Acceptance, an issued document, a transmitted filing and its receipt.
_Avoid_: log, history

**Audit Event** (pt: evento de auditoria):
A record, written by every command in its own transaction, of who did what to which subject and why, naming the fields that changed and the rows that hold them. It never holds a value of a sensitive Data Class, and nobody can change it.
_Avoid_: change log, history, log entry

**Unattributed Source** (pt: origem não atribuída):
A command an area declares, from its composition file, through which a report is recorded with no actor: while it runs as the outermost command, every Audit Event it records says that nobody identified acted and names the command instead, and it may not read sensitive data. It is what lets a worker report a hazard with "your name is not stored with this report".
_Avoid_: anonymous report (the session still knows who is signed in), anonymous event

**Access Log** (pt: registro de acesso):
One record per read, download, export or read-link issuance that returned a sensitive Data Class: who, allowed by which Grant or rule, through which entry point, about which subjects. It never holds values. The access projection writes it, never an area.
_Avoid_: audit log (that is the Audit Events), read log

**Evidence Chain** (pt: cadeia de evidências):
The hash chain of one Organization over the content hashes of its Audit Events and Evidence. A changed or missing record breaks the chain, while the content itself may still be disposed of at the end of its retention.
_Avoid_: blockchain, ledger

**Immutable table**:
A table whose rows a database trigger, installed by its migration, protects from update and delete. Only the disposal path gets past the trigger.
_Avoid_: read-only table, append-only (alone)

**Disposal path** (pt: descarte):
The one privileged way to delete or anonymise protected rows when their retention ends: proposed by the system, approved in batches, audited, and blocked by a Legal Hold.
_Avoid_: purge, hard delete, cleanup

**Processing Registry** (pt: registro das operações de tratamento):
The list of what personal data each area holds, why, on which legal basis and for how long.
_Avoid_: data map, privacy config

**Legal Hold** (pt: bloqueio legal):
An instruction that stops disposal of specific records while a dispute or inspection lasts: any of a Person, a Legal Entity, a processing activity and a record instance.
_Avoid_: freeze, lock

**Processing activity** (pt: operação de tratamento):
One entry of the Processing Registry, declared by a module in its `privacy.ts`: the personal data some of its tables hold, with Data Classes, purpose, default legal basis, retention rule and export and erase handlers. Named `<module>.<activity>`.
_Avoid_: data category, privacy declaration (alone)

**Processing overlay** (pt: complemento do registro):
What one Legal Entity records over time about a processing activity: a controller other than itself, the privacy officer's contact, the recipients, notes on the legal basis and a retention period at or above the legal minimum, which replaces the pack's default period.
_Avoid_: privacy settings

**Retention rule** (pt: regra de guarda):
The code a processing activity names for how long its records are kept once their purpose ends. The Country Pack gives its legal minimum in months and may propose a **default period** (a policy, not law); an Organization may set any period at or above the minimum. A record is kept `max(minimum, Organization period ?? default period ?? 0)` months from its anchor. A rule the pack does not list is retained without end.
_Avoid_: retention period (alone), TTL

**Retention state** (pt: estado de guarda):
Where a record (a Person's data under one processing activity at one Legal Entity, or one **record instance** of it, such as a Candidacy, when its owner keeps one clock per instance) stands: active; retained-restricted from the day its purpose ended, out of person-level use (search, lists, drill-through, exploration by person, automation and alerts about a person) and readable only with a logged reason; disposed once a disposal batch removed it. A retained-restricted record still counts in **open-tier statistics** when its activity declares it (ADR 0162, amending ADR 0011), until disposal.
_Avoid_: archived, soft-deleted, inactive

**Open-tier statistics** (pt: estatísticas de camada aberta):
Counts and rates with no Guarded or protected dimension, no join to a sensitive Fact Source and no person grain. A processing activity may declare that its records keep counting in them while retained-restricted (the workforce-statistics activity of `people`); disposal deletes those rows with the record.
_Avoid_: anonymous statistics (the rows are pseudonymised personal data)

**Statistics objection** (pt: oposição às estatísticas):
A data subject's objection to an activity counting their records in open-tier statistics (LGPD art. 18 §2). From the day it is recorded the Person is left out of every new computation, active or restricted, and the activity's owner removes their rows.
_Avoid_: opt-out

**Retention confirmation** (pt: confirmação do prazo de guarda):
That someone confirmed, for one processing activity at one Legal Entity, the retention period in force where the pack proposes a default period. Until it is confirmed, and again whenever the period in force changes, disposal proposals relying on it carry the validation flag.
_Avoid_: retention approval

**Disposal batch** (pt: lote de descarte):
The records the system proposes for disposal together because their retention ended and no Legal Hold covers them; a person approves the batch, and the disposal path executes it, re-checking holds record by record. A batch also lists the **clocked items** that fell due, each disposed of alone by its owner's handler.
_Avoid_: purge job, cleanup run

**Item clock** (pt: guarda por item):
An item-scoped retention rule a module registers for single records of one processing activity that end on their own day, not with the Person's record (a stored "first opened" date, a comment, the text of a hidden Recognition): one or more triggers, each a number of days after a date of the item (a **field**, such as its expiry) or after something that happens to it (an **event**, such as the request closing), the earliest winning. An item under a clock is a **clocked item**; while no trigger has a date it is never due.
_Avoid_: TTL, item retention period, sweep

**Data-subject request** (pt: requisição do titular):
A request a Person makes under a privacy right (confirmation, access, correction, erasure and the others of LGPD art. 18), registered with a protocol number, tracked against the legal deadline of its right where the Country Pack knows one, answered with what Huvela holds about the Person, and closed with an outcome and the answer given. It may span Legal Entities; its deadline is then the earliest of theirs.
_Avoid_: privacy ticket, DSAR (alone), personal data request

**Consent record** (pt: registro de consentimento):
A Person's consent to one optional processing purpose at one Legal Entity, proved by an Acceptance the Person gave or by recorded evidence of how it was given, until withdrawn or expired. Never recorded for processing the Processing Registry declares on another legal basis.
_Avoid_: opt-in, agreement, acceptance (that is the evidence, not the consent)

**Subject Locator** (pt: localizador de titular):
What an area registers with the governance area so that a Data-subject request arriving with only an e-mail or a phone finds the records the area holds under that contact, including those that have no Person yet (a recruiting Intake, a Contact Suppression). It returns references, never the values it holds.
_Avoid_: contact search, lookup

**Incident record** (pt: registro de incidente de segurança):
A security incident that affected personal data, recorded whether or not it is communicated: when the controller learned of it, what it affected, whether it may cause relevant risk or damage and why, and the communications to the authority and the data subjects it owed, each with its legal deadline.
_Avoid_: breach (alone), security event, ticket

**Ethics channel** (pt: canal de denúncias):
The governance area's channel where misconduct, harassment and discrimination are reported and followed up (Lei 14.457/2022 art. 23 for companies with a CIPA), with its own Data Class (`whistleblowing_identity`) outside every standard profile and outside break-glass. One per Organization: its address (where a person reports), and whether it is receiving Ethics Referrals. Read by its **handlers** only (`huvela.ethics.handle`).
_Avoid_: ombudsman, ouvidoria, hotline, Suggestion Box (anonymous, never a report)

**Ethics Referral** (pt: encaminhamento ao canal de denúncias):
A matter another area hands to the Ethics channel (`governance.referToEthics`): the area it came from with an optional reference to the record, and the text the reporter wrote or agreed to pass on. The reporter is stored only when they consent, apart from the referral. The referring area learns nothing back but the referral's id; the handlers take it up into the channel's own procedure.
_Avoid_: denúncia (the report itself), hand-over (the intranet's step that ends in a referral), complaint

### Domain: people and structure

Terms of the people and organisation areas.

#### Person

**Identifier** (pt: documento de identificação, identificador):
A number or code an authority gave a Person, typed by a scheme the Country Pack declares (CPF, NIF, passport). One scheme per pack is primary and unique.
_Avoid_: document (a Document is a file), ID

**Person Code** (pt: código da pessoa):
An optional number the Organization gives a Person that survives rehire. It is never the Registration Number.
_Avoid_: matrícula, badge number, employee number

**Civil Identity** (pt: dados civis):
The dated facts of a Person's civil documents: legal name and its parts, social name, sex as in documents, marital status, nationalities, education level, birth data and parents' names. Birth data and parents' names change only by Correction.
_Avoid_: personal data (wider), profile (the profile is what the person publishes)

**Legal Name** (pt: nome civil):
The full name in a Person's civil documents, one authoritative string with optional given and family parts.
_Avoid_: full name, real name

**Social Name** (pt: nome social):
The name a person uses instead of the legal name. It replaces the legal name everywhere except legal output.
_Avoid_: nickname, preferred name (the preferred name is the everyday name a person picks)

**Display Name** (pt: nome de exibição):
A Person's name rendered for a purpose: `everyday`, `formal`, `legal`, `sort` or `initials`. Only `legal` may show a Legal Name that a Social Name hides.
_Avoid_: name (when the purpose matters), full name

**Duplicate Candidate** (pt: possível duplicidade):
A Person proposed for review as maybe the same human as another Person or a draft, from the name with the birth date, the e-mail or the phone. Never merged or refused automatically.
_Avoid_: duplicate (before review), match

**Merge** (pt: unificação):
The reviewed joining of two Persons found to be one human: every reference to the absorbed Person moves to the survivor in one step, both histories are kept, and the absorbed Person becomes a **Tombstone**. Refused when unique Identifiers conflict or both Persons are linked to a Host User. It has no inverse.
_Avoid_: dedupe, combine, unmerge

**Tombstone** (pt: marcador de registro unificado):
What is left of a Person absorbed by a Merge: the id, with a pointer to the survivor, and the absorbed Person's own history (names, contacts, evidence). References that were not moved resolve through it.
_Avoid_: deleted person, ghost

**Operational Window** (pt: janela operacional):
How long after the last day of a Person's last relationship the rest of their record stays in ordinary HR use (final pay, filing corrections) before it becomes retained-restricted. An Organization setting, 180 days by default (a policy, not law). The profile and emergency contacts leave ordinary use at once.
_Avoid_: grace period, retention period

**Person Reach** (pt: alcance da pessoa):
The rows through which access reaches a Person: one per Employment Relationship, plus one with no relationship that only an Organization-wide Grant or the Person themself reaches. Another area may add rows of its own source, such as one per Candidacy with the Opening's Legal Entity and unit. Each row names its **Reach Source** (`via`, such as `people.person` or `recruiting.candidacy`) and may carry a unit of its own, and a capability reaches only the rows of the sources it travels through: the people area's rows unless its owner names others (ADR 0071).
_Avoid_: person population (a Person has no population of their own)

**Dependant** (pt: dependente):
A human recorded under a Person because some purpose needs them. A Dependant is not a Person unless they are also one in their own right.
_Avoid_: family member, relative, beneficiary (a beneficiary is one purpose)

**Dependant Designation** (pt: finalidade do dependente; in the UI "dependente para fins de ..."):
The dated statement that a Dependant counts for one purpose, such as income tax, family allowance or a health plan.
_Avoid_: dependant type, enrolment, designation (alone)

**Statutory Declaration** (pt: declaração para fins legais):
A protected characteristic recorded because the law requires it in a filing, such as race or colour and disability in Brazil.
_Avoid_: diversity data, self-identification

**Voluntary Self-identification** (pt: autoidentificação voluntária):
What a Person chooses to say about themself for diversity purposes. Only the Person reads it individually.
_Avoid_: autodeclaração (that is the Statutory Declaration of race), diversity profile

**Quota Eligibility** (pt: elegibilidade à cota):
The dated determination that a Person counts towards a legal hiring quota, with its basis and validity and without the medical evidence.
_Avoid_: PCD flag, disability status, enquadramento

**Personal Data Change Request** (pt: solicitação de alteração de dados pessoais):
A Person's request to change or correct their own data, decided by someone with access to that Data Class.
_Avoid_: personal data request, data-subject request (that is a privacy right handled by governance), ticket

**Field Group** (pt: grupo de dados):
A part of a Person's personal data that changes as one unit under one Change Policy and has one Data Class: the address, the personal phone, the emergency contacts, the names.
_Avoid_: section, tab, form

**Change Policy** (pt: política de alteração):
Who changes a Field Group: the Person directly, the Person by a Personal Data Change Request, or only HR. The Organization chooses within the bounds its Country Packs set.
_Avoid_: permission, workflow

**Visibility Restriction** (pt: restrição de visibilidade):
A protective measure that removes a Person from the Directory, search and the org chart.
_Avoid_: hidden profile, directory restriction

**Directory** (pt: diretório):
What every colleague may see about the people of the Organization: a fixed set of work facts plus what each person chose to publish.
_Avoid_: profile (collides with Access Profile), employee list

**Incoming Card** (pt: cartão de chegada):
What the future manager of an applied hire or transfer sees before the start date: the person's name, Job and start date, and nothing else.
_Avoid_: pre-hire card, new joiner profile

**Restriction Placeholder** (pt: marcador de restrição):
What the org chart and a person chip show where a Visibility Restriction hides someone: the box stays, with nothing about the person.
_Avoid_: hidden person, anonymous node

**Org Chart** (pt: organograma):
A picture of the Organization on a Reading Date: units with their head, headcount and open positions (the units view), or people joined by their Reporting Lines, with Dotted-line Managers as dashed lines (the people view). A Restriction Placeholder stands where a Visibility Restriction hides someone, and a list of the same facts sits beside it.
_Avoid_: hierarchy tree, org tree

**Reading Date** (pt: data de leitura):
The date a screen shows the Organization as of. It is chosen on a scrubber with a mark wherever the data changes, moves the picture and never writes anything.
_Avoid_: effective date (that is the date a write takes effect), as-of field

#### Employment Relationship

**Relationship Kind** (pt: tipo de vínculo):
What an Employment Relationship is in the core: employee, intern, officer, contractor or external worker.
_Avoid_: employment type, contract type (that is a Contract Term), category

**Worker Category** (pt: categoria do trabalhador):
The official classification of an Employment Relationship in its country, from the Country Pack; each belongs to one Relationship Kind. In Brazil, eSocial Tabela 01.
_Avoid_: kind, employment type

**Relationship Status** (pt: situação do vínculo):
Where an Employment Relationship stands on a date: pre-hire, active, ended or cancelled, plus whether the person is away.
_Avoid_: engagement (reads as employee engagement), state, employee status

**Registration Number** (pt: matrícula):
The number that identifies an Employment Relationship within its Legal Entity. Never changed and never reused.
_Avoid_: employee number, badge, Person Code

**Termination** (pt: desligamento, rescisão):
The Movement that ends an Employment Relationship: the last day worked (inclusive) and a reason; the relationship is `ended` from the next day. A term reaching its planned end never ends a relationship by itself.
_Avoid_: dismissal (one kind of reason), offboarding (the wider flow)

**Reinstatement** (pt: reintegração):
The Movement that removes the end of an ended Employment Relationship: the same relationship and Registration Number continue, and the end stays in history.
_Avoid_: rehire (a rehire is a new relationship), reactivation

**Chain** (pt: encadeamento de vínculos):
Employment Relationships of one Person linked to their predecessors: a rehire, a transfer to another Legal Entity of the group, a succession of employer or a conversion (an internship becoming employment). Each link is a new relationship with its own Registration Number.
_Avoid_: history (the History tab shows a chain as chapters), reopening

**Recognised Service** (pt: tempo de serviço reconhecido):
The date from which an Employment Relationship's seniority is counted when agreed on a rehire or transfer. Written with the hire and changed only by Correction; statutory seniority is computed by packs and payroll from the Chain.
_Avoid_: seniority date (statutory), tenure

**External Party** (pt: entidade externa):
A company or institution that takes part in an Employment Relationship without being the Legal Entity: a staffing agency, a service provider, a contractor's own company, a school, a training entity.
_Avoid_: supplier, counterparty, third party

**Contract Coordinator** (pt: responsável pelo contrato):
The person inside the Organization who is the contact for a contractor or an external worker. Not a manager.
_Avoid_: manager, supervisor

**Classification Review** (pt: revisão da natureza do vínculo):
A confidential human assessment of whether a contractor or external worker shows signs of disguised employment.
_Avoid_: risk score, enquadramento

**Relationship Traits** (pt: características do vínculo):
What an Employment Relationship takes part in on a date (payroll, headcount, time tracking, leave accrual, managing others, performance and disciplinary processes): the defaults of its Relationship Kind, narrowed by its Worker Category. Other areas read the traits and never the kind or the category.
_Avoid_: flags, employee type, eligibility

**Registration Series** (pt: sequência de matrículas):
The series a Legal Entity's Registration Numbers are allocated from when a relationship is confirmed, in a format the Organization chooses; it continues above the highest number typed or imported.
_Avoid_: counter, sequence (in UI copy)

**Fact Group** (pt: grupo de fatos):
One kind of dated fact of an Employment Relationship (status, Contract Terms, Work Setting, Assignment, base pay), kept as a Timeline by the area that owns it and written only by a Movement or an Import Run.
_Avoid_: section, tab, field group (that is a Person's personal data)

**Contract Terms** (pt: condições contratuais):
The dated conditions of an Employment Relationship: Worker Category, contract type, planned end, contracted hours.
_Avoid_: contract (a contract is a Document)

**Work Setting** (pt: local e modalidade de trabalho):
The Establishment, Work Location and work arrangement (on site, hybrid, remote) of an Employment Relationship on a date.
_Avoid_: workplace, lotação, work location (that is the place itself)

**Assignment** (pt: alocação):
The Organisational Unit, Job, optional Function and optional Position of an Employment Relationship on a date. Exactly one at any time.
_Avoid_: lotação, position (that is the slot), allocation of cost

**Cost Allocation** (pt: rateio):
How the cost of an Employment Relationship is divided among Cost Centres on a date.
_Avoid_: alocação, assignment

**Movement Batch** (pt: movimentação em lote):
One decision that applies the same kind of Movement to many Employment Relationships, all or none.
_Avoid_: bulk edit, mass update

**Correction Movement** (pt: movimentação de correção):
A Movement that points to an applied Movement whose effective date has arrived and writes Corrections from the same date, approved like any Movement. The corrected Movement stays applied and unchanged.
_Avoid_: reversal, adjustment, data fix

**Stale Movement** (pt: movimentação desatualizada):
A Movement that was not applied because a row it was based on changed after it was proposed; it goes back to its author to be proposed again.
_Avoid_: conflict, expired

**Authorized Movement** (pt: movimentação autorizada):
A Movement approved by its Movement Authority but not applied yet: nothing about the person changes and nobody is told until it is applied at release (a dismissal's Communication, a review's release). It is withdrawn with a reason, or expires when it is not used in time.
_Avoid_: approved movement, scheduled movement

**Movement Authority** (pt: autoridade da movimentação):
The resolved record that decided an Authorized Movement (the Movement's own Approval Case, a Decision Package, a Promotion Nomination), of a registered authority kind. It covers exactly one payload, named by its hash, authorises one Movement, and is never used twice.
_Avoid_: approval, permission

**Career History** (pt: histórico profissional):
The merged story of a Person's Employment Relationships: their Movements and the entries other areas contribute, one chapter per relationship, filtered by Data Class and audience.
_Avoid_: timeline (that is one fact), audit trail

**History Contributor** (pt: contribuidor do histórico):
What another module registers to add entries to the Career History, each with a Data Class, the lowest audience that may see it and a title safe for that audience.
_Avoid_: feed, plugin

**Opening State** (pt: situação inicial):
The facts of an imported Employment Relationship as of the cutover date. Before it they are unknown.
_Avoid_: saldo de abertura (reserved for balances), initial load, history

**Import Run** (pt: importação):
One execution of an import, from the uploaded file to the commit.
_Avoid_: batch, upload

**Import Sheet** (pt: planilha de importação):
What a module registers so its records can be imported: stable column codes with types and Data Classes, the match key that finds an existing record, the sheets it depends on, and a plan made of the module's own commands. One file feeds one sheet.
_Avoid_: template, importer, dataset

**Staged Row** (pt: linha preparada):
One row of an uploaded file inside an Import Run, with its issues and the action committing it would take (create, update or unchanged). Disposed with the file.
_Avoid_: draft row, temp record

**Cutover Date** (pt: data de corte):
The date an Import Run's facts are true from: the Opening State starts on it. Usually the first day of the first period Huvela processes.
_Avoid_: go-live date, migration date

**Record Completeness** (pt: completude do cadastro):
Whether an Employment Relationship has what a given purpose requires, with what is missing and what that blocks.
_Avoid_: pendências (that is the Inbox), validation

**Document Type Policy** (pt: política do tipo de documento):
The rules for every Document of one type in an Organization: whom it is about, its Data Class and retention, whether its expiry is tracked, the Acceptance level, who uploads and who reads it, and the personal-data group it is evidence of. The Country Pack gives the default.
_Avoid_: document settings, document config

**Document Requirement** (pt: exigência de documento):
A rule that an Employment Relationship needs a Document of a type, under conditions from a closed list (kind, Worker Category, Job, Establishment, Legal Entity, a foreign nationality, work arrangement), asked for at a trigger. It comes from the Country Pack or the Organization; a pack's cannot be removed, only held outside Huvela.
_Avoid_: checklist item, mandatory document (as a free flag)

**Held Outside Huvela** (pt: guardado fora do Huvela):
The mark an Organization puts, with a reason, on a pack's Document Requirement whose Document it keeps elsewhere. The requirement stays and counts as satisfied; the reason is shown wherever it is.
_Avoid_: waived, dropped, exempt

**Requirement Exemption** (pt: exceção ao requisito):
HR's decision, for one Employment Relationship, that one requirement of Record Completeness does not count for one purpose, with the reason, who decided and a date by which it is followed up. It does not end by itself; it is lifted. Unlike Held Outside Huvela, it is about one relationship, not the Organization.
_Avoid_: waiver (that is a Journey Item's), override, confirm anyway

**No-show Cancellation** (pt: cancelamento por não comparecimento):
The cancellation of a confirmed Employment Relationship whose worker never came in, asked within the days the Country Pack allows after the start date and refused when any area objects (time recorded, a payroll run); later, or with an objection, the ending is a termination.
_Avoid_: abandonment (abandono de emprego is a dismissal for cause), no-show termination

#### Organisation

**Organisational Unit** (pt: unidade organizacional; the UI shows its type, such as diretoria, área or equipe):
A node of the management structure: a group of people under one head, inside another unit. It is not an Establishment and may span Legal Entities.
_Avoid_: department, team (as entity names), unidade (alone: in Brazil it reads as a site)

**Unit Head** (pt: responsável pela unidade):
The Employment Relationship appointed to lead an Organisational Unit for a period.
_Avoid_: department manager, owner

**Cost Centre** (pt: centro de custo):
An accounting bucket that people costs are charged to.
_Avoid_: lotação, department

**Job** (pt: cargo):
A kind of work the Organization employs people to do, with a title, a description and official codes from the Country Pack.
_Avoid_: position (the slot), role (a Host concept), designation

**Function** (pt: função):
A second, optional Job reference on an Assignment for the role actually exercised, such as a position of trust.
_Avoid_: role, job

**Position** (pt: posição):
A headcount slot: one authorised place for a Job in an Organisational Unit, which exists whether or not someone holds it. Optional per Organization.
_Avoid_: job, cargo, vacancy (that is an open Position being recruited for)

**Position Management** (pt: gestão de posições):
The Organization setting, off by default, under which every Assignment references a Position whose unit and Job it mirrors. Switched on once, by the Position Backfill.
_Avoid_: headcount control (a broader goal), position mode

**Position Backfill** (pt: carga inicial de posições):
What switching Position Management on does: one Position per current Assignment, created and linked to it, writing no new fact.
_Avoid_: migration, import

**Handover Overlap** (pt: sobreposição para passagem de função):
The dated period, up to a Position's overlap date, during which its holders may exceed its capacity while one hands over to the next.
_Avoid_: double occupancy, overstaffing

**Reporting Line** (pt: linha de reporte; in the UI "gestor imediato"):
Who manages an Employment Relationship on a date: the head of its unit, or a named manager.
_Avoid_: hierarchy, supervisor field

**Dotted-line Manager** (pt: gestor matricial):
A second manager shown on the org chart who has no access and no approval rights over the person.
_Avoid_: functional manager (as if it carried authority), secondary manager

**Acting Manager** (pt: gestor interino):
Someone appointed to manage in place of a vacant headship or an absent manager for a period, with the manager's team and rights. Different from a Substitute, who only decides approvals.
_Avoid_: substitute, delegate, interim (alone)

**Management Appointment** (pt: nomeação de gestão):
A dated record that makes an Employment Relationship the Unit Head of an Organisational Unit, or the Acting Manager over a headship or a named manager, with who appointed it. The appointee is never the person who appoints.
_Avoid_: assignment (that is the unit and Job of a relationship), role

**Access Diff** (pt: diferença de acesso):
What a change to headships or reporting lines would do before it is recorded: which relationships gain or lose which manager on its date, and so who gains or loses a team.
_Avoid_: preview (alone), impact

**Reporting Edge** (pt: aresta de reporte):
One derived row saying who managed one relationship over an interval and how the manager was found. Rebuilt from the recorded facts on every change; never authoritative.
_Avoid_: manager field, hierarchy table

**Reorganization** (pt: reorganização):
A planned change of the management structure on one date: units created, moved or closed and the people moved with them.
_Avoid_: restructure, bulk transfer

**Unit Type** (pt: tipo de unidade):
The label an Organisational Unit shows (company, division, department, team, or the Organization's own), an item of the Catalog `org.unit_type`. It carries no behaviour.
_Avoid_: level, unit kind

**Design Revision** (pt: revisão do desenho organizacional):
A counter of the Organization's edits to its organisation design (the unit tree, headships and reporting lines). Every such edit takes its lock first, so two concurrent edits cannot both pass their cycle checks.
_Avoid_: version (that is one record's Expected Version)

### Domain: time off

**Time Off** (pt: ausências e férias):
The area that owns every kind of time away from work: vacation, leaves, justified and unjustified absences.
_Avoid_: leave management, PTO

**Absence** (pt: ausência; afastamento for a long one):
The dated fact that a person is or will be away under one Employment Relationship, whatever the reason. Other areas read Absences, never requests.
_Avoid_: leave (one kind of Absence), time off entry, occurrence

**Absence Segment** (pt: trecho da ausência):
A stretch of an Absence with one Absence Treatment. A sickness has one segment paid by the employer and another awaiting the social-security decision.
_Avoid_: part, phase

**Absence Timeline** (pt: linha do tempo de ausências):
The Timeline of an Employment Relationship that says, for every date, present, away or partly away.
_Avoid_: attendance, calendar

**Absence Type** (pt: tipo de ausência):
The kind of an Absence as a customer or a statute names it (vacation, sick leave, bereavement), an item of a Catalog that carries the type's rules.
_Avoid_: leave type, reason

**Absence Category** (pt: categoria de ausência):
The closed core classification of Absence Types (vacation, sickness, work accident, parental and so on) used for labels, analytics and visibility, never for legal effects.
_Avoid_: group, family

**Absence Treatment** (pt: tratamento da ausência):
What a segment means legally: whether the contract is interrupted or suspended, who pays, and what the time counts for. Answered by the Country Pack and pinned on the segment.
_Avoid_: effects, flags

**Time Off Request** (pt: solicitação de ausência):
A person's ask for time away, with its periods and its Approval Case. Approved, it produces Absences.
_Avoid_: leave application, absence request

**Time Off Notice** (pt: comunicado de ausência):
A worker's notice of an absence of a protected type (sickness with a certificate, bereavement, marriage). It opens no Approval Case: it records a reported Absence that HR confirms with the evidence.
_Avoid_: request (nobody may refuse it)

**Amendment Request** (pt: pedido de alteração):
A Time Off Request that changes or cancels an approved one, which stays in force until the amendment is decided.
_Avoid_: edit, revision (that is a resubmission before approval)

**Entitlement Lot** (pt: lote de direito; in Brazil, a período aquisitivo):
One grant of time off with the period in which it is earned, the date it becomes available, the deadline to use it and its origin.
_Avoid_: allocation, allowance, bucket

**Leave Ledger** (pt: extrato de saldo):
The append-only entries (grants, accruals, consumption, expiry, cash-outs, reversals) against Entitlement Lots from which a balance is derived.
_Avoid_: balance table, counter

**Lot Reservation** (pt: reserva de saldo):
What a pending Time Off Request holds on Entitlement Lots, earliest deadline first. It is not a ledger entry: it becomes consumption when the Absence is written and is released when the request is rejected, returned or withdrawn.
_Avoid_: hold entry, pending debit

**Balance Adjustment** (pt: ajuste de saldo):
A signed correction of one Entitlement Lot with a reason, asked by a leave administrator and posted to the Leave Ledger only when another one approves it. Restoring the days returned to an expired lot into a new lot is a restoration, posted at once.
_Avoid_: manual edit, balance override

**Termination Effect** (pt: efeito do desligamento):
What the reaction to an applied termination did to one Absence or waiting Time Off Request (cancelled, ended on the last day, withdrawn), or could not do. When the termination is cancelled it waits on HR's worklist to be restored or left as it is; nothing is restored by itself.
_Avoid_: rollback, undo

**Leave Policy** (pt: política de ausências):
A customer's rule for earning time off, built from a closed set of methods and kept in immutable versions.
_Avoid_: plan, accrual rule

**Entitlement Regime** (pt: regime legal de direito):
A statutory rule for earning and scheduling time off, implemented by a Country Pack in code and not editable by the customer. Brazilian vacation is one.
_Avoid_: statutory policy, preset

**Vacation** (pt: férias):
The annual paid rest a statute grants. In Brazil it is governed by an Entitlement Regime with acquisition and concession periods.
_Avoid_: holiday (a Calendar day), annual leave for the Brazilian case

**Vacation Programming** (pt: programação de férias):
Placing a person's vacation periods on the calendar, by the employer or from the worker's proposal, with the Country Pack's checks.
_Avoid_: scheduling (collides with work schedules), planning

**Vacation Notice** (pt: aviso de férias):
The generated Document that tells a worker their vacation dates, acknowledged through an Acceptance.
_Avoid_: vacation letter

**Cash-out** (pt: abono pecuniário in Brazil):
Turning part of an Entitlement Lot into pay instead of rest, at the worker's request where the statute allows it.
_Avoid_: encashment, selling days

**Collective Absence** (pt: ausência coletiva; in Brazil, férias coletivas):
One employer decision that puts a whole population (a company, establishments or units) away on the same dates, applied as one Absence per person.
_Avoid_: shutdown request, mass leave

**Blackout Period** (pt: período de bloqueio):
An interval in which an Organization discourages or refuses discretionary time-off requests for a unit. It never stops a protected Absence Type or the recording of an actual absence.
_Avoid_: block list, freeze

**Check Level** (pt: nível da verificação):
How a Country Pack classifies a statutory check: error, exception, warning or needs review. Fixed in pack code.
_Avoid_: severity, strictness setting

**Programming Exception** (pt: exceção de programação):
The record that someone with the authority went ahead despite a check of level exception: the check, the reason, the evidence and who decided.
_Avoid_: override, waiver

**Absence Formality** (pt: formalidade da ausência):
A step an Absence requires beyond its dates (a notice, a payment, a filing, an exam, a decision), with a due date, a responsible party and evidence of completion.
_Avoid_: task (a Task is assigned checklist work), milestone

**Medical Certificate** (pt: atestado médico):
The document a health professional issues to justify an absence. Its administrative facts and its file are held apart, under different Data Classes.
_Avoid_: sick note, doctor's letter

**Benefit Case** (pt: caso de benefício previdenciário):
The record of a social-security benefit tied to an Absence: the request, its state and the decision.
_Avoid_: INSS process, claim

**Return Case** (pt: caso de retorno ao trabalho):
The record opened when a benefit ended or was denied and the person's fitness to return is not settled.
_Avoid_: limbo

**Protection Fact** (pt: fato de estabilidade):
A leave-derived fact, with a window, that protects an Employment Relationship from dismissal (a pregnancy notice, an accident benefit, a paternity leave).
_Avoid_: stability flag, job guarantee

**Occurrence Reference** (pt: referência da ocorrência):
The opaque pointer an Absence keeps to the Safety Occurrence or Accident Report it follows: stored as given, never resolved by time off, with no foreign key.
_Avoid_: accident link, CAT number

**Recognised Nexus** (pt: nexo reconhecido):
The finding, after an Absence was recorded as a sickness, that it is work-related; time off records it as a Correction to a work-accident type and publishes it once.
_Avoid_: NTEP (one way social security recognises it), reclassification

**Attendance Gap** (pt: falta a classificar):
A settled day on which a person was expected at work and did not appear, reported by time tracking and waiting for a person to classify it as an Absence or not.
_Avoid_: no-show, missing day

**Agenda** (pt: calendário de DP):
The consolidated calendar of deadlines, recurring events, closing periods and tasks of the personnel department, computed from what every area contributes.
_Avoid_: compliance calendar, task list

**Agenda Item** (pt: item do calendário de DP):
One dated entry of the Agenda with its responsible party, its completion and a reference to the evidence.
_Avoid_: event, reminder

**Agenda Source** (pt: fonte do calendário):
What an area or a Country Pack registers to contribute Agenda Items of one obligation family.
_Avoid_: provider, feed

**Responsibility Matrix** (pt: matriz de responsabilidades):
Who answers for each family of Agenda Items in each Legal Entity: an Access Profile, a named Person or an external party.
_Avoid_: RACI, ownership table

### Domain: time tracking

Terms of the `timeclock` and `worktime` areas. "Time clock" (pt: ponto) is a label in the UI, not a term; the kernel module `time` holds date and time value types and is unrelated.

#### Recording

**Recorder** (pt: registrador de ponto):
A source of punches with its own unbroken sequence: the built-in program, an external clock or an external program.
_Avoid_: clock (alone), REP (that is a Brazilian classification), device (a Device is hardware enrolled to punch)

**Recorder Classification** (pt: classificação do registrador):
What a Country Pack says a Recorder is before the law. In Brazil: managerial (no formal claim), REP-C, REP-A or REP-P.
_Avoid_: recording mode, certified, homologated, compliant

**Program Registration** (pt: registro do programa):
The evidence that lets a Recorder or the treatment program make a formal claim: the developer, the registration number, the covered release, the technical certificate and the signing certificate. Huvela ships none.
_Avoid_: certification, licence

**Recorder Journal** (pt: registro sequencial do registrador):
The append-only, gapless, hash-chained sequence of everything a Recorder recorded: punches and the Recorder's own events (clock adjustments, enrolments, outages).
_Avoid_: log, audit trail (the audit trail is the kernel's)

**Punch** (pt: marcação):
The fact that a worker marked a moment at a Recorder. It has no "in" or "out" of its own and is never edited or deleted.
_Avoid_: clock-in, check-in, attendance record, batida (in copy)

**Punch Receipt** (pt: comprovante de marcação):
What the worker can see after each Punch: who, when, where it was recorded, its sequence number and hash. Only a registered Recorder's receipt is the statutory comprovante.
_Avoid_: ticket, proof (alone)

**Device** (pt: dispositivo):
Hardware enrolled for an Establishment by the `devices` kernel, such as a shared tablet used as a kiosk or a Notice Screen. The time clock binds a Device to a Recorder.
_Avoid_: terminal, clock

**Punch Policy** (pt: política de marcação):
What an Establishment allows and collects at a Punch: the methods, whether location or a photo is read, and the notice shown first. It is not a Company Policy.
_Avoid_: punch rules, geofence settings

**Capture Evidence** (pt: evidência de captura):
The coordinates, photo and network address read at a Punch when the Punch Policy asks for them, kept apart from the Punch and more restricted than it.
_Avoid_: punch metadata, tracking data

**Raw Marks File** (pt: arquivo de marcações brutas):
A Recorder's records in Huvela's own CSV layout, whose first line says it is not an AFD and has no legal effect. It leaves out the marks of people the reader may not see and counts them.
_Avoid_: AFD (that is a Brazilian statutory file), time-clock file

**Attribution** (pt: atribuição da marcação):
Saying which Employment Relationship an imported Punch belongs to when the Recorder's file did not settle it.
_Avoid_: matching, mapping

**Source File** (pt: arquivo de origem):
A raw file an external Recorder produced (in Brazil an AFD), kept byte for byte as it was received, with its layout version, its range and the Recorder's own sequence numbers. Receiving the same file twice changes nothing.
_Avoid_: upload, import (the import is what journals it)

**Recorder Enrolment** (pt: cadastro no registrador):
The decision that a worker identifier on a Recorder (a CPF on a plant clock) means a given Employment Relationship from a date on. An Attribution records one; the Recorder's next files are matched with it. The latest decision wins.
_Avoid_: Enrolment (that is a Benefit Plan's), mapping, badge registration

**Attribution Inbox** (pt: marcações sem vínculo):
The imported Punches no Recorder Enrolment matched, one entry per Recorder and worker identifier, waiting for an Attribution.
_Avoid_: unmatched queue, orphan punches

**Acquisition** (pt: completude da coleta):
Whether the Punches of a Recorder have arrived for a day: an imported file covers it, none of the Recorder's own numbers is missing around it and nothing waits in the Attribution Inbox. A built-in Recorder receives its Punches as they happen.
_Avoid_: completeness (alone), sync status

#### Working time

**Work Schedule** (pt: jornada, modelo de jornada):
A reusable description of when work is expected: a repeating pattern of shifts and rest days, a flexible target, "as rostered" or "as worked".
_Avoid_: shift (alone), roster, timetable, working hours (the contracted amount is in contract terms)

**Shift Template** (pt: turno):
One working day's shape: its work, break and standby segments in local time, and to which day its time belongs.
_Avoid_: shift (alone), slot

**Crew** (pt: turma):
A named group of people at one Establishment who rotate together and are planned together.
_Avoid_: team (a team is an Organisational Unit), squad, shift group

**Working-time Arrangement** (pt: regime de jornada):
The dated facts of how one Employment Relationship works: its Work Schedule, its Crew, its Control Mode with the basis for it, and its Hour Bank Plan.
_Avoid_: schedule assignment, Assignment (that is unit and job)

**Control Mode** (pt: modalidade de controle de ponto):
How a person's time is controlled: every entry and exit is punched, only deviations are recorded, or the person is exempt from working-time control. Exception and exempt need a recorded basis.
_Avoid_: recording mode, tracking type

**Expected Day** (pt: dia previsto):
What a person was expected to work on a date and why: the planned or patterned shift, the holiday, the approved absence, and what remains. It may be unknown.
_Avoid_: planned hours, scheduled day

**Operational Day** (pt: dia operacional):
The day a stretch of work belongs to, which for a night shift is the day it started.
_Avoid_: business date, work date

**Roster** (pt: escala):
The plan of who works which shift on which date for one or more Crews. A published **Roster Version** never changes; a change is a new version.
_Avoid_: schedule, rota (alone), timetable

**Planned Shift** (pt: turno escalado):
One person's shift on one date in a published Roster.
_Avoid_: shift assignment (Assignment is taken), allocation

**Overtime Authorisation** (pt: autorização de hora extra):
A manager's agreement, before the fact, that a person may work beyond the expected time. It is information: time worked counts whether authorised or not.
_Avoid_: overtime approval, permission to punch

#### Treatment and results

**Treatment Request** (pt: solicitação de ajuste):
A request to complete or interpret one day's record without touching the original: include a mark that was not recorded, disregard one that should not count, or say how marks pair.
_Avoid_: punch edit, adjustment (alone), correction (a Correction is a Timeline term)

**Justification** (pt: justificativa):
The explanation of a deviation from the Expected Day (late, left early, hours missing), with its reason, evidence and consequence.
_Avoid_: excuse, abono (as the term; it is one possible consequence)

**Declared Time** (pt: tempo declarado):
An approved stretch of work that had no punches, such as a business trip or off-site training.
_Avoid_: manual punch, timesheet entry

**Contest** (pt: contestação):
A worker's recorded objection to a treatment, a day or a Time Statement, which someone other than the author of what is contested must answer.
_Avoid_: complaint, dispute (a dispute is outside the product)

**Day Result** (pt: apuração do dia):
What the calculation concluded about one person's Operational Day: the stretches of time with their nature, the quantities, the Findings and everything it used. The same over a week or a period is a **Period Result**.
_Avoid_: attendance, timesheet line

**Finding** (pt: inconsistência):
Something in a Day Result or Period Result that needs attention: a missing mark, a short break, a rest that was too short. It disappears when its cause does.
_Avoid_: error, violation, alert, exception (alone)

**Finding Acknowledgement** (pt: ciência da inconsistência):
A person's record that they saw a Finding and why it stands. It never removes anything that is owed.
_Avoid_: approval, dismissal

#### Hour bank

**Hour Bank Plan** (pt: plano de banco de horas):
The rules under which overtime becomes time off instead of pay: the kind of agreement, the window, what feeds it and its limits. The **hour bank** (pt: banco de horas) itself is a person's ledger and balance under a plan.
_Avoid_: comp time policy, overtime account

**Hour Bank Lot** (pt: lote de banco de horas):
Hours credited on one date, with their own expiry.
_Avoid_: credit (alone), balance

**Bank Reservation** (pt: reserva de banco de horas):
Hours held for approved time off in lieu that has not been taken yet.
_Avoid_: pending debit, hold

#### Closing

**Time Period** (pt: período de apuração):
The interval over which time is closed and handed to payroll, which need not be a calendar month.
_Avoid_: pay period (that is payroll's), month, cycle

**Time Sheet** (pt: apuração do período):
One Employment Relationship's time in one Time Period, the unit that is reviewed, closed and reopened. Reopening makes a new version.
_Avoid_: timesheet (as a list of hours someone typed), folha de ponto, time card

**Time Statement** (pt: espelho de ponto):
The readable record of a Time Sheet that the worker receives: every mark and its source, every treatment and its author, the quantities and the hour bank. Its acknowledgement means "I have seen it", never "it is correct".
_Avoid_: timesheet, report, signed sheet

**Carried Difference** (pt: diferença transportada):
A change in quantities of an already closed Time Sheet that is settled in the next open one instead of reopening the first.
_Avoid_: retroactive adjustment, back pay

**Time Quantity** (pt: quantidade apurada):
An amount of time of one kind (regular, overtime of a band, night, missing) for one person and period, as handed to payroll with where it came from. It is not a value type of the `quantities` kernel.
_Avoid_: hours (alone), pay item, rubric

**Time Hand-off** (pt: remessa de apuração):
The immutable set of Time Quantities of closed Time Sheets that payroll takes for a Time Period. A change is a new revision.
_Avoid_: export (the file is only one form of it), payroll file, integration

### Domain: recruiting

Terms of the recruiting area. Recruiting has no term for the human: a candidate is a Person, and "candidate" is only the people area's derived role and UI copy (pt: candidato), never the Candidate of a Rule Parameter.

#### Requisition and opening

**Hiring Requisition** (pt: requisição de pessoal):
The authorisation to hire for one Job in one unit, Establishment and Legal Entity, with a budget range and a number of Requisition Slots. It is approved, or authorised directly by a permitted person, and every Opening has exactly one.
_Avoid_: job request, vacancy request, headcount request

**Requisition Slot** (pt: vaga autorizada):
One authorised hire of a Hiring Requisition. Sending an offer reserves it, acceptance consumes it, and a hire that falls through releases it. It may name a Position.
_Avoid_: seat (a Seat is an approver rule), vacancy, headcount (the count of Slots)

**Standing Requisition** (pt: requisição permanente):
A Hiring Requisition for continuous hiring, valid until a date with a cap of Slots, renewed by amendment.
_Avoid_: evergreen job, open-ended requisition

**Opening** (pt: vaga):
One selection process for a Hiring Requisition: its hiring team, stages, Postings and Candidacies. In recruiting copy "vaga" always means the Opening; an unfilled Position is a "posição aberta".
_Avoid_: job (a Job is the kind of work), vacancy, position, requisition

**Posting** (pt: anúncio da vaga):
The content of an Opening for one audience (internal or public), published as versions that never change.
_Avoid_: job ad (as an entity name), publication, job post

**Confidential Opening** (pt: vaga confidencial):
An Opening that only its hiring team, and a Grant naming a dedicated capability, can see or count.
_Avoid_: hidden job, private opening

**Affirmative Opening** (pt: vaga afirmativa):
An Opening that prefers or is reserved for people of target groups named from a Country Pack's catalogue.
_Avoid_: diversity job, quota job (a quota is one possible reason)

**Pipeline Template** (pt: modelo de etapas):
An Organization's reusable list of stages, copied onto an Opening when it is created. Later edits to the template do not change running Openings.
_Avoid_: workflow, process template

**Stage Kind** (pt: tipo de etapa):
What a stage of an Opening is for, from a closed list (sourcing, application, screening, assessment, interview, decision, offer). The stage's name is free; metrics and rules read the kind.
_Avoid_: status, phase, step (a step is one person's part in an approval Stage)

**Hiring Team** (pt: equipe da vaga):
The people assigned to an Opening as recruiter (one of them the lead), hiring manager or interviewer. An approver is not a member.
_Avoid_: evaluation team, panel, My team (a manager's reports)

**Selection Criterion** (pt: critério de seleção):
Something an Opening assesses or requires of a candidate: a requirement that an answer can show is not met, or a quality that evaluators rate.
_Avoid_: competency (a criterion may refer to one), skill, score

#### Candidates

**Candidacy** (pt: candidatura):
One Person considered for one Opening, from the first submission or sourcing to its closing. At most one per Person and Opening, ever; a new application adds a submission to it.
_Avoid_: application (an application is one submission), candidate (as a record), applicant

**Recruiting Service Clock** (pt: prazo de recrutamento):
A business-day measure against the expected wait for a recruiting step, read using the Opening's Establishment calendar. The stage clock counts time in the current stage; a hold or waiting for the candidate pauses that clock only.

**Candidacy Bulk Operation** (pt: ação em lote de candidaturas):
One recruiter's action over several Candidacies, with the ordinary guards and an outcome for each. A refusal does not roll back the other Candidacies. The preflight previews the outcomes without saving the operation.

**Talent Profile** (pt: perfil profissional):
The recruiting data about a Person that is reused across Openings: summary, experience, education, languages, tags, preferences and the current CV.
_Avoid_: candidate profile, profile (alone: collides with Access Profile), résumé (the CV is a Document)

**Intake** (pt: inscrição recebida):
A submission from a source Huvela does not yet trust (the public form, an employee's referral), kept apart until it is accepted and becomes a Person and a Candidacy, or lapses.
_Avoid_: lead, application (it is not one yet), staging row (that is an Import Run's)

**Prospect** (pt: prospecto):
A Person a recruiter sourced, or someone referred, who has not applied. Held on legitimate interest until told and answered, or disposed of.
_Avoid_: lead, passive candidate

**Pool Membership** (pt: participação no banco de talentos):
A Person's presence in the talent pool of one Legal Entity, resting on their consent, until it expires or is withdrawn.
_Avoid_: talent pool entry, saved candidate, hot list

**Contact Suppression** (pt: bloqueio de contato):
The record that a person objected to being contacted or asked for erasure, kept as a digest of their contacts so that sourcing, imports, pool invitations and referrals do not bring them back. It never blocks their own later application.
_Avoid_: blacklist, do-not-hire, opt-out flag

**Close Reason** (pt: motivo de encerramento):
Why a Candidacy was closed as rejected or withdrawn, a coded item with a class: about the person and the requirements, about the process, or given by the candidate.
_Avoid_: disqualification reason, rejection note (the note is separate)

**Requirement Flag** (pt: requisito não atendido):
The mark that an application answer does not meet a published requirement. It lists the Candidacy for a recruiter's decision and never rejects by itself.
_Avoid_: knockout, auto-reject, disqualification

**Eligibility Declaration** (pt: declaração de elegibilidade):
A candidate's yes or no to belonging to a target group of an Affirmative Opening, without the underlying detail. Not a Quota Eligibility, which is a determination made after the offer.
_Avoid_: diversity data, PCD flag, self-identification (the Voluntary Self-identification is the person's own record)

**Message** (pt: mensagem ao candidato):
A text for a candidate rendered from a template and recorded with how and when it was sent. Until Huvela can send e-mail, a recruiter sends it from their own channel and the record is their statement.
_Avoid_: notification (that is in-app, to a user), e-mail (one channel)

**Not informed** (pt: sem retorno):
The state of a rejected Candidacy for which no rejection Message was recorded.
_Avoid_: pending feedback, ghosted

#### Evaluation and offer

**Interview** (pt: entrevista):
A scheduled conversation with a candidate at a stage, with its interviewers, time, place or link and outcome. A panel is one Interview.
_Avoid_: meeting, calendar event

**Interview Kit** (pt: roteiro de entrevista):
A Questionnaire for interviewers: guidance on what to ask and the items to rate, each tied to a Selection Criterion of the Opening.
_Avoid_: script, form, scorecard (that is one evaluator's filled result)

**Scorecard** (pt: avaliação da entrevista):
One evaluator's rating of one candidate against an Interview Kit, with a required overall recommendation. Unchangeable once submitted.
_Avoid_: feedback, review (a performance term), score

**Evaluation Round** (pt: rodada de avaliação):
The Scorecards requested for one Candidacy at one stage. An evaluator sees the others' only after submitting their own, and the deciders see them together when the round is released.
_Avoid_: panel, calibration

**Assessment Result** (pt: resultado de avaliação externa):
The outcome of a test or assessment taken by a candidate, as a band or score with who interpreted it. It never changes a Candidacy by itself.
_Avoid_: test score (alone), profile, fit

**Decision** (pt: decisão de seleção):
The recorded choice about a Candidacy at the decision stage (advance to an offer, reject or hold), with who decided, why, and which Scorecards existed.
_Avoid_: approval (an approval is a decision on a request), verdict

**Offer** (pt: proposta):
The terms proposed to a candidate for one Requisition Slot, in revisions that never change, from draft through approval and sending to the candidate's answer.
_Avoid_: job offer letter (the letter is a Document), contract, proposal (alone)

**Hand-over** (pt: transição para admissão):
What happens when an Offer is accepted: in the same act, a draft Employment Relationship (or, for an internal candidate, a Movement) is created through pre-admission or the people area, carrying the placement, terms, pay and Documents and nothing of the evaluations.
_Avoid_: conversion, hire (the hire is the relationship's), onboarding

**Reconsideration** (pt: reconsideração):
A recorded second look at a closed Candidacy at the person's request, by someone other than whoever decided, ending upheld or reopened.
_Avoid_: appeal, review of automated decision (nothing here is decided automatically)

#### Access

**Involvement Rule** (pt: regra de envolvimento):
A person reads the records of work they are assigned to (a Hiring Team, a review they take part in, a goal they contribute to, a class they teach), with Data Classes fixed per role in code. The one derived rule beside the Self Rule and the Reporting-line Rule, registered by each area; never added to a Grant.
_Avoid_: team scope, assignment rule (an Assignment is a placement), participant access

### Domain: journeys, hiring, offboarding and assets

Terms of the `journeys` and `assets` areas.

#### Journeys

**Journey** (pt: plano; "plano de integração", "plano de desligamento", "plano de movimentação"):
One run of work around an event in an Employment Relationship (an onboarding, an offboarding, an internal move, a return): its Tasks, the people who play a part in it and its dates. Finishing a Journey changes no fact about the relationship.
_Avoid_: jornada (that is working time), process, workflow, checklist (that is the kernel's list of Tasks)

**Journey Template** (pt: modelo de plano):
The Organization's description of a Journey of one kind: its Phases and Journey Items, and the rules that say which relationships it serves. A published version never changes.
_Avoid_: Task Template (the kernel's flat list), workflow

**Pack Block** (pt: itens legais do país):
The Journey Items a Country Pack adds to every Journey of a kind, whatever the Organization's template says. The Organization cannot remove them.
_Avoid_: legal template, mandatory checklist

**Phase** (pt: fase):
A named group of Journey Items shown together (before the first day, first week, last day). It orders the screen and holds nothing back.
_Avoid_: Stage, etapa (those belong to an Approval Route), step

**Journey Item** (pt: item do plano):
One piece of work of a Journey as the template describes it; in a running Journey it is one Task.
_Avoid_: step, activity

**Statutory Item** (pt: item legal) and **Operational Item** (pt: item operacional):
A Journey Item the law requires, with the deadline the Country Pack gives it, as against one the Organization chose. An Operational Item never holds back a Statutory Item, a payment, a document or a Movement.
_Avoid_: mandatory task, optional task (those say whether the Journey needs it, not where it comes from)

**Journey Role** (pt: papel no plano):
A part someone plays in one Journey (newcomer, leaver, HR contact, manager, buddy, IT contact, facilities contact, employer signatory), bound to a Person for that Journey only.
_Avoid_: participant (see Guest), Role (that is the Host's), owner

**Journey Action** (pt: ação vinculada):
Work a Journey Item hands to the module that owns it (deliver equipment, revoke work access, collect a signed contract, file an admission), which reports when it is done and knows how to undo it.
_Avoid_: step type, automation, integration

**Reference Date** (pt: data de referência):
A named date of a Journey that deadlines count from: the start date, the communication, the last day worked, the termination date, the effective date of a move.
_Avoid_: anchor date (that is the demo story's), base date (data-base is the bargaining date)

**Waiver** (pt: dispensa do item):
The recorded decision that a Journey Item will not be done in this Journey, with who decided and why. A waived item is not a done item.
_Avoid_: skip, exemption, override

#### Hiring and onboarding

**Hiring Case** (pt: admissão):
The path of one draft Employment Relationship from the decision to hire to its confirmation: collecting data and documents, reviewing them, signing, and the checks before the first day.
_Avoid_: Admission (that is a Respondent's invitation to answer a Questionnaire), onboarding (that is the Journey after it), pre-admission as a separate record

**Collection Section** (pt: seção da admissão):
One part of what a newcomer must supply (personal data, dependants, documents, a payment account), owned and judged by the area that owns the data.
_Avoid_: form step, tab

**Hiring Document Kit** (pt: documentos da admissão):
The contract and terms a Hiring Case generates for signature, contributed by the Country Pack and by areas.
_Avoid_: Kit alone (that is equipment), contract pack

**Cleared to Start** (pt: liberado para iniciar):
The answer to whether everything the law requires before the first working day is in place for a confirmed relationship. It stops no date; it warns, and it holds back the activation of Work Access.
_Avoid_: ready (that is a Hiring Case state), approved to start

**Actor Stage** (pt: estágio do usuário):
What a signed-in person may do in Huvela given the relationships of their Person: a pre-hire only takes part in their own hiring, a former worker only reaches their own records.
_Avoid_: Guest (who has no login), restricted role

**First-day Brief** (pt: orientações do primeiro dia):
What a newcomer needs to know to arrive: time, place, whom to ask for, what to bring, the day's agenda and where to get help.
_Avoid_: welcome page, agenda (see Agenda)

**Buddy** (pt: padrinho, madrinha):
A colleague who accompanies a newcomer through an onboarding Journey, as a Journey Role.
_Avoid_: mentor (learning's term), sponsor

**Check-in** (pt: acompanhamento; "acompanhamento de 30 dias"):
A conversation between a newcomer and their manager at a milestone of the onboarding, with notes from both and points to follow up. It carries no score.
_Avoid_: review, evaluation, 1:1 (performance's), survey

**Onboarding Survey** (pt: pesquisa de integração):
A journey Series of climate that newcomers answer at a milestone, released per window and read only as aggregates over many hires. Not a record of the journeys area.
_Avoid_: Check-in, exit survey

**Trial Review** (pt: avaliação do período de experiência):
The decision taken before a trial term ends: extend it, keep the person, or end the relationship at term. Without a decision nothing ends and nothing is extended.
_Avoid_: probation evaluation as a performance rating, automatic conversion

#### Offboarding

**Offboarding Case** (pt: desligamento):
The path of one ending of an Employment Relationship: the request, the plan, the decision, telling the person, and the work up to and after the last day. The dated fact itself is the `termination` Movement.
_Avoid_: termination (the Movement), separation, dismissal for every case

**Modality** (pt: modalidade do desligamento):
How a relationship ends, from a closed list: resignation, dismissal, dismissal for cause, mutual agreement, end of term, early break of a term, death, end of an engagement. The Country Pack maps it, with the reason, to the official motive.
_Avoid_: reason (that is the Catalog item on the Movement), type

**Notice Record** (pt: aviso prévio):
Who gave notice to whom, when and in what form, whether it is worked or paid in lieu, its days and where they come from, and the dates that follow: last day worked, termination date and projected end.
_Avoid_: notice period as a number only

**Communication** (pt: comunicação do desligamento):
The recorded fact that the person was told their relationship is ending: when, by whom, how, and their acknowledgement or a witnessed refusal to sign.
_Avoid_: announcement (that is telling the team), notification

**Need-to-know List** (pt: lista de cientes):
The named people who may see an Offboarding Case before the person has been told.
_Avoid_: insiders, watchers

**Dismissal Assessment** (pt: avaliação de estabilidades):
What is known, before a dismissal is decided, about situations that protect the person from it, gathered from the areas that hold the facts and classified by the Country Pack.
_Avoid_: stability check as a yes or no, legal clearance

**Protection Finding** (pt: indício de estabilidade):
One protected situation, or the lack of information about one, with its period and whether it calls for a legal review or only a warning. It never carries health details.
_Avoid_: block, flag

**Holdings** (pt: o que a pessoa detém):
Everything one Employment Relationship holds in Huvela and at work on a date: reports and headships, pending approvals, Tasks, Journey Roles, equipment, Work Access, Grants, signing authority, each with the action proposed for it.
_Avoid_: assets (those are things), clearance list

**Work Hand-over** (pt: passagem de atividades):
What a leaver passes on: the topics, who takes each over, and where the material is.
_Avoid_: Hand-over alone (that is recruiting's transition to hiring), Delivery (that is equipment), knowledge base

**Exit Conversation** (pt: entrevista de desligamento):
A voluntary conversation between a leaver and HR about the reasons for leaving. It conditions nothing.
_Avoid_: exit survey (the questionnaire that may go with it), mandatory interview

**Departure Factor** (pt: fator de saída):
A reason for leaving as the leaver gave it, from a Catalog, kept apart from the reason recorded on the Movement.
_Avoid_: termination reason, official motive

**Rehire Note** (pt: nota para recontratação):
A dated, factual note that a review is advised before this Person is hired again. There is no "not eligible" value, and no note means nothing stands in the way.
_Avoid_: blacklist, rehire eligibility flag

**Alumni Membership** (pt: participação em alumni):
A former worker's own choice to stay in touch, with the contact and the interests they gave, valid until they withdraw.
_Avoid_: former-worker status, talent pool (recruiting's)

#### Assets and work access

**Asset Type** (pt: tipo de item):
A kind of thing the employer hands to people (a notebook, a badge, a uniform), with its rules: tracked one by one or by quantity, whether it comes back, whether it needs a term and an inspection.
_Avoid_: category, product

**Asset** (pt: item; in inventories "patrimônio"):
One identifiable thing of an Asset Type tracked one by one, with its tag and serial number. Personal protective equipment is not an Asset.
_Avoid_: resource, equipment for every case, EPI

**Custody** (pt: guarda):
The fact that an Employment Relationship, or a Work Location for shared things, holds an Asset or a quantity of an Asset Type from a Delivery until its Return.
_Avoid_: Assignment (that is the unit and Job of a relationship), loan, allocation

**Delivery** (pt: entrega) and **Return** (pt: devolução):
The acts that begin and end Custody: what was handed over or received, when, by whom, in what condition, with what evidence.
_Avoid_: Hand-over (that is recruiting's) and Work Hand-over (that is knowledge), check-out, check-in

**Term of Responsibility** (pt: termo de responsabilidade):
The Document a holder accepts for the items of one Delivery.
_Avoid_: contract, liability waiver

**Kit** (pt: kit):
What people of a function and a place receive: Asset Types with quantities and Work Resources with a level, chosen by rules over the relationship. Every Kit that matches applies.
_Avoid_: Hiring Document Kit, bundle

**Provision** (pt: provisão do kit):
One line of a Kit being fulfilled for one relationship: planned, reserved, delivered or activated, or waived.
_Avoid_: order, ticket

**Asset Request** (pt: solicitação de item):
A person's or a manager's request for an item or a replacement.
_Avoid_: ticket, purchase request

**Asset Occurrence** (pt: ocorrência):
Something that happened to an item in someone's Custody: loss, theft, damage, malfunction, or not returned when due.
_Avoid_: incident (see Incident record), claim

**Charge Referral** (pt: encaminhamento de cobrança):
A person's reasoned proposal that payroll consider charging for an Asset Occurrence. Huvela deducts nothing by itself.
_Avoid_: deduction, fine

**Work Resource** (pt: recurso de trabalho):
A system or place people are given access to for work: e-mail, an application, a VPN, a door group, a corporate card.
_Avoid_: system, application for every case

**Work Access** (pt: acesso de trabalho):
The record that one Employment Relationship was given a level of access to a Work Resource, and of when its removal was asked for and confirmed. It stores no credential.
_Avoid_: Grant, Access Profile, Permission (those govern Huvela itself), account

**Access Review** (pt: revisão de acessos):
The periodic confirmation that a Work Access is still needed. Silence makes it overdue and never removes access.
_Avoid_: recertification, audit

**Custodian** (pt: responsável pelo item ou pelo acesso):
Whoever hands over and takes back the items of an Asset Type, or grants and removes access to a Work Resource.
_Avoid_: owner, IT, administrator

### Domain: compensation

Terms of the compensation area and of its additions to the organisation area.

#### Job architecture and ranges

**Job Family** (pt: família de cargos):
A group of Jobs that do the same kind of work. A family may sit under one parent, a family group.
_Avoid_: function (a Function is a second Job on an Assignment), department, career

**Job Level** (pt: nível):
A rung of seniority a Job sits on, with a rank inside its Career Track. The level belongs to the Job, never to the person.
_Avoid_: grade (that is the Pay Grade), seniority field, band

**Career Track** (pt: trilha de carreira):
One of three ladders a Job Level belongs to: individual contributor, management or executive.
_Avoid_: career path (the routes between Jobs of the career area), ladder

**Comparable Rank** (pt: posição comparável):
An optional number on a Job Level that puts levels of different Career Tracks side by side on a screen. It is display only: it never means equal work or equal pay, and nothing is computed from it.
_Avoid_: grade, equivalence

**Job Matrix** (pt: matriz de cargos):
The Job Families page's picture of job architecture: Job Families as rows, Job Levels as columns in Career Track bands, and each Job in the cell of its family and level. It only shows what the Jobs say; a position in it implies nothing.
_Avoid_: Talent Matrix (performance's 9-box), Guideline Matrix (merit), job ladder (a family's Jobs on one track)

**Occupation Group** (pt: grupo ocupacional):
The group a Country Pack puts a Job in for comparisons of like work: in Brazil the CBO family, the first four digits of the Job's CBO occupation. Where the pack keeps none, or the Job has no CBO, the Job is its own group.
_Avoid_: Job Family (the Organization's own grouping), CBO major group

**Pay Grade** (pt: grade salarial; in the UI "grade"):
A slot that groups Jobs paid alike. Pay Ranges attach to grades.
_Avoid_: level, band, class

**Job Grade Mapping** (pt: enquadramento do cargo na grade):
The dated statement of which Pay Grade a Job is in, with the job-evaluation evidence behind it.
_Avoid_: job evaluation (the mapping is its result), grading

**Pay Plan** (pt: plano de cargos e salários):
The record that the employer adopted a job-and-salary plan: what it covers, by which instrument, since when and with which promotion criteria. Evidence, never a guarantee.
_Avoid_: salary table (that is a Pay Structure), career plan

**Pay Structure** (pt: tabela salarial; estrutura salarial):
A set of Pay Ranges in one currency and pay basis for the Legal Entities, Establishments and Relationship Kinds in its scope. Each published version is immutable.
_Avoid_: salary structure (in other products that is the list of pay elements), pay scale

**Pay Range** (pt: faixa salarial):
The minimum, midpoint and maximum a Pay Structure version gives a Pay Grade, optionally divided into Steps.
_Avoid_: band, bracket

**Step** (pt: step; nível da faixa):
One fixed value inside a Pay Range that a person may be placed on.
_Avoid_: level (the Job Level), increment

**Pay Placement** (pt: enquadramento salarial):
Where a person stands inside their grade on a date: their Step and, exceptionally, a grade other than their Job's.
_Avoid_: grade assignment, level

**Reference Pay** (pt: remuneração de referência):
The amount compared with a Pay Range: base pay alone, or base pay plus fixed recurring elements, at full-time equivalent.
_Avoid_: salary (when the measure matters), total pay

**Compa-ratio** (pt: compa-ratio; posição frente ao ponto médio):
Reference Pay divided by the midpoint of the person's Pay Range.
_Avoid_: range position (the other measure), market ratio

**Range Position** (pt: posição na faixa):
How far Reference Pay lies between the minimum and the maximum of the range.
_Avoid_: range penetration, compa-ratio

**Range Audience** (pt: público da faixa):
Who may see the ranges of a Pay Structure beyond specialists: managers for their reports, each person for their own range, candidates, or everyone.
_Avoid_: visibility flag, transparency level

#### Reviews

**Compensation Review** (pt: ciclo de revisão salarial; ciclo de mérito):
A dated process in which planners propose, and the employer approves, pay changes and promotions for a population under a budget.
_Avoid_: appraisal (that is performance), compensation cycle, salary review

**Review Participant** (pt: participante do ciclo):
One Employment Relationship inside a Compensation Review, with its planner and its baseline frozen at launch.
_Avoid_: employee row, eligible

**Planner** (pt: planejador):
The person who proposes for a set of Review Participants. Usually their manager, never necessarily.
_Avoid_: approver (an approver decides an Approval Case), recommender

**Planner Sheet** (pt: planilha do planejador):
A Planner's proposals for their Review Participants, submitted as a whole to the Planner above.
_Avoid_: worksheet (the screen), form

**Pay Proposal** (pt: proposta de remuneração):
What a review proposes for one Review Participant: its components, resolved to one new pay and, for a promotion, a new Job. Each change of it is a revision that is never edited.
_Avoid_: offer (that is recruiting's), recommendation, request

**Budget Pool** (pt: verba):
The amount a budget unit may commit in a Compensation Review, in one currency, for a set of components.
_Avoid_: budget (the People Budget is the yearly plan), allocation

**Guideline Matrix** (pt: matriz de mérito):
The table that suggests an increase from a performance band and a Range Position. Guidance; it never blocks.
_Avoid_: merit rule, formula

**Planning Band** (pt: faixa de desempenho para planejamento):
A performance band entered for one Compensation Review when no performance result exists. It never becomes a performance record.
_Avoid_: rating, score

**Decision Package** (pt: pacote de decisão):
The unchangeable list of Pay Proposals of one Legal Entity put to one Approval Case.
_Avoid_: batch (a Movement Batch is applied all or none), approval list

**Outcome Release** (pt: liberação):
The moment an approved Pay Proposal is applied and shown to the person: when its communicator marks the conversation done, or on the review's release date.
_Avoid_: publish, apply (alone)

**Compensation Letter** (pt: carta de remuneração):
The Document that tells a person the outcome of a Compensation Review, which they acknowledge.
_Avoid_: contract amendment (that is the Movement's own document), statement

**Pay-review Request** (pt: pedido de revisão salarial):
A manager's request that compensation look at a person's pay, with a reason and no amount.
_Avoid_: pay change (the Movement), raise request

**Off-cycle Pay Change** (pt: alteração salarial fora de ciclo):
A pay change a compensation holder proposes outside a Compensation Review, reviewed against the range and decided on its own approval route; once approved it is applied as a `pay_change` Movement.
_Avoid_: off-cycle payment (that is payroll), ad-hoc raise

#### Variable pay

**Variable Pay Plan** (pt: programa de remuneração variável):
A programme that pays for results or recognition: a bonus, profit sharing, commission, spot awards, a lump sum or a retention payment.
_Avoid_: bonus (one kind), incentive scheme

**Plan Version** (pt: versão do programa):
The unchangeable rules of a Variable Pay Plan for one plan period: who is eligible, the target, the Measures, the payout tables and the instalments.
_Avoid_: plan year, edition

**Measure** (pt: indicador):
One result a Plan Version pays for, at company, unit or individual scope, with a weight.
_Avoid_: goal (a goal belongs to the goals area and may feed a Measure), KPI, target

**Measure Result** (pt: resultado do indicador):
The value a Measure reached in a period, as entered, imported or read from goals.
_Avoid_: achievement, score

**Award Run** (pt: apuração):
One calculation of a Plan Version's Awards for an instalment, reviewed and approved as a whole.
_Avoid_: payroll run, payout batch

**Award** (pt: premiação; valor apurado):
One person's amount from an Award Run, a spot nomination or a review's lump sum, on its way to payroll.
_Avoid_: bonus, payment (payroll pays), prêmio (in Brazil that is one legal Nature)

**Spot Award** (pt: premiação pontual):
An Award a manager nominates a person for, outside any Award Run, against a unit budget.
_Avoid_: recognition (the recognition area's, which pays nothing), gift

**Nature** (pt: natureza da verba):
How the law treats a variable payment: salary, a non-salary award, profit sharing, or not yet classified. The Country Pack names the natures.
_Avoid_: plan kind, pay element, tax type

**Nature Classification** (pt: classificação da natureza):
The recorded decision, with its evidence, that a Plan Version's payments have a Nature other than salary.
_Avoid_: label, tax setting

**Plan Instrument** (pt: instrumento do programa; in Brazil the acordo de PLR):
The agreement a Variable Pay Plan rests on, with its parties, its signature date and its Documents. In Brazil a profit-sharing plan cannot be published without one.
_Avoid_: contract, policy

**Recovery** (pt: devolução):
An amount of a paid Award the person owes back, tracked until returned.
_Avoid_: clawback (as a deduction that just happens), reversal (that undoes an unpaid Award)

#### Benefit choice and total reward

**Flexible Benefit Program** (pt: programa de benefícios flexíveis):
A budget a person may spread over a menu of benefits, under rules about what each part of the budget may buy.
_Avoid_: benefit plan (a benefit and its options belong to the benefits area), cafeteria plan

**Wallet** (pt: carteira):
A part of a Flexible Benefit Program's budget that may only fund certain benefit categories, such as food.
_Avoid_: balance (what the provider holds), account

**Choice Window** (pt: janela de escolha):
The dated period in which a person may make or change a Benefit Election: yearly, after being hired, or after a Life Event.
_Avoid_: enrolment period (enrolment belongs to the benefits area), open season

**Life Event** (pt: evento de vida):
A change in a person's life or work that opens a Choice Window, such as a birth or a change of grade.
_Avoid_: qualifying event, status change

**Benefit Election** (pt: escolha de benefícios):
What a person chose in a Choice Window, handed over for enrolment. It is not the enrolment.
_Avoid_: enrolment, adhesion, order

**Total Reward Statement** (pt: demonstrativo de remuneração total):
What a person receives in one Employment Relationship: the current package and, apart from it, what was actually earned in a period. It never includes the employer's social charges.
_Avoid_: payslip, cost statement, income statement

#### Equity and cost

**Equity Analysis** (pt: análise de equidade salarial):
A saved definition of a pay comparison between groups of people: the population, the pay measure, the attribute compared and the Cohorts.
_Avoid_: pay-gap report (the statutory one is the official report), audit

**Equity Run** (pt: execução da análise):
One unchangeable result of an Equity Analysis on a date, holding only figures that passed the minimum group size.
_Avoid_: report, snapshot

**Cohort** (pt: grupo comparável):
The people an Equity Analysis treats as doing comparable work: the same grade, the same family and level, the same Job, or the same occupation group.
_Avoid_: group (when the compared attribute is meant), segment

**Cohort Assessment** (pt: avaliação do grupo):
What a reviewer recorded about the gap of one Cohort: its context, the evidence and whether action is needed. It never changes the measured gap.
_Avoid_: explanation (as if it cleared the gap), justification

**Outlier** (pt: caso fora da curva):
A person paid far from the median of their Cohort, listed without any protected attribute.
_Avoid_: underpaid employee, flagged person

**Equity Report Cycle** (pt: ciclo do relatório de transparência):
One period of a statutory pay-transparency duty for one reporting unit: the questionnaire, the official report received, the proof of publication and any action plan. In Brazil, the semiannual transparency report.
_Avoid_: equity analysis (internal), filing

**Equity Action Plan** (pt: plano de ação de equidade):
An Action Plan whose origin is an equity finding or a notification: the measures, owners and deadlines an employer commits to. Its cohort and finding are compensation's fields.
_Avoid_: task list, project

**Pay Information Request** (pt: pedido de informação salarial):
A person's request to know their pay level and the average pay, by sex, of their Cohort.
_Avoid_: data-subject request (that is privacy's), complaint

**People Cost** (pt: custo de pessoas):
What people cost the employer in a period: pay, employer charges, provisions and benefits, as a contractual estimate or as payroll actuals, never mixed.
_Avoid_: payroll (the process), total reward (what the person receives)

**Loading Assumption** (pt: premissa de encargos):
The percentage and fixed amount an Organization states for employer cost where no Country Pack computes it.
_Avoid_: tax rate, multiplier (as if legal)

**Cost Snapshot** (pt: fotografia de custo):
The People Cost of a month, kept as it was computed so later edits cannot move it.
_Avoid_: report, close

**People Budget** (pt: orçamento de pessoas):
The approved plan of people cost, and optionally headcount, per unit or Cost Centre and month of a fiscal year.
_Avoid_: Budget Pool (a review's), workforce plan, headcount plan

### Domain: payroll and obligations

Terms of the `pay`, `benefits`, `payroll` and `obligations` areas.

#### Pay facts

**Base Pay** (pt: salário-base):
The contractual pay of an Employment Relationship on a date: an amount in the Legal Entity's currency and its Pay Unit. A Fact Group written by Movements.
_Avoid_: salary (alone, in code), wage, remuneration (that is everything paid)

**Pay Unit** (pt: unidade salarial):
What the Base Pay amount is paid per: hour, day, week, fortnight, month, year, unit of work, or nothing fixed when pay is only variable.
_Avoid_: pay basis (a base is what a calculation applies to), salary type

**Salary Floor** (pt: piso salarial):
The lowest Base Pay allowed for an Employment Relationship on a date, per month of full-time work: the Rule Parameter `pay.salary_floor`, resolved from the law (the national minimum wage), a Collective Agreement or a Company Policy, by Job, function and weekly-hours band. Base Pay is compared with it across Pay Units and contracted hours; an amount below it is refused unless a Floor Exception lets it through.
_Avoid_: minimum salary (that is one source of it), wage floor

**Floor Exception** (pt: exceção ao piso):
A recorded decision, with its reason and evidence, by someone other than the Movement's author, that lets a Base Pay below the Salary Floor be recorded. The pack may refuse it for a statutory minimum.
_Avoid_: override, waiver

**Pay Element** (pt: rubrica):
A named line of pay the Organization uses (an earning, a deduction, an informative line or an employer charge), with the unit its input is given in.
_Avoid_: salary component, pay item, event (in the accounting sense), code (alone)

**Pay Element Classification** (pt: classificação da rubrica):
What a Pay Element is for one Legal Entity from a Pay Period on, in the terms its Country Pack requires (in Brazil the official nature and incidences), proposed and then approved by a person. Not a Classification Review.
_Avoid_: incidence setup, tax flags

**Recurring Pay Element** (pt: rubrica recorrente):
A Pay Element attached to one Employment Relationship for a dated interval, with how its value is obtained. A contractual one changes by Movement; an operational one by a decision of its own.
_Avoid_: pay assignment (an Assignment is the unit and Job), fixed entry, salary structure

**Calculation Kind** (pt: forma de cálculo):
One of the four closed ways Huvela may value a line: a fixed amount, a rate of Base Pay or of a named statutory amount, a quantity times a unit value, or a value looked up in a table. There are no formulas.
_Avoid_: formula, expression, rule

**Deduction Authorisation** (pt: base do desconto):
The recorded legal basis that lets an amount be deducted from someone's pay: the law, a court order, the person's authorisation, adhesion to a plan, a collective clause, a proven advance or a government instruction, with its evidence and limits. It is not a privacy consent.
_Avoid_: consent, permission, deduction rule

**Payee** (pt: favorecido):
The third party a deduction is paid to, such as the beneficiary of a court-ordered alimony.
_Avoid_: beneficiary (that is a benefit or an insurance term), dependant

**Opposition Record** (pt: oposição):
The dated, evidenced statement that a worker opposes a contribution a collective clause would deduct from them. It takes effect when recorded and nobody approves it.
_Avoid_: opt-out request, union status

**Payment Account** (pt: conta de pagamento):
A bank account or payment key of a Person, held by that Person, to which pay may be sent.
_Avoid_: bank data, salary account (one kind of it)

**Payment Destination** (pt: destino do pagamento):
The Payment Account an Employment Relationship is paid into from a date, changed only by a request that someone other than the requester decides.
_Avoid_: payment designation (Designation is a dependant term), default account

**Tax Profile** (pt: dados fiscais e previdenciários):
The standing facts about a worker that tax and social-security treatment of their pay depends on, in the shape the Country Pack defines. Not a Statutory Declaration.
_Avoid_: statutory profile, tax data (alone)

**Pay Declaration** (pt: declaração para a folha):
What a worker declares for one Pay Period because the payroll of that period needs it, such as pay received from another employer. It never carries over to the next period.
_Avoid_: period declaration, standing declaration

**Employer Pay Settings** (pt: parâmetros do empregador):
The dated facts about a Legal Entity or an Establishment that payroll and filings need and only the Country Pack interprets, such as tax classification and contribution rates.
_Avoid_: company tax config, pack settings

**Tax Allocation** (pt: lotação tributária):
The unit of a Legal Entity under which a worker's pay is declared for contributions. It is not an Establishment, an Assignment or a Cost Allocation.
_Avoid_: lotação (alone), department, cost centre

**Collective Adjustment** (pt: reajuste coletivo; reajuste da data-base):
The plan that applies a readjustment clause of a Collective Agreement to the Base Pay of the people it covers from its data-base, row by row, and becomes one Movement Batch. It is `pay`'s record; compensation only reviews the rows against pay ranges.
_Avoid_: dissídio run, mass raise, readjustment (alone)

**Compensable at the data-base** (pt: compensável na data-base):
The Country Pack's mark on a Movement reason class whose pay increases a later Collective Adjustment may offset (an adjustment, a retention raise, an advance on the readjustment), when its clause allows it. Promotions and merit increases are not marked.
_Avoid_: absorbable, deductible raise

**Lapsed Clause Review** (pt: revisão de cláusula vencida):
What HR decides for a typed clause of a Collective Agreement whose term ended with no successor, per Legal Entity: continue it as a Company Policy, stop it from a date, or keep it provisionally until a successor is signed, with a date to look again. Base pay is never touched by it.
_Avoid_: ultra-activity, expired clause (alone)

#### Payroll cycle

**Pay Schedule** (pt: cronograma da folha):
The rhythm at which a group of Employment Relationships of one Legal Entity is paid: frequency, period bounds, cut-off and payment date. Each relationship on payroll belongs to one.
_Avoid_: payroll calendar (the Calendar is the days that count), pay group

**Pay Period** (pt: período de pagamento; in Brazil, competência):
One interval of a Pay Schedule that pay is earned in and reported for.
_Avoid_: Time Period (that is time tracking's), month, cycle

**Payroll Run** (pt: processamento da folha; in the UI, folha):
The work of paying one Pay Schedule for one Pay Period for one purpose, from collecting inputs to closing, with revisions.
_Avoid_: payroll (alone), batch, payslip run

**Run Kind** (pt: tipo de folha):
The purpose of a Payroll Run, defined by the Country Pack or named by the Organization: regular, advance, 13th-salary instalment, vacation, termination, supplementary, profit sharing.
_Avoid_: period type, payroll type (in code)

**Individual Run** (pt: folha individual):
A Payroll Run for one Employment Relationship, created by a fact with its own deadline: a vacation or a termination.
_Avoid_: off-cycle payment, manual payslip

**Supplementary Run** (pt: folha complementar):
A further Payroll Run in a Pay Period whose regular run already went out, used when someone must be paid before the next period.
_Avoid_: correction run, rerun

**Payroll Processor** (pt: processador da folha):
Whoever turns the inputs of a Payroll Run into amounts: an accounting office, a payroll system, or later a Country Pack's own engine.
_Avoid_: accountant (one kind of it), provider, payroll vendor

**Processor Engagement** (pt: contratação do processador):
The dated statement of which Payroll Processor serves a Legal Entity, copied onto each Payroll Run. Access is a Grant, a separate thing.
_Avoid_: processor assignment, integration

**Processor Code** (pt: código no processador):
The code a Payroll Processor uses for one of the Organization's Pay Elements, under one Processor Engagement.
_Avoid_: external id, rubric code (the Pay Element has its own)

**Input Source** (pt: fonte de insumos):
What supplies one kind of payroll input (pay facts, time, time off, benefits, people changes, entries), read by payroll when it needs it. Not an Origin.
_Avoid_: feed, integration, provider

**Input Fact** (pt: fato de insumo):
What an Input Source observed for a person in a period, in its own terms: a quantity, a dated segment, sometimes an amount Huvela itself valued.
_Avoid_: event, entry (an entry is typed by a person), result

**Input Mapping** (pt: mapeamento de insumos):
The Legal Entity's table that says which Pay Element each kind of Input Fact goes to.
_Avoid_: rubric mapping (the Processor Code is another mapping), rule

**Input Line** (pt: lançamento):
One instruction of a Payroll Run for one person and one Pay Element: quantity, sometimes an amount with how it was obtained, and where it came from.
_Avoid_: payroll line (a Result Line is the processor's answer), event

**Input Set** (pt: conjunto de insumos):
Everything a Payroll Run revision hands over, frozen at approval under one Period Lock: lines, facts, the readings used and the findings as they stood.
_Avoid_: snapshot (alone), batch

**Payroll Finding** (pt: pendência de conferência):
Something a Payroll Run's review detects that blocks or deserves a look before hand-off or on the result. It disappears when its cause does. Distinct from a time-tracking Finding.
_Avoid_: error, validation, alert

**Finding Waiver** (pt: dispensa de pendência):
A recorded decision, with a reason, to hand a run over despite a blocking Payroll Finding. Some findings can never be waived, and a waiver lapses when the facts change.
_Avoid_: override, ignore, waiver (alone: a person waives a transport voucher, which is something else)

**Hand-off Package** (pt: remessa da folha):
The complete, immutable set of what the Payroll Processor needs for one run revision, with what changed since the previous package. Not a Time Hand-off.
_Avoid_: export, payroll file, delta file

**Dispatch** (pt: envio):
The record that a Hand-off Package or a Filing Revision left Huvela: who sent it, to whom, how and when. A download proves export, not receipt.
_Avoid_: delivery (that is an outbox term), transmission (one way of dispatching)

**Payroll Result** (pt: resultado da folha):
What the Payroll Processor returns for a run: documents alone, or lines per person and Pay Element with amounts and bases.
_Avoid_: calculation (Huvela did not make it), payslip data

**Result Version** (pt: versão do resultado):
One immutable return of a Payroll Result for a run revision. A replacement is a new version.
_Avoid_: reimport, overwrite

**Matching Queue** (pt: fila de conferência):
The files of a Result Version that a person still has to tie to a run member: a file whose name gives one member's Registration Number is proposed for them; a file that names nobody or several members is in quarantine. A person confirms, assigns, quarantines or dismisses each file; nothing is published on a name match alone.
_Avoid_: auto-match, inbox (that is the Inbox's)

**Variance** (pt: divergência):
A difference between what a run sent and what its result returned for a person: a line missing, unexpected, or with another quantity or amount. A person accepts it with a reason or sends it back.
_Avoid_: error, discrepancy (in code), Carried Difference (that is time tracking's)

**Late Input** (pt: insumo tardio):
A change that reaches a Payroll Run after its approval, whatever caused it, and that needs an explicit decision. Not a Timeline Change.
_Avoid_: late change, retroactive adjustment, recalculation

**Difference Line** (pt: diferença):
An Input Line on a later run that settles a Late Input of an earlier Pay Period and names that period.
_Avoid_: back pay, arrears, retroactive

**Pay Statement** (pt: demonstrativo de pagamento; the monthly one is the holerite):
A Document that states what a person was paid for a run or a year: payslip, 13th-salary statement, vacation receipt, termination statement, income statement, payment receipt. The employer publishes it; viewing it proves no payment.
_Avoid_: payslip (as the umbrella), receipt (alone)

**Statement Question** (pt: dúvida sobre o demonstrativo):
A worker's question about one Pay Statement, answered by payroll without changing the statement.
_Avoid_: payslip query (a Query is a read operation), dispute, ticket

#### Benefits

**Benefit Plan** (pt: plano de benefício):
A benefit the employer grants and administers (transport, meal, health, insurance, childcare and others), with versions of its terms per Legal Entity. Not a social-security Benefit Case.
_Avoid_: benefit (alone), perk, package

**Enrolment** (pt: adesão):
One Employment Relationship's participation in one Benefit Plan, with its option and covered dependants over time. The provider's confirmation is tracked apart.
_Avoid_: subscription, membership, election (that is the choice, in the compensation area)

**Enrolment Change** (pt: alteração da adesão):
A typed, dated change to an Enrolment: another option, a dependant in or out, a renewed declaration, a suspension, an end.
_Avoid_: update, life event (that is its reason)

**Benefit Eligibility Exception** (pt: exceção de elegibilidade ao benefício):
A dated, reasoned decision to include someone in, or exclude someone from, a Benefit Plan against what its eligibility rule says.
_Avoid_: manual group, override

**Transport Declaration** (pt: declaração de vale-transporte):
A worker's dated statement of the commute they need transport for, or of declining it, on which the transport benefit is granted.
_Avoid_: VT form, transport option

**Benefit Entitlement** (pt: apuração do benefício):
What one Enrolment yields for one period: the quantity counted, the credit to load, the worker's contribution and the employer's cost, frozen when a provider order or a Payroll Run uses it. Not an Entitlement Lot.
_Avoid_: entitlement (alone), balance, wallet

**Provider Instruction** (pt: instrução ao fornecedor):
One operation asked of a benefit provider: include, exclude, change an option or a dependant, load a credit. Acknowledged or rejected one by one.
_Avoid_: provider movement (a Movement is an employment decision), order line

**Provider File** (pt: arquivo do fornecedor):
The batch of Provider Instructions sent to one provider for one cut-off.
_Avoid_: export, remittance

**Provider Invoice** (pt: fatura do fornecedor):
What a benefit provider billed for a period, imported to bring in per-person charges and to compare with the Enrolments. An **Invoice Variance** (pt: divergência da fatura) is a mismatch between the two.
_Avoid_: bill, statement (a Pay Statement is the worker's)

**Continuation Offer** (pt: oferta de continuidade do plano):
The offer the law requires to a departing worker to keep a health plan at their own cost, with its letter, deadline and answer.
_Avoid_: continuation case, COBRA, extension

#### Obligations and filings

**Obligation** (pt: obrigação):
One thing a Legal Entity must do by a date for an authority, a worker or another party: pay, deliver, declare, check. It is fulfilled by evidence, not by a completed Task.
_Avoid_: task, deadline (its date), Agenda Item (how the Agenda shows it), compliance item

**Obligation Definition** (pt: definição de obrigação):
The kind of an Obligation, from a Country Pack or the Organization: what triggers it, how its date is computed and what evidence completes it.
_Avoid_: template, rule

**Obligation Producer** (pt: produtor de obrigações):
An area that reports to the register the facts that give rise to Obligations (a hire, a termination, a payroll run), each under a key that never contains a date, so that the register opens what is expected and finds what is no longer expected.
_Avoid_: trigger (one event it listens to), generator

**Evidence Level** (pt: nível de evidência):
How strongly a delivery of an Obligation is proven: the deliverer's word, a Document, or the counterparty's receipt. An Obligation is fulfilled only when the level meets what its definition asks; "delivered without receipt" stays open.
_Avoid_: status, proof (alone)

**Filing Requirement** (pt: declaração devida):
An Obligation to declare one fact to an authority as one event, such as an admission to eSocial, with who files it.
_Avoid_: filing (alone), event (alone), submission

**Filing Revision** (pt: versão da declaração):
An immutable statement of the facts of a Filing Requirement as Huvela held them: an original, a rectification or an exclusion.
_Avoid_: payload (it may hold one), draft

**Fact Notice** (pt: comunicação de fatos):
A Filing Revision that gives the party who files the facts an event needs, without being the official payload.
_Avoid_: XML, export, pre-filing

**Authority Response** (pt: retorno):
What came back for a Filing Revision or an Obligation: a receipt, or a rejection with its messages. Acceptance is claimed only with a receipt.
_Avoid_: filing return (reads as a tax return), status

**Filing Impact** (pt: impacto em declaração):
The notice that a later correction touches a fact already declared, needing a decision: nothing, a rectification, an exclusion or a new event.
_Avoid_: resend, automatic rectification

**External Filing Record** (pt: registro de envio externo):
The record of a filing made outside Huvela, with its receipt, kept so that later filings can cite it.
_Avoid_: imported receipt, history

### Domain: performance

Terms of the performance and competencies areas.

#### Reviews

**Performance Review** (pt: avaliação de desempenho):
The assessment of one Employment Relationship in one Review Cycle, composed as its Review Template says. In this area's code and copy "review" alone means this.
_Avoid_: appraisal, evaluation; Compensation Review (pay) and Trial Review (the decision at the end of a trial term) are other things

**Review Template** (pt: modelo de avaliação):
The immutable, versioned composition of a Performance Review: sections of one Instrument each, the Relations that answer each section, their weights, the stages and the disclosure rules.
_Avoid_: form, review type

**Instrument** (pt: instrumento):
What a section of a Review Template asks: `competencies`, `goals`, `questions`, `overall` or `potential`.
_Avoid_: methodology, question type

**Relation** (pt: relação com o avaliado; in the UI "autoavaliação", "gestor", "pares", "liderados", "outros"):
The standing of a Rater towards the person reviewed: `self`, `manager`, `peer`, `report`, `other`, or the system-added `previous_manager`. "90", "180" and "360 degrees" are presets of Relations, not kinds of review.
_Avoid_: reviewer type, perspective, degree

**Rater** (pt: avaliador):
A Person who answers a form of a Performance Review in one Relation, the person reviewed and the manager included.
_Avoid_: reviewer, evaluator; Review Participant (that is a Compensation Review's)

**Reviewing Manager** (pt: gestor avaliador):
The manager relationship pinned to a Performance Review at launch, who answers the manager form, writes the Conclusion and holds the feedback conversation, whoever the line manager is later.
_Avoid_: appraiser, current manager

**Attributed Input** / **Anonymous Input** (pt: resposta identificada / resposta anônima):
The two ways a Relation's answers are disclosed. Attributed answers show their author to whoever may read them; anonymous answers have no author for anybody and are shown only as groups of at least the minimum size.
_Avoid_: confidential (not offered in reviews), private

**Pooled Raters** (pt: outros avaliadores):
The single group in which anonymous Relations are shown and weighted together when any of them has fewer answers than the minimum.
_Avoid_: merged group, others (a Relation)

**Conclusion** (pt: parecer do gestor):
The Reviewing Manager's summary and Decided Rating, written after the input of a Performance Review has closed.
_Avoid_: final review, manager review (that is the manager's form)

**Rating Scale** (pt: escala de conceitos):
A versioned, ordered list of labels with cut-offs on the 0 to 100 computed value, used for the overall rating. Versions of one family may be declared comparable.
_Avoid_: grade scale, score

**Computed Value**, **Decided Rating**, **Calibrated Rating**, **Final Rating** (pt: valor calculado, conceito definido, conceito calibrado, conceito final):
The number the closed algorithm produces; the label the Reviewing Manager chooses; the label a Calibration Session records; and the one that counts (calibrated when it exists, else decided). All are kept.
_Avoid_: score, grade, nota final

**Result Explanation** (pt: memória de cálculo do resultado):
The stored account of a result version: every disclosed input, weight and exclusion, the versions used and who decided what.
_Avoid_: formula, audit log

**Result Document** (pt: devolutiva):
The immutable document a person receives when their Performance Review is released, rendered once in their locale; the text their Acceptance acknowledges.
_Avoid_: report, feedback (a Feedback is something else)

**Result Summary** (pt: resumo do resultado):
What the current line manager reads of a released Performance Review: the Final Rating, section results, competency levels and the Conclusion.
_Avoid_: result document

**Amendment** (pt: retificação do resultado):
A new result version of one released Performance Review, permissioned and reasoned, that supersedes the earlier one without reopening the cycle.
_Avoid_: reopen, edit, Correction (a Timeline's)

**Result Contest** (pt: contestação do resultado):
A person's request to have their released result looked at again, decided by someone who neither conducted nor calibrated the review.
_Avoid_: Contest (a time result's), appeal, complaint

**Result Use** (pt: uso do resultado):
The record that a decision of another area relied on a result version: the version, the purpose and a reference.
_Avoid_: consumption, read

#### Cycles

**Review Cycle** (pt: ciclo de avaliação):
One run of a Review Template over a population with dates: `calendar` (shared dates, launched once) or generated month by month by a Review Programme.
_Avoid_: campaign, round; cycle alone outside this area

**Review Programme** (pt: programa de avaliação):
A standing rule that enrols each Employment Relationship in a Performance Review when it reaches an anchor (admission date, work anniversary, the end of a trial term) with stage dates relative to it.
_Avoid_: rolling cycle, automatic review

**Review Anchor** (pt: marco da avaliação):
The event of an Employment Relationship a Review Programme enrols on, with a date per occurrence: the admission date plus some months and days, each work anniversary, or the end of each trial term. A programme's review carries stage dates as offsets from the anchor date; when the date moves, a review not yet opened follows it and one already opened is flagged.
_Avoid_: trigger, milestone (journeys' Check-ins have milestones)

**Anchor Month** (pt: mês do marco):
The calendar month of an anchor date. A Review Programme's reviews whose anchors fall in one month form one Review Cycle, created when the first of them is enrolled.
_Avoid_: cohort, batch

**Early-tenure Review** (pt: avaliação de início de vínculo):
A Brazil pack preset of a Review Programme anchored on the end of each trial term and answered by the manager alone. It is off until HR makes a programme from it, and it decides nothing: the trial's outcome is the Trial Review's, which may cite a released early-tenure review.
_Avoid_: trial evaluation, probation review

**Assessment Period** (pt: período avaliado):
The interval of work a Review Cycle judges, distinct from the dates on which people answer.
_Avoid_: cycle dates, review window

**Calibration Session** (pt: sessão de calibração):
A meeting record over a set of Performance Reviews of one Review Cycle in which a facilitator records justified changes to overall and potential ratings.
_Avoid_: committee, normalisation

**Guideline Distribution** (pt: distribuição de referência):
An optional expected share of people per rating label shown beside the actual distribution in a Calibration Session. It is never enforced.
_Avoid_: forced distribution, curve, quota

**Potential Rating** (pt: potencial):
The Reviewing Manager's decided label for how far a person may grow, from the `potential` section of a review. Data Class `talent`.
_Avoid_: readiness (succession's), performance

**Talent Matrix** (pt: matriz de talentos; "9-box" when it is 3 by 3):
A versioned grid whose columns map Final Rating labels and whose rows map Potential Rating labels.
_Avoid_: nine-box as the entity name, box

**Talent Placement** (pt: posição na matriz):
The cell of the Talent Matrix derived from a person's two labels in one released Performance Review. It is never set by hand.
_Avoid_: quadrant, box position

#### Competencies

**Competency** (pt: competência):
A versioned description of something a person is expected to know, do or show, with observable Behaviours, an optional kind (knowledge, skill, attitude: CHA in Portuguese) and a group.
_Avoid_: skill (one kind of it), criterion, value (a group of competencies)

**Behaviour** (pt: comportamento observável):
An observable indicator of a Competency, shown as guidance or rated one by one.
_Avoid_: descriptor, item

**Proficiency Scale** (pt: escala de proficiência):
Versioned, named levels with an anchor text each, on which a Competency is expected and assessed.
_Avoid_: Rating Scale (the overall rating's)

**Competency Profile** (pt: perfil de competências):
The Competencies expected of an Employment Relationship on a date and the level expected of each, resolved from rows by scope (organisation, leadership, Job Level, Job Family, family and level, Job).
_Avoid_: job matrix, skills matrix

**Competency Assessment** (pt: nível avaliado):
A dated assessed level of one Competency for one Employment Relationship, with its source (a released result version).
_Avoid_: skill rating, current level

**Competency Standing** (pt: situação por competência):
Expected level, latest assessed level and the gap between them, per Competency, for one Employment Relationship on a date.
_Avoid_: gap analysis

#### Feedback, 1:1 and development

**Feedback** (pt: feedback):
A note from one Person to another about their work, visible to the recipient or to the recipient and their current manager, as its author chose.
_Avoid_: praise or recognition (public; the recognition area's), review comment

**Feedback Request** (pt: pedido de feedback):
An invitation to one or more people to give Feedback about a person, which an invitee may answer, decline or let expire.
_Avoid_: 360 (a review), survey

**1:1 Series** (pt: série de 1:1):
The standing arrangement of one-to-one meetings between two Persons, with a kind (manager and report, skip level, peer, mentor) and a cadence.
_Avoid_: recurring meeting, check-in (a Check-in is onboarding's)

**Meeting** (pt: reunião 1:1):
One dated conversation of a 1:1 Series, with a shared agenda, Shared Notes and action items.
_Avoid_: appointment, event

**Shared Notes** (pt: anotações compartilhadas):
The notes of a Meeting both participants write and read; nobody else does.
_Avoid_: minutes, public notes

**Author Note** (pt: anotação pessoal):
A participant's own note on a Meeting, readable in the product only by its author, and personal data about the other person that a privacy request or a legal proceeding can reach.
_Avoid_: private note (it promises more than is true), secret note

**Handover Note** (pt: nota de passagem):
The one note the outgoing manager of a 1:1 Series writes when the series ends because the reporting line changed; the report always sees it and the new manager is shown it. The earlier Shared Notes pass to the new manager only if the report shares them.
_Avoid_: transition note, handoff (a Handover Overlap is a position's)

**Development Plan** (pt: plano de desenvolvimento individual, PDI):
A Person's plan of what to develop (objectives) and how (actions with a kind, an owner and a due date). One is active at a time.
_Avoid_: Action Plan (a group's), performance improvement plan, training plan

**Development Action** (pt: ação de desenvolvimento):
One thing to do in a Development Plan: a course, practice on the job, mentoring, reading, a project, a certification.
_Avoid_: task (a Task is the kernel's), goal (the goals area's)

### Domain: goals and alignment

The objects of the goals area: what an owner commits to in a cycle, how it is measured and followed, how goals connect, and what is handed to other areas when a cycle closes. Decisions are in ADRs 0110 to 0115.

#### Goals and measurement

**Goal** (pt: meta):
A commitment an owner makes for a Goal Cycle: what will be different by a date. It may hold Key Results; without them it is not measured and lives on its declared status and outcome.
_Avoid_: objective and goal as two things, OKR (a preset, not an object), target (a target is a Key Result's value), KPI

**Key Result** (pt: resultado-chave):
A measured line inside exactly one Goal: a kind, a direction, a start value, a target and where its values come from.
_Avoid_: KR in copy, metric, sub-goal, indicator (an Indicator outlives cycles)

**Goal Preset** (pt: formato da meta):
A shape the goal form pre-fills (OKR, SMART, KPI target, simple). It changes nothing about how a Goal behaves.
_Avoid_: methodology, goal type, model

**Ambition** (pt: nível de ambição):
Whether a Goal is `committed` (expected to be met in full) or `aspirational` (a stretch, where falling short of the target may still be a success).
_Avoid_: confidence, difficulty, priority

**Reading** (pt: medição):
One dated value of a Key Result or of an Indicator, with who or what recorded it. Never edited; a mistake is superseded.
_Avoid_: leitura, progress entry, data point

**Progress** (pt: progresso):
How far a Key Result or a Goal has come, computed from Readings and always shown with its coverage (how much of the weight has a value). Never typed in, and `unknown` is not zero.
_Avoid_: percentage complete, score, attainment (attainment is the raw ratio, which may pass 100%)

**Goal Status** (pt: situação da meta):
What the owner declares in a Goal Update: on track, at risk or off track. The area never computes or overrides it.
_Avoid_: health score, confidence, state (a state is draft, active, closed)

**Indicator** (pt: indicador):
An ongoing business metric of the Organization or a unit, outside any cycle, with Readings over time. A Key Result may take its values from one. Never about a person.
_Avoid_: KPI as an object name, metric, dashboard number

**Initiative** (pt: iniciativa):
A piece of work listed on a Goal (who, by when, done or not). It never counts toward Progress.
_Avoid_: action (a Journey Action is something else), task (a Task is the kernel's), action plan, milestone (a milestone is measured)

#### Cycles, plans and changes

**Goal Cycle** (pt: ciclo de metas):
A period with a scope, phases and rules in which goals are planned, followed and closed. Every Goal belongs to exactly one; cycles may nest (a year and its quarters) and run side by side.
_Avoid_: period (a Period Lock is the kernel's), review cycle (performance's), time frame

**Goal Plan** (pt: plano de metas):
One owner's goals for one Goal Cycle, with their weights where the cycle uses them. The thing that is submitted and approved.
_Avoid_: plano alone (a Journey is "plano" in onboarding), portfolio, scorecard, contract of goals

**Baseline** (pt: linha de base):
The definition of a Goal as it stood at the cycle's plan lock (or when the goal was activated, if later): what was originally agreed. Kept and shown beside the current definition.
_Avoid_: baseline for a Key Result's first value (that is its start value), original version, snapshot

**Goal Revision** (pt: revisão da meta):
A change to a Goal's definition after the plan lock, with a date, a reason and its author; either a Change (the context changed) or a Correction (it was recorded wrong).
_Avoid_: edit, adjustment, re-baseline

**Accountable** (pt: responsável pela meta):
The named person who answers for a Goal owned by a unit or by the Organization. Stored, suggested from the Unit Head, never replaced silently.
_Avoid_: lead, owner (the owner is the unit or the Organization), sponsor

**Reporter** (pt: quem mede):
The person who records the values of one Key Result when that is not the goal's owner or Accountable.
_Avoid_: Key Result owner, responsible (pt "responsável" is the Accountable)

**Contributor** (pt: colaborador da meta):
A person or a unit named on a Goal as taking part in it. A Contributor reads the goal; the result is not theirs.
_Avoid_: co-owner, participant, assignee

**Goals Steward** (pt: responsável pelo programa de metas):
Whoever runs the goals programme for a population: cycles, worklists, statistics, and any goal their Grant covers.
_Avoid_: programme owner (an owner owns goals), OKR master, HR admin

#### Following and closing

**Goal Update** (pt: atualização da meta):
One dated record on a Goal: the declared Goal Status, a note (progress, obstacles, next steps) and the Readings it brings.
_Avoid_: check-in (a Check-in is the adaptation conversation of onboarding), progress report, comment

**Stale** (pt: sem atualização):
A flag on an active Goal with no Goal Update in its last expected slot plus the grace period. A flag beside the status, never a status.
_Avoid_: overdue, late, red

**Hand-over Note** (pt: nota de passagem):
The one note a previous manager may leave on each Goal of a person who stopped reporting to them, within 30 days of the change of manager, for the person and the new manager. It is about the work and moves nothing.
_Avoid_: Hand-over (recruiting's, to a Hiring Case), Work Hand-over (offboarding's), transfer note

**Alignment Link** (pt: vínculo de alinhamento):
A stated relation between two Goals: one contributes to the other (or to one of its Key Results), or depends on it. It moves no numbers.
_Avoid_: cascade (an assisted way of drafting child goals), parent goal as a field, roll-up

**Ritual** (pt: ritual de acompanhamento; "reunião de metas" on screen):
The record of one group meeting about goals (planning, follow-up, review or retrospective): who took part, the agenda prepared from the goals in scope, decisions and Initiatives. Never a meeting with one person.
_Avoid_: 1:1 (performance's), meeting series, ceremony, review (a Review is performance's)

**Self-assessment** and **Review of a Goal** (pt: autoavaliação da meta; avaliação da meta pelo gestor):
The two steps that close a Goal: the owner's account (final values, proposed outcome, what worked, what did not, what was learned, what was outside the team's control) and the reviewer's confirmation or different outcome.
_Avoid_: rating, grade, appraisal (those are performance's)

**Goal Outcome** (pt: desfecho da meta):
The human judgement recorded when a Goal closes: achieved, partially achieved or missed. Never derived from a percentage.
_Avoid_: score, grade, result (the Goal Result is the whole record)

**Goal Result** (pt: apuração da meta):
The immutable, versioned record of a closed Goal: Baseline and final definition, revisions, Readings used, attainment with coverage, weight, Ambition, Goal Outcome, both assessments and whether the owner contested. What other areas read.
_Avoid_: resultado da meta (too close to resultado-chave), final score, snapshot

**Carry-over** (pt: continuação em outro ciclo):
A new draft Goal in a later cycle linked to the one it continues. The earlier goal closes with its real outcome.
_Avoid_: postponed as a state, rollover, extension

**Goal Template** (pt: modelo de meta):
A reusable shape for a Goal: title, description, Ambition and Key Result lines without values.
_Avoid_: library goal, standard goal, job goal

### Domain: climate, recognition and assessments

Terms of the climate, recognition and assessments areas.

#### Climate

**Survey** (pt: pesquisa):
A design of questions the climate area runs to listen to the Organization: its kind, Themes, questions and languages. It is published as a Questionnaire version.
_Avoid_: form, questionnaire (the engine's record), campaign

**Survey Round** (pt: rodada):
One run of a Survey over one audience and one period, on one Collection.
_Avoid_: campaign, cycle, wave, edition

**Series** (pt: série):
A Survey that repeats: a pulse on a recurrence, a journey survey on a trigger, or the Suggestion Box, each run being a Survey Round.
_Avoid_: recurrence, programme

**Window** (pt: janela):
The period of one Survey Round of a journey Series or of the Suggestion Box, into which Respondents arrive one by one.

**Journey Occurrence** (pt: ocorrência por marco):

One Series' invitation decision for a milestone of a lifecycle event. It records eligibility and reachability separately from anonymous answers.
_Avoid_: batch, cohort

**Question Bank** (pt: banco de perguntas):
The questions an Organization may put in Surveys, each with a stable key and a Theme. A question whose meaning changes gets a new key.
_Avoid_: library, pool

**Theme** (pt: tema):
A subject a group of questions measures together (workload, recognition, growth).
_Avoid_: dimension (a Group Dimension is a breakdown), category, driver, factor

**Favourability** (pt: favorabilidade):
The share of substantive answers to a question that fall in its favourable band.
_Avoid_: score, satisfaction, approval

**eNPS**:
The share of answers 9 to 10 minus the share of answers 0 to 6 to the question "how likely are you to recommend this Organization as a place to work", from −100 to 100.
_Avoid_: NPS, satisfaction index

**Round Cohort** (pt: público da rodada):
The Persons a Survey Round was opened for: the Audience version the Round stored and the people admitted under it, frozen when the Round opens.
_Avoid_: population (the access term), segment, recipients

**Survey Coverage** (pt: cobertura da pesquisa):
The share of a Round Cohort that could be invited. It is shown beside participation, the share of the invited who answered.
_Avoid_: reach, response rate

**Reporting Group** (pt: grupo de resultados):
The smallest group of a Survey Round whose results may be shown: an Organisational Unit, or several small sibling units merged before the Round opens.
_Avoid_: team, segment, cell

**Release Plan** (pt: plano de divulgação):
The breakdowns of a Collection's results that will ever be shown, fixed before it opens.
_Avoid_: reporting plan, filters

**Release** (pt: divulgação):
The one set of results of an anonymous Collection under the `survey` Protocol, computed and suppressed when it closes and never changed afterwards.
_Avoid_: report, snapshot, result set

**Comment Reviewer** (pt: revisor de comentários):
A person named on a Survey Round who reads its comments as written and decides which are released, redacted or withheld.
_Avoid_: moderator (recognition's), curator

**Climate Action Plan** (pt: plano de ação de clima):
An Action Plan whose origin is something the Organization or a unit heard in a survey, shown to those who were heard.
_Avoid_: commitment, initiative, PDI (an individual's development plan)

**Suggestion Box** (pt: caixa de sugestões):
The always-open anonymous Series where anyone may write a suggestion; it is answered collectively, never individually.
_Avoid_: ombudsman, ouvidoria, ethics channel, feedback

**Drop Signal** (pt: sinal de queda):
A notice that a released result fell sharply against the previous Survey Round of its Series.
_Avoid_: alert, alarm

#### Recognition

**Recognition** (pt: reconhecimento):
A message of thanks from one Person to one or more colleagues, tied to a Company Value. It carries no points and no reward.
_Avoid_: praise, kudos, feedback, badge

**Company Value** (pt: valor da empresa):
One of the principles an Organization declares, kept as a Catalog item.
_Avoid_: competency, behaviour

**Celebration** (pt: celebração):
A birthday (day and month) or a work anniversary shown to colleagues with the person's consent or without their objection.
_Avoid_: event, milestone

#### Assessments

**Assessment Instrument** (pt: instrumento):
A questionnaire with a scoring method that describes how a person tends to behave, with its rights, evidence, languages and conditions of application.
_Avoid_: test (unless it is classified as a psychological test), profile, quiz

**Application** (pt: aplicação):
One Person taking one Assessment Instrument, from the offer to the result.
_Avoid_: attempt, session, assignment

**Result Share** (pt: compartilhamento de resultado):
The permission a Person gives one named colleague to read an assessment result, for a limited time, revocable.
_Avoid_: grant (an access Grant), release, publication

**Feedback Session** (pt: devolutiva):
The conversation in which a qualified person explains an assessment result to the Person it describes.
_Avoid_: debrief, feedback (the performance term)

**Assessment Campaign** (pt: campanha de aplicação):
An offer of one Assessment Instrument to a list of people, each of whom may accept or decline; its owner sees only totals, and none below ten invited.
_Avoid_: survey, wave, round (a climate Survey Round)

**Assessment Professional** (pt: profissional de avaliação):
A Person registered with their professional council registration who records an instrument's country classification, applies supervised instruments and holds Feedback Sessions.
_Avoid_: assessor (goals and learning), evaluator, psychologist (unless the council is the CRP)

**Assessment Notice** (pt: aviso da avaliação):
The fixed text a Person accepts before an Application: what it is and is not, who sees the result, how long it is kept, and that declining changes nothing.
_Avoid_: consent form, terms, disclaimer (the instrument's fixed statement on every result)

### Domain: HR services

The vocabulary of the HR services area (ADRs 0090 to 0095): the catalog of services, the requests HR handles, official answers and time with HR.

#### Catalog and requests

**Service Catalog** (pt: catálogo de serviços):
Everything a person can ask for or do for themself, whoever owns it, listed in one place for the people each entry applies to.
_Avoid_: portal, request catalogue, service directory (the Directory is of people)

**Service** (pt: serviço):
One entry of the Service Catalog. Either a Linked Service or a Desk Service; the person using it sees no difference in the name.
_Avoid_: request type (that is an approvals term), form, workflow

**Linked Service** (pt: serviço):
A Service declared by the area that owns the process it starts. It opens that area's own page and creates no Service Request.
_Avoid_: shortcut, launcher, process link

**Service Overlay** (pt: ajuste do serviço):
What HR changes on a Linked Service for its Organization: hide it, rename it, move or feature it, or show it to fewer people. It never changes what the Service opens or who may open it.
_Avoid_: override (in copy), customisation, configuration

**Desk Service** (pt: serviço):
A Service an Organization defines for something no area owns: a form, who may ask, the Desk that answers and what the answer may include. It opens a Service Request.
_Avoid_: ticket type, case type, custom workflow

**Service Version** (pt: versão do serviço):
The published, unchanging terms of a Desk Service that a Service Request was opened under: its form, its confidentiality, who may open it and its targets.
_Avoid_: revision, template

**Issued Letter** (pt: declaração emitida):
A numbered Document generated from a published template inside a Service Request, delivered to its data subject. Its number identifies the letter; it grants no access.

**Service Request** (pt: chamado):
The record of one thing a person asked of HR through a Desk Service, from opening to resolution, with its conversation.
_Avoid_: ticket, case (Approval Case, Hiring Case and Offboarding Case are other things), enquiry, issue

**Protocol Number** (pt: protocolo):
The number that identifies a Service Request to the person and to the Desk. It identifies; it gives no access.
_Avoid_: ticket number, tracking code

**Request Source** (pt: fonte de solicitações):
An area's list of a person's own requests (time off, a personal data change, a Service Request) that My requests merges into one list with the same four states for all.
_Avoid_: Request Origin (how one Service Request was opened), feed, inbox

**Request Origin** (pt: origem):
How a Service Request was opened: by the person in the app, by an agent at a counter, on the phone or from paper, or by a manager on the person's behalf.
_Avoid_: channel (a Notification path), intake (a recruiting term), source

**Restricted Service** (pt: serviço sigiloso):
A Service whose Service Requests are read only by the named members of its Desk and are never shown, counted or named anywhere else. Identified, never anonymous.
_Avoid_: anonymous, private, confidential class

**Follow-up** (pt: continuação):
A new Service Request opened about a closed one and linked to it. A closed Service Request is never reopened.
_Avoid_: reopen (that happens only before closing), child ticket

#### The desk

**Desk** (pt: central de atendimento; "central" in the UI):
The group of people who answer the Service Requests of certain Services, such as the Payroll Desk.
_Avoid_: queue, team (My team means one's reports), helpdesk, support group

**Desk Agent** (pt: atendente):
A person who answers Service Requests on a Desk.
_Avoid_: agent (alone), operator, handler

**Desk Lead** (pt: responsável pela central):
A person named on a Desk who assigns its work, sees what is late and answers for its Articles and Reply Templates.
_Avoid_: supervisor, queue manager, service owner

**Reply** (pt: resposta):
A message in a Service Request that the requester reads, written by the requester or by a Desk Agent.
_Avoid_: comment, public note

**Internal Note** (pt: nota interna):
A message in a Service Request that only Desk Agents read.
_Avoid_: private comment, work note

**Opinion Request** (pt: pedido de parecer):
A written question a Desk Agent puts to one named person outside the Desk about a Service Request, without showing them the request.
_Avoid_: consultation (a medical visit in pt), collaborator, escalation

**Routing Gap** (pt: lacuna de encaminhamento):
A Service Request, or a routing rule, that reaches a Desk where nobody is allowed to read it.
_Avoid_: coverage (a Country Pack and Collective Agreement term), orphan ticket

**Service Level Target** (pt: meta de atendimento; the requester sees "previsão"):
The number of business days a Desk aims to give a first answer and to resolve a Service Request in. An internal aim, never a legal deadline.
_Avoid_: SLA, deadline, due date (alone)

**Reply Template** (pt: resposta pronta):
A Desk's ready-made text for a Reply. It inserts words and changes nothing else.
_Avoid_: macro, canned response, Document Template

**To Tell** (pt: a comunicar):
The Replies not yet delivered to people who have no login, waiting for a Desk Agent to tell them in person or by phone.
_Avoid_: outbox, pending notifications

**Contact Preference** (pt: como prefere o retorno):
How a person without easy access to the app wants to hear back from a Desk.
_Avoid_: channel, notification preference

**Service Bulletin** (pt: informe do atendimento):
A short dated line HR shows on the Services page, a Desk or a Service about the service itself, such as a Desk being closed.
_Avoid_: notice (Notice Record and Vacation Notice are other things), announcement (the intranet's), banner

#### Knowledge and appointments

**Article** (pt: artigo):
Official guidance for an audience, owned by a Desk, reviewed and dated. It explains; it never decides and never asks for an Acceptance.
_Avoid_: FAQ, Policy Document, Library Item, document

**Appointment** (pt: agendamento):
A time a person booked with a Desk Agent.
_Avoid_: consultation, meeting, Interview, event, agenda item

**Appointment Type** (pt: tipo de agendamento):
A kind of Appointment a Desk offers: its length, how it happens and who may book it.
_Avoid_: service (alone), slot type

**Availability Window** (pt: horário disponível):
The weekly hours in which a Desk Agent can be booked.
_Avoid_: schedule (a Work Schedule is working time), shift, Agenda

### Domain: intranet, communication and community

Terms of the `intranet` area and of the `audience` kernel module.

#### Addressing

**Relationship Predicate** (pt: critério de vínculo):
One closed organisational criterion over a single Employment Relationship in force on a date: Legal Entity, Establishment, Work Location, Organisational Unit (with or without the units below it), Job, Relationship Kind, Worker Category, work arrangement, tenure band, or "is a Unit Head or has reports". Several predicates in one list must all hold for the same relationship; a fact the people area does not know on the date never matches. An Audience and every rule record that decides a right or a duty are written over them, so a criterion means the same thing everywhere. The vocabulary never offers a protected, health, compensation, disciplinary or performance fact, age, sex, nationality, union or representative facts, or a custom field.
_Avoid_: filter, segment rule, query

**Tenure Band** (pt: faixa de tempo de casa):
The span a relationship's service length falls in on a date, counted from the recognised service start (else the start): under 3 months, 3 to 12 months, 1 to 3 years, 3 to 5 years, over 5 years. Each band includes its lower bound.
_Avoid_: seniority

**Audience** (pt: público):
The people something is addressed to, described by closed organisational criteria over Employment Relationships, by listed Persons and by exclusions. It never grants access. (A Survey Round stores a version of it and its Round Cohort; a Policy Document's Member List may be taken from one, its members stored at each publication.) Rules that decide a right or a duty are not Audiences: they keep their own records over the same criteria.
_Avoid_: population (the access term), segment, target group, distribution list

**Audience Version** (pt: versão do público):
One immutable definition of an Audience: its groups of Relationship Predicates, the Persons it names and its exclusions. A consumer stores the version it used; editing an Audience adds a version and never changes one already stored.
_Avoid_: revision, snapshot (a snapshot is the list of members on a date)

**Named Audience** (pt: público salvo):
An Audience an author saved under a name, unique in the Organization, to start from or address again. Its latest version is the one offered; older versions stay with whatever stored them.
_Avoid_: saved search, segment, list

**Issuer** (pt: emissor; "publicado em nome de" on forms):
The Organization, Legal Entity, Establishment or unit in whose name an Announcement speaks. The person who wrote it is recorded separately.
_Avoid_: sender, author, owner

#### Content and places

**Publication** (pt: publicação):
One item published in a Space: a Post, an Announcement or an Event, sharing one lifecycle and one moderation state.
_Avoid_: content, posting (that is recruiting's Posting), entry, article (that is the knowledge base's)

**Post** (pt: postagem):
A Publication a person writes in their own name in a Space where they may post.
_Avoid_: posting, message, status

**Announcement** (pt: comunicado):
A Publication that speaks for an Issuer, kept in versions, with a priority and optionally a Read Confirmation.
_Avoid_: notice (alone), news, bulletin (the services desk has Service Bulletins), notification

**Space** (pt: espaço):
The one place a Publication lives in, which decides who may read and post there.
_Avoid_: channel (a Notification Channel), group, container, wall

**Company Space** (pt: espaço da empresa; the list of its content is "Oficiais"):
The built-in Space of the Organization that holds only Announcements.
_Avoid_: canal oficial, company feed, news

**Rule-bound Space** (pt: espaço automático):
A Space whose members are whoever matches its Audience today; nobody joins or leaves it.
_Avoid_: unit space (it may follow an Establishment), dynamic group

**Mural** (pt: mural):
The default Rule-bound Space for everyone, where any person may post.
_Avoid_: feed, wall of recognition (that is the recognition area's page), timeline

**Community** (pt: comunidade):
A Space people join, open to anyone eligible or closed to requests and invitations.
_Avoid_: group, team, squad, secret group

**Representatives' Board** (pt: quadro de representantes):
A Space for a named workers' representative body, where its appointed representatives post and the employer may neither moderate freely nor measure reading.
_Avoid_: union group, union channel, notice board (alone)

**Welcome Space** (pt: boas-vindas):
The read-only Space a pre-hire sees, holding the Publications marked for it.
_Avoid_: onboarding page, First-day Brief (that is the journey's record)

**Feed** (pt: novidades):
What one person sees when they open the intranet: Publications and Feed Entries in a fixed order.
_Avoid_: mural (that is a Space), timeline, stream, wall

**Poll** (pt: enquete): A dated single- or multiple-choice question attached to a Publication. A vote is identified for the person's own data export; other readers never see individual votes.

**Feed Entry** (pt: item de outra área):
A reference to a record of another area shown in the Feed; that area renders the card for each viewer and may withdraw it.
_Avoid_: shared post, cross-post, card (the visual)

**Event** (pt: evento):
A Publication with a time, a place or link and optionally responses and a capacity. Never the outbox's Event type or an Audit Event.
_Avoid_: meeting, appointment (the services desk's), agenda item, celebration

**Events Calendar** (pt: calendário de eventos):
The view of Events and of entries other areas contribute through Event Sources, for one viewer and a window of time.
_Avoid_: agenda (the DP calendar), calendar (alone: the holidays kernel), schedule

**Event Source**:
A registered contributor of entries to the Events Calendar, owned by the area the entries belong to. Not an Agenda Source.
_Avoid_: calendar feed, integration

**Library** (pt: biblioteca):
The Organization's reference documents arranged in folders, each addressed to an Audience.
_Avoid_: knowledge base (the services area's Articles), drive, files

**Library Item** (pt: item da biblioteca):
A Document, a link or a reference to a Policy Document placed in the Library with a title, an Audience, a Steward and a review date.
_Avoid_: article, file, attachment

**Library Folder** (pt: pasta da biblioteca):
A branch in the Library that sets a default Audience. An item or a child folder can narrow the reach of its ancestors.
_Avoid_: Space, access profile

**Steward** (pt: responsável pelo conteúdo):
The Person, or the unit through its head, answerable for keeping a Library Item current.
_Avoid_: owner (a Space role), custodian, author

#### Reading and confirming

**Read Confirmation** (pt: confirmação de leitura):
A person's own statement that they read a named version of an Announcement. An operational record: not an Acceptance and not Evidence.
_Avoid_: ciência (the Acceptance level), acknowledgement, read receipt, signature

**Read Confirmation Request** (pt: pedido de confirmação de leitura):
The stored obligation of one addressed Person to confirm one Announcement, with its due date and state.
_Avoid_: Acceptance Request, task, pending read

**Attestation** (pt: registro de repasse presencial):
A supervisor's record that named people were told about an Announcement in person, which the people can see and dispute. Never a Read Confirmation.
_Avoid_: atestado, confirmation on behalf, attendance (training and safety own that)

**Readership** (pt: alcance do comunicado):
The aggregate figures of one Announcement: addressed, with a sign-in, opened, confirmed, attested.
_Avoid_: reach (Person Reach is the access term), engagement, views, delivery

**Follow-up List** (pt: acompanhamento de confirmações):
For one Announcement that requires a Read Confirmation, the state of each addressed person as the publishing team and the current line manager see it: not opened yet, opened and not confirmed, confirmed, told in person or not applicable, with the Acceptance of a linked Policy Document beside it. It carries no dates.
_Avoid_: opened-by list, read report, compliance report, tracking

**Opened Detail** (pt: mostrar quem abriu):
The setting that lets the Follow-up List split a pending person into "not opened yet" and "opened, not confirmed": on by default for the Organization, which a Legal Entity may turn off and a Country Pack may force off, stamped on each Read Confirmation Request when it is created, and never shown below ten addressed people.
_Avoid_: read tracking, open tracking, monitoring

**Printable Notice** (pt: aviso para impressão):
The printed form of an Announcement marked fit for common areas.
_Avoid_: poster, flyer

**Notice Screen** (pt: tela de avisos):
An enrolled Device in a common area that shows the common-area Announcements of its declared Audience and nothing else. The Audience is, by default, the people of the Device's Establishment.
_Avoid_: corporate TV, kiosk (that is the time clock's), digital signage

**Contact Window** (pt: janela de contato):
The working time inside which a notification may reach a person through an external channel; outside it the delivery waits.
_Avoid_: quiet hours, delivery window (Delivery is taken), do-not-disturb

#### Conduct

**Community Guidelines** (pt: regras de convivência):
The Organization's versioned rules for taking part in the intranet, with the notice of what the employer may read, confirmed before a person first posts.
_Avoid_: code of conduct (a Policy Document of governance), terms of use, etiquette

**Content Report** (pt: sinalização de conteúdo; verb "sinalizar"):
A person's flag on a Publication or comment they can see, with a reason, for a moderator to decide.
_Avoid_: denúncia (the ethics channel's word), complaint, report (alone: analytics)

**Moderation Case** (pt: caso de moderação):
The one record per reported or held post or comment that gathers its Content Reports, the decisions on it and the author's one appeal.
_Avoid_: ticket, complaint, incident, case (alone: the HR desk's)

**Word List** (pt: lista de palavras):
The Organization's words and short phrases that hold a post or comment for a moderator before it appears; nothing is refused or rewritten.
_Avoid_: blocklist, profanity filter, banned words

**Publishing Restriction** (pt: restrição de publicação):
A time-limited bar on one person posting and commenting, in one Space or all, set by moderation. Not a disciplinary record.
_Avoid_: ban, suspension (a contract suspension is a leave), posting restriction, block

**Moderation Access** (pt: acesso de moderação):
A logged, time-limited case that lets a named person outside a closed Community read a defined part of it for a stated purpose.
_Avoid_: admin access, break-glass (the access kernel's), audit, monitoring

### Domain: people analytics and workforce planning

Terms of the `analytics` kernel and the `insights` area (ADRs 0160 to 0164).

**Metric** (pt: métrica):
A named number about a population (headcount, turnover rate, absence rate), defined once by the area that owns its facts and evaluated only by the analytics kernel.
_Avoid_: Measure (compensation's variable pay), Indicator (a goals business metric), KPI, report

**Metric Definition** (pt: definição da métrica):
One immutable version of a Metric: its formula, numerator and denominator, window, exclusions and tier. A change is `compatible` or `breaking`.
_Avoid_: formula, query

**Fact Source** (pt: fonte de fatos):
A row-level, coded source of facts an area registers for Metrics, with no names, free text or protected values.
_Avoid_: dataset (a Statutory Dataset is a pack's table), view, table

**Dimension Source** (pt: fonte de dimensão):
Dated values an area registers so Metrics can be broken down by them (job level, shift).
_Avoid_: attribute, filter

**Population Spine** (pt: base populacional):
The derived table of coded employment coordinates per Employment Relationship and interval, kept by `people`, to which every Fact Source is joined.
_Avoid_: snapshot, employee table, star schema

**Workforce Statistics** (pt: estatísticas do quadro):
The processing activity of `people` that keeps the Population Spine for aggregate statistics only: pseudonymised, counted in open-tier Metrics while the personnel record is retained-restricted, deleted with it at disposal, switchable off by an Organization (ADR 0162).
_Avoid_: analytics consent, reporting data

**History Complete Since** (pt: histórico completo desde):
The day an Opening State Import Run declares its Legal Entities' history complete from, the cutover by default; before it, stock and flow Metrics are unavailable, never zero.
_Avoid_: go-live date, migration date

**Released Cells** (pt: células divulgadas):
Aggregates an area already released under its own rule (a climate Release, a sealed equity run), shown beside Metrics and never re-sliced.
_Avoid_: dataset, raw results

**Explanation** (pt: explicação):
What travels with every cell: the Metric Definition and version, formula, components, period, scope in words, filters, exclusions, coverage, freshness and disclosure rule.
_Avoid_: tooltip, footnote

**Analytics Result** (pt: resultado guardado):
An immutable stored evaluation, written only for what was delivered: an export, a Delivery, a fired alert, a frozen view, a frozen Official Figure, a Workforce Baseline.
_Avoid_: snapshot, report, cache

**Workforce Baseline** (pt: base histórica do quadro):
The Analytics Result written at each month close with the open Metrics at standard scopes, which is all that remains of history after records are disposed.
_Avoid_: archive, backup

**Disclosure Tier** (pt: nível de divulgação):
How a Metric or dimension is protected: open, sensitive or protected.
_Avoid_: sensitivity level, privacy mode

**Guarded Dimension** (pt: dimensão resguardada):
Sex as in documents or age band: shown unsuppressed to a reader who holds `personal_identity` over the whole cell, under the minimum to anyone else, and never crossed with pay or performance in the explorer.
_Avoid_: protected dimension, demographic filter

**Aggregate Entitlement** (pt: direito a agregados):
A Grant that lets someone read a sensitive Metric as aggregates over a population without the row-level Data Class. Its Access Profile lists the Metric's capability apart from the capabilities that open rows; one Grant covers a whole cell, and an evaluation is never part row-level and part aggregate.
_Avoid_: read-only access, executive access

**Access Signature** (pt: assinatura de acesso):
A hash of everything that decides what a user may see (their Grants' content, the Host Permissions Huvela knows, the Self Rule's and the Reporting-line Rule's results today), not of who they are: two users with the same access share one, and it changes only when that access changes. Analytics caches by it and a Delivery pauses when its owner's changes.
_Avoid_: access hash, permission fingerprint

**Manager Exit Predicate** (pt: predicado de desligamentos do gestor):
The one exception to "authority is as of today": the condition by which a manager's turnover counts relationships that ended in a window after leaving a unit the manager heads today, or after reporting to the manager on their last day. It is used for counts only and never reads a row.
_Avoid_: former reports access, leaver scope

**Composition Release** (pt: divulgação de composição):
The stored, suppressed breakdown of a population by one protected characteristic at a fixed date or closed period, computed inside `people` and the same for every reader.
_Avoid_: diversity report, Release (climate's and compensation's), dashboard

**Release Ledger** (pt: registro de membros das divulgações):
The sealed record, kept inside `people`, of which Persons each Composition Release counted (Person ids only, never a protected value), so that a later release whose population differs from it by fewer Persons than the minimum is not made and the earlier one stands.
_Avoid_: member log, audit trail, snapshot

**Standard Scope** (pt: escopo padrão):
The Organization, a Legal Entity, an Establishment or an Organisational Unit with its descendants: the only populations a protected or official number is computed for.
_Avoid_: segment, cohort, filter

**Board** (pt: painel):
A code-defined set of tiles over Metrics for one audience or area.
_Avoid_: dashboard builder, report (a Talent Matrix board and a recruiting board are other things)

**Saved View** (pt: visão salva):
Stored explorer parameters, never numbers, evaluated under whoever opens it.
_Avoid_: report, saved report, bookmark

**Pinboard** (pt: mural de visões):
An ordered list of Saved Views.
_Avoid_: custom dashboard

**Scheduled Delivery** (pt: entrega programada):
A Saved View run on a schedule and evaluated once per recipient under that recipient's access.
_Avoid_: subscription, scheduled report, e-mail report

**Alert Rule** (pt: regra de alerta):
A threshold on a Metric for a population, with an owner and recipients; it is never about a person.
_Avoid_: notification rule, trigger, finding (an area's)

**Query Log** (pt: registro de consultas):
The record of who evaluated which Metric over which scope, without values or person ids.
_Avoid_: access log (the kernel's), audit trail

**Official Figure** (pt: número oficial):
A number an area owes to an authority or computes by a legal rule (a quota), registered with its legal basis and calculation memory and listed by Insights.
_Avoid_: statutory report, Indicator, compliance dashboard

**Workforce Bridge** (pt: ponte do quadro):
The reconciliation of plan, actual, arriving, committed and Open to Hire, in full-time equivalents, per unit or Cost Centre and month.
_Avoid_: headcount plan (the People Budget is the plan), staffing plan

**Open to Hire** (pt: vagas a contratar):
Planned full-time equivalents not yet covered by people in place, people arriving or authorised Slots.
_Avoid_: vacancies, open positions (a Position is something else), headroom (compensation's money check)

**Projection** (pt: projeção):
A labelled estimate for a population by a named simple method (recorded future, run-rate, same period last year); never a fact and never about a person.
_Avoid_: forecast, prediction, risk score

**Separation Class** (pt: classe de desligamento):
The closed classification of an exit for turnover: voluntary, involuntary, mutual, end of term, retirement, death, other, unknown.
_Avoid_: reason (the Catalog item), Modality (the offboarding case's), motive (the pack's official code)

**Insights Action Plan** (pt: plano de ação de indicadores):
An Action Plan whose origin is a finding from a Metric: a hypothesis, an expected effect and Reviews of the observed change with no causal claim.
_Avoid_: initiative, project, Development Plan
### Domain: health, safety and wellbeing

#### Exposure and requirements

**Work Environment** (pt: ambiente de trabalho):
A named place of an Establishment, or of an External Party's site, where work is done and conditions were assessed.
_Avoid_: location (a Work Location is where a relationship is based), sector

**Exposure Group** (pt: grupo de exposição):
A named group of people at an Establishment who do the same work under the same conditions, with the Hazards a professional assessed, versioned over time.
_Avoid_: risk group, GHE as a term, job (a Job never implies exposure)

**Hazard** (pt: perigo ou fator de risco):
One agent or factor of an Exposure Group, with its official code, evaluation and controls, as a named Technical Document states it.
_Avoid_: risk (Huvela holds no risk assessment of its own), threat

**Exposure Assignment** (pt: enquadramento de exposição):
The dated fact that an Employment Relationship belongs to an Exposure Group, with the description of the activities actually performed.
_Avoid_: risk assignment, allocation

**Exposure Review** (pt: revisão de exposição):
The decision a safety professional takes about a person's Exposure Assignments when a hire or a Movement is recorded.
_Avoid_: risk review, re-enquadramento

**Group Revision** (pt: revisão do grupo):
The act of putting a new version of an Exposure Group into force for everyone assigned to it, after a preview.
_Avoid_: update, migration

**Exposure Exclusion** (pt: exclusão de exposição):
An instruction from occupational health that a person must not be assigned to certain Exposure Groups for a period, with no reason shown.
_Avoid_: restriction (a Work Restriction is about the person's work in general), block

**Establishment Safety Profile** (pt: perfil de SST do estabelecimento):
The dated safety facts of an Establishment: its risk grade, a documentary exemption, the snapshots used to size the committee and the specialised service.
_Avoid_: risk profile

**Technical Document** (pt: documento técnico):
A document a qualified professional wrote and signed (a risk inventory, a health-monitoring programme, a technical report), registered with its scope, versions and review date. Exposure facts cite the version they were copied from.
_Avoid_: laudo as a generic term, attachment, policy

**Professional Registration** (pt: registro profissional):
The identification of a professional before their council or authority, snapshotted on whatever they sign.
_Avoid_: credential (learning's term), licence

**Requirement Rule** (pt: regra de exigência):
A rule that says who must hold what (an exam procedure, a Credential, a type of protective equipment, an acknowledged instruction), valid for how long, from which source.
_Avoid_: matrix row, policy

**Requirement Finding** (pt: situação da exigência):
The computed state of one requirement for one person on a date.
_Avoid_: pendência, compliance item

**Critical Activity** (pt: atividade crítica):
An activity that needs the employer's formal permission and stated prerequisites: work at height, in confined spaces, on electricity, driving a forklift.
_Avoid_: risky task, permit (a work permit is for one task on one day)

**Safety Authorization** (pt: autorização de segurança):
The employer's formal, dated permission for a person to perform a Critical Activity, in force only while its prerequisites are met.
_Avoid_: certification, training (a Credential is one prerequisite), permit

**Clearance** (pt: liberação):
The answer, with no reason, to whether the recorded prerequisites of a Critical Activity are met for a person. It records; it does not prevent the work.
_Avoid_: fitness (one input), access

**Safety Instruction** (pt: ordem de serviço):
Written safety instructions for an Exposure Group or a Critical Activity, acknowledged by each worker concerned.
_Avoid_: policy, procedure, training

**Hazard Pay Condition** (pt: condição de adicional):
A dated technical conclusion that work in an Exposure Group is unhealthy (with a grade) or dangerous. Payroll reads it; it carries no amount.
_Avoid_: hazard premium (a Pay Element), allowance

#### Protective equipment and issuance

**PPE Item** (pt: EPI):
A catalogued piece of personal protective equipment with its certificate data, sizes and useful life.
_Avoid_: asset (an Asset Type is never protective equipment), uniform

**PPE Issue** (pt: fornecimento de EPI):
The record that a PPE Item was handed to a worker on a date, with a snapshot of its certificate data and the worker's acknowledgement.
_Avoid_: Delivery (assets' term), entrega as a record name

**PPE Card** (pt: ficha de EPI):
A worker's running list of PPE Issues.
_Avoid_: custody, inventory

**Issuance** (pt: entrega de itens):
One sitting at a counter in which protective equipment and assets are handed to one worker, confirmed by the worker in one gesture. It references each owner's record and replaces none.
_Avoid_: Hand-over (recruiting's and offboarding's), Delivery (assets'), receipt

**Issuance Source** (pt: origem de entrega):
What an area registers so that its items appear at the counter and on the worker's page.
_Avoid_: provider, plugin

#### Occupational health

**Occupational Exam** (pt: exame ocupacional):
One occasion on which a worker is examined for an occupational purpose: admission, periodic, return, change of risk, termination.
_Avoid_: medical exam, check-up, ASO (the certificate, not the exam)

**Exam Need** (pt: exame devido):
The computed fact that a person is due an Occupational Exam by a date.
_Avoid_: pendência, schedule

**Monitoring Protocol** (pt: protocolo de monitoramento):
The procedures and intervals a health-monitoring programme prescribes for an Exposure Group or a Critical Activity.
_Avoid_: PCMSO (the document), exam plan

**Fitness Determination** (pt: conclusão de aptidão):
A physician's official conclusion that a worker is fit or unfit for a function and named activities, as the fitness certificate states it.
_Avoid_: result (clinical results are never stored), diagnosis

**Work Restriction** (pt: restrição de trabalho):
A functional limit a physician sets on a person's work for a period, stated without a reason.
_Avoid_: diagnosis, limitation, Exposure Exclusion

**Accommodation** (pt: adaptação):
A measure that answers a Work Restriction or a need: an adapted task, equipment, a schedule, a place.
_Avoid_: Action (safety's), benefit

**Adaptation Plan** (pt: plano de adaptação ao trabalho):
The case that groups a person's restrictions, accommodations and follow-up when their work must be adapted.
_Avoid_: readaptação, Return Case (time off's, about the payer), rehabilitation (social security's programme)

**Designated Reviewer** (pt: revisor designado):
A non-clinical person allowed, by a named and expiring Grant, to open medical certificates or transcribe an accident attestation.
_Avoid_: medical reviewer, health professional

**Medical Record Custody** (pt: guarda do prontuário):
The pointer to who holds workers' medical records for a period. Huvela holds no medical record.
_Avoid_: prontuário, health record

#### Occurrences and prevention

**Safety Occurrence** (pt: ocorrência de segurança):
Something that happened or was seen at work and bears on safety: an accident, a near miss, an unsafe condition, a refusal to work under serious risk.
_Avoid_: incident (an Incident record is a personal-data security incident), complaint (the ethics channel's)

**Involved Party** (pt: envolvido):
A person in a Safety Occurrence: a worker, or a third party recorded by name and role.
_Avoid_: victim, culprit

**Investigation** (pt: investigação):
The analysis of a Safety Occurrence as facts, failed barriers and causes; it cannot name a person as a cause.
_Avoid_: inquiry, disciplinary process

**Action** (pt: ação):
A preventive or corrective measure with an owner, a due date, a control level and a check of its effectiveness.
_Avoid_: task (the Task is how the owner is asked), Action Plan (climate's), Accommodation

**Reportability Decision** (pt: decisão de comunicação):
The recorded decision that an occurrence must or need not be reported to the authority for an injured person.
_Avoid_: classification

**Accident Report** (pt: comunicação de acidente de trabalho, CAT):
The statutory report of a work accident or occupational disease for one person, in a chain of initial, reopening and death reports.
_Avoid_: incident report, occurrence

**Accident Attestation** (pt: atestado do acidente):
The attending physician's attestation and diagnosis code that an Accident Report requires, kept apart as clinical data.
_Avoid_: certificate (an absence's), medical report

**Safety Committee** (pt: comissão de prevenção, CIPA):
The body of employer-appointed and employee-elected members of an Establishment that works on prevention.
_Avoid_: committee alone, brigade

**Committee Term** (pt: mandato):
One mandate of a Safety Committee, with the sizing used and its members.
_Avoid_: period, cycle

**Committee Candidacy** (pt: candidatura à comissão):
A worker's registration as a candidate in a committee election; job protection counts from it.
_Avoid_: Candidacy alone (recruiting's)

**Designated Representative** (pt: representante nomeado):
The worker an Establishment names for prevention where no committee is required.
_Avoid_: delegate

**Periodic Duty** (pt: obrigação periódica):
A recurring safety duty of an Establishment with its evidence: the prevention week, a drill, a yearly nomination.
_Avoid_: campaign, event (the intranet's)

**Authority Notice** (pt: notificação da fiscalização):
A notice, fine or interdiction from an inspecting authority, with its deadlines.
_Avoid_: incident, complaint

**Psychosocial Assessment** (pt: avaliação de riscos psicossociais):
An assessment of how work is organised for a group, collected anonymously and concluded by a professional. It is not a climate survey and says nothing about any person.
_Avoid_: mental-health survey, climate survey, screening

**Psychosocial Conclusion** (pt: conclusão psicossocial):
The level a professional states for one factor and one group, on the scale the risk inventory declares.
_Avoid_: score, diagnosis

#### Wellbeing

**Wellbeing Programme** (pt: programa de bem-estar):
An initiative offered to workers: information, an activity with enrolment, or a confidential service reached at a provider.
_Avoid_: benefit (benefits have eligibility and cost), campaign

**Confidential Service** (pt: serviço confidencial):
A support service (psychological, legal, financial) of which Huvela shows only how to reach it and stores no use.
_Avoid_: EAP as a term, ticket, appointment

**Interest Count** (pt: consulta de interesse):
An anonymous Survey Collection that asks about interest in a Wellbeing Programme and releases results only under the survey disclosure rules.

**Provider Report** (pt: relatório do prestador):
Quarterly aggregate figures supplied by an assistance provider. Values below five are stored as suppressed; no individual use is represented.

### Domain: learning, career and succession

Terms of the `learning`, `career` and `succession` areas and of their additions to `competencies`. Competency, Proficiency Scale, Competency Profile, Competency Assessment and Competency Standing are defined under "Domain: performance".

#### Competencies (additions)

**Competency Observation** (pt: observação de competência):
A dated note that something bearing on a Competency happened to a Person: they declared it, completed a training, gained experience in a project or mentoring, or it was confirmed at hire. It has no level and never changes the Competency Standing.
_Avoid_: evidence (see Evidence), assessment, endorsement

**Direct Assessment** (pt: avaliação direta):
A Competency Assessment recorded by the line manager outside a review, with a note, for a Competency of kind knowledge or skill.
_Avoid_: rating, skill score

**Team Matrix** (pt: matriz da equipe; "matriz de polivalência" in a plant):
A manager's view of current reports against knowledge and skill Competencies and Certifications, with coverage per column and no total per person.
_Avoid_: skills ranking, scorecard (that is recruiting's)

**Reference Person** (pt: pessoa de referência no tema):
A Person who chose to be listed in the directory as someone to ask about a Competency. It is self-declared and carries no level.
_Avoid_: expert, mentor, endorsed

#### Learning

**Learning Item** (pt: treinamento):
Something a person can learn from, in the catalogue: a course, a workshop, a reading with a quiz, practice on the job. Each published version is fixed and is made of ordered activities.
_Avoid_: course for every case, content, module

**Training Session** (pt: turma de treinamento):
One scheduled delivery of a Learning Item version, with its Session Dates, seats, instructors and place.
_Avoid_: turma alone (that is a Crew), class, offering, event

**Session Date** (pt: encontro):
One dated meeting of a Training Session, at which attendance is recorded.
_Avoid_: Meeting (that is a 1:1), lesson

**Learning Assignment** (pt: atribuição de treinamento):
The reason a person should complete a Learning Item, a Learning Path or obtain a Certification, with where it came from and a due date.
_Avoid_: Assignment (that is the unit and Job of a relationship), task, enrolment

**Learning Rule** (pt: regra de atribuição):
A rule that gives a Learning Assignment to everyone who matches a description, and keeps doing so as people come and go.
_Avoid_: audience, cohort, requirement (see Certification Requirement)

**Learning Enrolment** (pt: inscrição):
A person's taking part in one Learning Item version, and in a Training Session when there is one.
_Avoid_: Enrolment (that is a Benefit Plan's), matrícula (that is the Registration Number), registration

**Quiz Attempt** (pt: tentativa de avaliação):
One learner's identified sitting of a quiz activity in a pinned Learning Item version, with the result recorded when submitted. A retry is a separate attempt.

**Activity Result** (pt: resultado da atividade):
Evidence of what one activity proved: for example a learner confirmation, a Document Acceptance or a scored Quiz Attempt.

**Distance-delivery access log** (pt: registro de acesso ao treinamento a distância):
An append-only record of a learner opening an activity, separate from the kernel Access Log. It records access, not time spent or mastery.

**Learning Request** (pt: solicitação de treinamento):
A person's or a manager's request for a training that needs approval, often an external course with a cost.
_Avoid_: purchase request, ticket

**Training Record** (pt: registro de treinamento):
The permanent record that a Person completed a Learning Item: what was taught, the hours, when, where, by whom and with what result. A mistake is corrected by a new record that replaces it.
_Avoid_: completion, transcript, certificate (that is the Document)

**Training Certificate** (pt: certificado de treinamento):
The Document generated from a Training Record or a Training Recognition, with a verification code and the signatures it requires.
_Avoid_: Certification (that is what the person holds), diploma

**Certification** (pt: certificação):
A named proof that a person is trained or qualified for something, which they hold or do not hold on a date. Learning Items grant or renew it. It may be bound to a safety Training Standard.
_Avoid_: credential (a login secret), course, licence for every case, and in Brazil the words capacitação, qualificação, habilitação and autorização as generic terms (each has a legal meaning)

**Certification Holding** (pt: certificação obtida):
The fact that a Person holds a Certification, certified by a Legal Entity, from a date until a date.
_Avoid_: award, badge, Safety Authorization (that is permission to do the work)

**Training Recognition** (pt: aproveitamento de treinamento):
The employer's decision to accept training done earlier or elsewhere towards a Certification, keeping its original dates.
_Avoid_: Recognition (that is thanks between colleagues), validation, equivalence

**Certification Requirement** (pt: exigência de certificação):
The Organization's rule that the people who match a description must hold a Certification by a moment.
_Avoid_: training requirement (that is what the safety area states), mandatory course

**Retraining Trigger** (pt: gatilho de reciclagem):
An event that makes a training due again although the Certification Holding is still in date: a long absence, a change of activity or procedure, an accident.
_Avoid_: suspension, expiry

**Learning Path** (pt: trilha de aprendizagem):
An ordered or free set of Learning Items and Certifications that leads somewhere: a Job, a level, a programme. It can be assigned and grants no Certification by itself.
_Avoid_: trilha alone (a Career Track is "trilha de carreira"), curriculum, programme

**Path Enrolment** (pt: inscrição em trilha):
A person's progress against the published Learning Path version pinned by a Learning Assignment.

**Instructor** (pt: instrutor):
The person who teaches a Training Session and records its attendance, with the qualification that the record keeps. The technical responsible (pt: responsável técnico) answers for the training and signs its certificate.
_Avoid_: trainer for both, facilitator

**Mentoring Programme** (pt: programa de mentoria):
An organised offer of mentoring with an owner, an audience and sign-ups as mentor or mentee.
_Avoid_: community, course

**Mentoring Relationship** (pt: mentoria):
Two Persons, a mentor and a mentee, who agreed to work towards stated goals for a time. Their conversations are a 1:1 Series.
_Avoid_: Buddy (that is onboarding's), coaching, sponsorship

#### Career

**Career Profile** (pt: perfil de carreira):
What a Person states about their own future: Career Interests, Mobility Preferences and an aspiration. It is private until the person shares a part of it.
_Avoid_: Talent Profile (that is recruiting's), profile alone

**Career Interest** (pt: interesse de carreira):
A Job, Job Family, Career Track or direction a Person says they are interested in. One recorded by someone else waits for the person's confirmation.
_Avoid_: application, candidacy, aspiration (the free text)

**Mobility Preferences** (pt: preferências de mobilidade):
What a Person says about relocation, travel, work arrangement, shifts and short-term work.
_Avoid_: availability (that is time off's), restrictions

**Career Link** (pt: ligação entre cargos):
The Organization's statement that people sometimes move from one Job to another, or that a typical next Job should not be shown.
_Avoid_: career path (the whole), Movement, promotion route

**Career Possibility** (pt: possibilidade de carreira):
A Job shown to a person as a direction they could prepare for, with what it expects and where they stand. It is not a vacancy, an offer or a promise.
_Avoid_: next role, recommendation, match

**Internal Opportunity** (pt: oportunidade interna):
A bounded piece of work offered to employees: a project, temporary cover, a rotation, a stretch assignment, shadowing.
_Avoid_: Opening, Posting, vaga (those are recruiting's), gig

**Expression of Interest** (pt: manifestação de interesse):
A person's statement that they want to take part in an Internal Opportunity.
_Avoid_: application, Candidacy

**Opportunity Participation** (pt: participação):
A selected person's taking part in an Internal Opportunity, for a share of their time and a period. It is not an Assignment.
_Avoid_: allocation, secondment, Assignment

**Mobility Eligibility Exception** (pt: exceção de elegibilidade interna):
A recruiter's decision that a person may apply to an internal Posting although they do not meet a published eligibility rule.
_Avoid_: waiver (see Waiver), override

**Promotion Conditions** (pt: condições para promoção):
What the Organization expects before promoting someone to a Job or Job Level. They inform the people who decide and never decide.
_Avoid_: promotion criteria (those are the Pay Plan's), requirements, eligibility

**Promotion Nomination** (pt: indicação para promoção):
A proposal, outside a Compensation Review, that a person be promoted to a Job, with its justification and the state of the Promotion Conditions when it was made.
_Avoid_: promotion request, Successor Nomination

**Career Conversation** (pt: conversa de carreira):
A recorded conversation between a Person and their manager, HR or a mentor about aspirations and next steps. It records intentions and commits nobody.
_Avoid_: Check-in (that is onboarding's), Meeting, review

#### Succession

**Succession Plan** (pt: plano de sucessão):
The plan for who could take over a Position, or a Job in an Organisational Unit, that the Organization considers critical, and why it is critical. It is about the post, never about its holder.
_Avoid_: critical role (a Role is the Host's), key person plan

**Successor Nomination** (pt: indicação de sucessor):
The judgement that an employee could take over the post of a Succession Plan, with their Readiness and a justification. It gives no right and no preference.
_Avoid_: heir, candidate (that is recruiting's), Promotion Nomination

**Readiness** (pt: prontidão):
How soon a nominee could take over, from an ordered list the Organization defines.
_Avoid_: potential (see Potential Rating), score

**Succession Pool** (pt: grupo de sucessão):
A confidential group of people the Organization follows for a kind of future post.
_Avoid_: talent pool (see Pool Membership), high potentials list, programme (a programme people know they are in is a Learning Path or a Mentoring Programme)

**Exit Risk Judgement** (pt: parecer de risco de saída):
A person's dated, reasoned opinion that an employee may leave and what losing them would cost. Nothing computes it, and it lapses unless renewed.
_Avoid_: flight risk score, retention risk (retention is how long data is kept), turnover prediction

**Succession Review** (pt: reunião de sucessão):
A meeting in which Succession Plans and the people in them are discussed. Its outcomes are the records it produces.
_Avoid_: talent review, calibration (that is performance's), review alone

### Shared terms

**Action Plan** (pt: plano de ação):
What someone commits to do about a finding: an owner, actions with owners and dates, Plan Updates and a state, kept by the `action-plans` kernel. Its Origin Kind says where the finding came from and who may see the plan. A safety Action, a Development Plan and a Technical Document are not Action Plans.

**Plan Update** (pt: atualização do plano):
A dated progress entry on an Action Plan. Not a Check-in, which is the onboarding conversation of the journeys area.

**Origin Kind** (pt: origem do plano):
What an area registers so that its findings can have Action Plans: the Permission to manage them, who sees them, their Data Class, what must hold before one is activated and how long it is kept.

**Protocol** (of an anonymous Collection; pt: protocolo de anonimato):
The promise an anonymous Collection is opened under. `survey`: answers are sealed and read only as one Release. `rater_group`: a small group of known raters whose answers are read only pooled, after the Collection closes. Each has its own minimum group size, never below 3.

**Rater Group Cut** (pt: recorte do grupo de avaliadores):
The one way the results of a closed `rater_group` Collection are grouped, chosen by a rule fixed in the engine from answered counts: each Relation alone when every Relation with answers has the minimum, otherwise the Pooled Raters, otherwise nothing. Each group gives exact sums and counts per item. Two cuts of the same answers are never returned.
_Avoid_: breakdown, view (that is a Release's)

**Comment Handle** (pt: identificador do comentário):
The random, opaque reference under which a comment of a `rater_group` Collection is returned. It leads to no Person, carries no time, and comments are listed by it, so never in the order people answered. The opening area redacts a comment by its handle.
_Avoid_: comment id, response id

**Authority** (of a Movement; pt: autoridade da movimentação):
The resolved decision that allows a Movement to be applied without a second approval: its own Approval Case, a Decision Package of a Compensation Review or a Promotion Nomination. One Movement has one Authority, and it covers exactly what was approved.

**Device Capability** (pt: capacidade do dispositivo):
One thing an enrolled Device may do, declared by the area that offers it: take a punch, confirm a reading, show notices. A Device carries only the capabilities it was enrolled with.

**Device Credential** (pt: credencial do dispositivo):
The random secret an enrolled Device presents with every request, shown once at enrolment or rotation and kept only as a hash. It holds no Host Permission. Rotating it stops the old one at once; revoking the Device ends it for good.
_Avoid_: API key, device token, password

**Worker PIN** (pt: PIN do trabalhador):
Six digits a worker types at a kiosk, after their Registration Number or badge, to say who they are. One per Person in the Organization, set at a kiosk from a one-time code HR hands over in person, kept only as a slow hash. It proves that this person presented the PIN at this Device, nothing more; it is never a Host password and is never exported or logged.
_Avoid_: password, passcode, senha (in copy)

**Agenda Family** (pt: família do calendário):
The group an Agenda Item belongs to for the Responsibility Matrix and for replacing a general source by an authoritative one, such as `esocial`, `fgts` or `time_off`.

**Filing Family** (pt: família de eventos):
The group of filing event types that share one "who files" setting: tables, non-periodic, health and safety, periodic.
