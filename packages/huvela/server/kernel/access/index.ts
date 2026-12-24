/**
 * Server entry point of the `access` kernel module: the one module that decides every read and
 * write of personal data (ADR 0008, ADR 0014 item 7).
 *
 * The module's only public surface (ADR 0010). An area's entry point asks one of three things and
 * never decides access itself:
 *
 * - `readWithAccess(ctx, { capability, subjectKind, subject, tables, query })`: the area writes its
 *   query with the given `where` and `select`; it gets back rows of the actor's population with the
 *   fields of classes the actor may not read removed, and the access log written. Options:
 *   `purpose: 'export'` (one Grant must cover every class of every row), `selfOnly` (only the
 *   subject reads it), `reason` / `requireReason`.
 * - `population(ctx, { capability, subject })`: the predicate alone, for counts and existence.
 * - `authorize(ctx, { capability, subject, classes })`: before a write about one subject.
 *
 * A subject is named by columns (`person`, and `relationship` with `legalEntity` when the row is
 * about one Employment Relationship).
 *
 * **Actor Stage (ADR 0081).** The access context carries the `stage` of a linked actor, computed
 * from their Person's relationships: `pre_hire` while none has started, `former` once all have
 * ended, `worker` otherwise (`null` for an actor linked to no Person). Under `pre_hire` and
 * `former`, `readWithAccess` and `authorize` refuse every capability its owner did not open for
 * that stage with `no_access`, rule `access.stage`, and `population` answers `false`. A capability
 * is open to workers only unless its registration says `stages: ['worker', 'former']` (or
 * `pre_hire`); `huvela.self.use` is open to former workers, `huvela.team.use` to workers only.
 *
 * **Derived rules.** A module says how far the self and reporting-line rules
 * reach for a capability with `registerCapability(code, { owner, self, manager })`, called from its
 * registration at boot, only for codes it owns: Permissions its own Manifest fragment declares,
 * named `huvela.<its resource>.<action>` (`huvela.time_off.request` from `time-off`). `owner` is the
 * module's folder, written as a string literal at the call. `huvela.self.use` and `huvela.team.use`,
 * the Permissions that open For me and My team, are this module's, registered here with fixed rules
 * (`SHARED_CAPABILITIES`): an area that needs a self or manager write registers a code of its own
 * and its pages and routes ask for it. A shared code from another owner, a code another module
 * registered and other rules for a registered code throw at boot; the boot test checks the rest.
 *
 * **Involvement Rules, released classes, no self read, Grant scopes (ADR 0174).**
 *
 * - `registerInvolvementRule({ id, subjectKind, roles, capabilities, members })`, from the owner's
 *   composition file: a third derived rule, reached by a read that names the rule's subject kind
 *   and gives the `record` subject column (`readWithAccess`, and `population` with `subjectKind`).
 *   `members(ctx, actorPersonId)` is SQL of the actor's memberships (record id, role, first day,
 *   first day after), composed into the population query; the module applies role and dates as of
 *   the access day. Each role is a candidate of its own, with that role's classes; a row read
 *   under one carries `accessInvolvement: { rule, role }` (besides `allowedBy`, below) and the
 *   access log names the rule's id. Reads only: no write is authorised by it. Its
 *   capabilities are codes the owner registered with `registerCapability` first; shared and
 *   Grant-only codes are refused at boot.
 * - `registerCapability(code, { …, release: { self?, manager? } })` releases classes of
 *   `RELEASABLE_CLASSES` (`performance`, `development`) on the self and reporting-line rules for that
 *   capability; `talent` never.
 * - On a row about the actor's own Person, no rule but the self rule reads `NO_SELF_READ_CLASSES`
 *   (`performance`, `talent`, `compensation_planning`): a Grant over everyone does not open one's
 *   own review.
 * - `scopesOf(ctx, { capability })`: the Legal Entities and units (with descendants today) of each
 *   of the actor's Grants giving the capability, and `where({ legalEntity, unit })` over a record's
 *   own columns, for records that are not about a Person. Grants only. The unit tree is read
 *   through `registerUnitTree`, served by `org` from the composition root.
 *
 * **What allowed each row.** Every row `readWithAccess` returns carries
 * `allowedBy: { rule, id? }`: `self`, `reporting_line`, `involvement` (with the Involvement Rule's
 * id), `grant` or `break_glass` (with the Grant's id), so that an area narrows what it shows by the
 * path (performance limits a break-glass read to Result Summaries). It is the one rule the row was
 * read under and whose classes decided its fields: the rule keeping the most fields, and on a tie
 * the narrowest, in this order: self, reporting line, Involvement Rules (by id, then role), standard
 * and temporary Grants (by id), break-glass Grants (by id). The property is not enumerable, so a
 * view built by spreading the row does not send a Grant id to a client. Break-glass never carries
 * `talent` nor its codes `huvela.talent.read` and `huvela.talent.manage`; opening one over a profile
 * that holds any of what break-glass never carries records `access.break_glass.narrowed` beside
 * `access.break_glass.opened`.
 *
 * **Grants issued by an area command (ADR 0061).**
 *
 * - `registerPopulationKind({ code, members(ctx, ref) })`, from the owner's composition file: a
 *   population a Grant may name besides Legal Entities and units (`compensation.review_assignment`).
 *   `members` is SQL of two columns, Person id and relationship id (null: every one of the
 *   Person's), composed into the population predicate as the built kinds are, read as of the
 *   moment of the read. A second registration of a code is refused at boot.
 * - `issueAreaGrant(ctx, { holder, profile, population: { kind, ref }, resource: { kind, id },
 *   legalEntityId?, validFrom, validTo?, reason })` → `{ grantId }`, inside the caller's command:
 *   a Grant of one of the area's own reference profiles over a kind the area registered, bound to
 *   one of its records, given by the command's operator (a job's included). Idempotent.
 *   `reissueAreaGrant(ctx, { grantId, holder?, population?, legalEntityId?, validTo?, reason })` on
 *   a reassignment; `endAreaGrants(ctx, { resource, reason })` when the record closes and
 *   `endAreaGrant(ctx, { grantId, reason })`, both idempotent.
 * - A read whose rows belong to such records names them (`subject.resource: { kind, column }`, and
 *   `resource: { kind, id }` on a write's subject): a Grant bound to one record reaches that
 *   record's rows only, never another record of the same kind. The self-exclusion holds: no Grant
 *   reads the holder's own `compensation_planning` or writes about the holder.
 * - `GrantView` shows `issuedBy: { area, resource } | null` and `populationKind`; an administrator
 *   may end an area Grant in Settings like any other, and `grantEnded` then names the area and the
 *   record so that the area learns it. An area Grant gives no `scopesOf` scope, covers no Standard
 *   Scope and does not make its holder a `profileHolders` holder.
 *
 * **Reach sources (ADR 0071).** Subject columns may name the row's own unit
 * (`unit`) and its source (`via`, a code `<module folder>.<snake_case>` such as
 * `recruiting.candidacy`); the people area's Person reach gives both on every row (`people.person`
 * for its own rows, `PEOPLE_REACH_VIA`).
 *
 * - `registerCapability(code, { …, travelsVia: ['recruiting.candidacy'] })`: a read or write whose
 *   subject names its source reaches, under every rule, only rows of the sources the code lists. A
 *   code that names none travels through `people.person` only (`DEFAULT_TRAVELS_VIA`), so it
 *   reaches exactly what it reached before. A subject without a `via` (an area's own table) is not
 *   filtered by source.
 * - A Grant over units reaches a row whose own unit is one of them or under them today, as well
 *   as a row whose relationship is placed there. `authorize` takes the same two facts on its
 *   subject (`unitId`, `via`).
 *
 * **Reference Access Profiles of other modules.** An area never edits `DEFAULT_PROFILES`. It ships
 * a new profile with `defineReferenceProfile({ key: '<module>.<snake_case>', labelKey, version,
 * capabilities, dataClasses })` and adds its codes to an existing one (`employee`, `manager`,
 * `administrator`, or another module's earlier in boot order) with `extendReferenceProfile({
 * profile, version, capabilities, dataClasses? })`, both as items of `defineDefaults` in its own
 * seeded `defaults.ts`. They are versioned like every reference default: raise `version` to add
 * more; a version only adds, as a new profile version, and never removes.
 *
 * Hidden: the whole action × population × Data Class rule; self and manager classes; Person-level
 * and relationship-level classes; authority as of today through the people port's predicate
 * builders (a former manager keeps nothing); Grants never combined; partition by Legal Entity with a
 * justification for a Grant that spans entities; break-glass limits; no write about oneself through
 * a Grant; no granting or linking oneself by any path but break-glass, the first claim and the demo
 * switcher; the sensitive classes' own Permissions (so being Host owner exposes nothing by itself).
 *
 * **Designated Reviewers (ADR 0152).** A Grant may carry constraints, declared by its profile
 * (`constraints` on `createProfile`, `createProfileVersion` and `defineReferenceProfile`; every
 * Grant of the profile takes them) or by `grantAccess` (that Grant only): `maxDuration: { months }`
 * (at most twelve; a Grant without an end or longer is refused), `excludeOwnLine` (the holder's
 * Person and reporting line are left out of its population) and `requiresAcceptance: { policy }`
 * (it gives nothing until the holder's Person accepted the version in force of that Policy
 * Document; a profile may leave the policy to each Grant). `DESIGNATED_REVIEWER` is the three
 * together. The Acceptance is read through `registerGrantAcceptance`, served from the composition
 * root. The expiry of a Grant with a maximum duration is warned
 * (`access.designatedReviewerExpiring`, then the event `grantExpiryWarned`); ending it early
 * cancels the warning. Every read returning `health_clinical` under the Grant of a holder without a
 * clinical profile (`CLINICAL_PROFILES`) is counted; `clinicalOpens(ctx, { from?, until? })` gives
 * the privacy officer the count per holder. The self rule reaches the actor's own
 * `health_clinical`, with its class Permission as every sensitive class; the reporting line never
 * does.
 *
 * **Aggregates (ADR 0161), for the `analytics` kernel.** A profile version (and so each of its
 * Grants) may carry `aggregateEntitlements`: capabilities that open a Metric as aggregates over the
 * Grant's population and never a row (`readWithAccess` and `population` ignore them).
 * `readAggregate(ctx, { capability, entitlement?, classes, subject, subjectKind, scope?, query })`
 * runs the caller's aggregate query either over the rules that carry every class row-level or under
 * one Grant carrying the entitlement, never the two together, and logs it as `aggregate`.
 * `covers(ctx, { capability, scope, classes, entitlement? })` says whether one Grant holds a whole
 * Standard Scope for them (opening a stored result). `accessSignature(ctx)` is a hash of what the
 * actor may see, which changes only when a Grant, a known Host Permission or a derived rule's
 * result does. `managerExitPredicate(ctx, { managerRelationshipId, window, column })` is the named
 * exception to "authority as of today" for the manager lens's leavers, a condition for counts
 * served by the people area through `registerManagerExits` (`unsupported` until it does); only
 * `analytics` calls it. Break-glass never carries an Aggregate Entitlement, an
 * `huvela.insights.aggregate_*` code or `huvela.insights.diversity_view`.
 *
 * Also: the access context (`accessContext`, `linkedPersonOf`); `endGrantsOf(ctx, { userId,
 * reason })`, which ends every Grant of one Host User inside the caller's command; the Settings commands and queries
 * (profiles and versions, Grants, break-glass, the first administrator claim, links, seen users);
 * the events `grantCreated`, `grantEnded`, `breakGlassOpened`; the demo persona switcher; for the
 * notifications module, `linkedUserOf` (a Person's Host User) and `breakGlassReview` (who reviews it);
 * for the approvals module, `profileHolders` (who holds a profile over a set of subjects now); for
 * the documents module's policy follow-up, `linkedUsersOf` (which Persons can sign in at all); for
 * the people area's Access tab, `grantsOver` (the Grants in force reaching some subjects).
 *
 * **The Settings screens.** `capabilityCatalogue` gives every capability code the module knows,
 * with its owner and what it needs (a read capability, Data Classes: declared with
 * `registerCapability`'s `needs`, or known from the class Permissions), and the default profiles at
 * their current versions as presets; the client joins it with the Manifest's labels and groups. A
 * customer's profile has a name and a description, changed with its next version, and is duplicated
 * (`duplicateProfile`) or retired (`retireProfile`: no new Grant, no new version, refused while a
 * Grant of it is in force or scheduled). `searchGrants` pages the Grants by holder or profile,
 * state, profile, kind and a Legal Entity the population reaches; `getGrant` adds who gave a Grant
 * and when, and the names of its Legal Entities.
 */
export type { DataClass } from '../../db/schema/columns';
export { accessContext, activeProfileKeys, linkedPersonOf } from './context';
export type { AccessContext } from './context';
export { authorize, population, readWithAccess } from './population';
export type { AccessColumns, AccessDecision, AccessRead, InvolvementReading, PopulationRequest, ProjectedRow, SubjectColumns, WriteRequest } from './population';
export { involvementRegistrations, registerInvolvementRule } from './involvement';
export type { InvolvementRegistration, InvolvementRule } from './involvement';
export { scopesOf, structuralGrantHolders } from './scopes';
export type { GrantScope, GrantScopes, ScopeColumns } from './scopes';
export { registerUnitTree } from './units';
export { populationKindRegistrations, registerPopulationKind } from './population-kinds';
export type { PopulationKind } from './population-kinds';
export { endAreaGrant, endAreaGrants, issueAreaGrant, reissueAreaGrant } from './area-grants';
export type { AreaGrantChange, AreaGrantHolder, AreaGrantInput, AreaResource } from './area-grants';
export type { UnitTreePort } from './units';
export { accessSignature, covers, readAggregate } from './aggregate';
export type { AccessScope, AggregateBasis, AggregateRead, AggregateResult, CoverRequest } from './aggregate';
export { managerExitPredicate, registerManagerExits } from './exits';
export type { ExitWindow, ManagerExitsPort } from './exits';
export { DEFAULT_TRAVELS_VIA, PEOPLE_REACH_VIA, SHARED_CAPABILITIES, capabilityRegistrations, registerCapability } from './capabilities';
export type { CapabilityNeeds, CapabilityRegistration } from './capabilities';
export { capabilityCatalogue } from './catalogue';
export type { CapabilityCatalogue, CataloguePreset, CatalogueCapability } from './catalogue';
export { ACTOR_STAGES } from './domain/stage';
export type { ActorStage } from './domain/stage';
export { defineReferenceProfile, extendReferenceProfile } from './reference';
export type { ProfileContent } from './reference';
export {
  BREAK_GLASS_EXCLUDED, BREAK_GLASS_EXCLUDED_CAPABILITIES, CLINICAL_PROFILES, GRANT_ONLY_CAPABILITIES, MANAGER_CLASSES, NO_SELF_READ_CLASSES, PERSON_LEVEL_CLASSES, RELEASABLE_CLASSES,
  REPORTING_LINE_RULE, ROW_RULES, SELF_CLASSES, SELF_RULE, classPermission,
} from './domain/rules';
export { DESIGNATED_REVIEWER, EXPIRY_WARNING_DAYS, MAX_DURATION_MONTHS } from './domain/constraints';
export type { GrantConstraints, MaxDuration, ProfileConstraints } from './domain/constraints';
export { registerGrantAcceptance } from './acceptance';
export type { GrantAcceptancePort } from './acceptance';
export { clinicalOpens } from './clinical';
export type { ClinicalOpens, ClinicalOpensHolder } from './clinical';
export { designatedReviewerExpiring } from './work';
export type { AccessAction, AllowedBy, DerivedReach, ReadPurpose, ReleasableClass, ReleasedClasses, RowAllowedBy, RowRule } from './domain/rules';
export { DEFAULT_PROFILES } from './domain/profiles';
export { GRANT_KINDS } from './schema';
export type { GrantKind, PopulationRef } from './schema';
export { PROFILE_STATES, createProfile, createProfileVersion, duplicateProfile, getProfile, listProfiles, retireProfile } from './profiles';
export type { ProfileDetail, ProfileInput, ProfileState, ProfileVersionView, ProfileView } from './profiles';
export {
  BREAK_GLASS_HOURS, GRANT_PAGE_SIZE, GRANT_STATES, claimAdministrator, endGrant, endGrantsOf, getGrant, grantAccess, listGrants, openBreakGlass, searchGrants,
} from './grants';
export type { GrantDetail, GrantFilter, GrantInput, GrantIssuer, GrantPage, GrantSearch, GrantState, GrantView } from './grants';
export { linkPerson, listLinks, listSeenUsers, searchUsers, seenUserNames, unlinkPerson } from './links';
export type { LinkView, SeenUserView, UserSearch } from './links';
export { myAccess, searchPeople } from './status';
export type { MyAccess } from './status';
export { PERSONA_USER_PREFIX, demoPersonaPermissions, ensureDefaultPersona, leavePersona, personaChoices, registerPersonaPermissionCeiling, selectedDemoPersonaUser, switchPersona } from './persona';
export type { PersonaChoice } from './persona';
export { breakGlassOpened, grantCreated, grantEnded, grantExpiryWarned, personUserLinked } from './events';
export { BREAK_GLASS_REVIEWER_PROFILES, breakGlassReview, linkedUserOf, linkedUsersOf } from './notices';
export type { BreakGlassReview } from './notices';
export { grantsOver, profileHolders } from './holders';
export type { GrantOver, HolderSubject, ProfileHolder } from './holders';
export { registerAccess } from './registration';
export * as accessInputs from './inputs';
