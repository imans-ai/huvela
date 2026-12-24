/**
 * The whole demo story on an empty Organization: the reference defaults
 * and every module's seed run through the real demo runner, as the development middleware runs them
 * (the cast answers the people port, the Processing Registry holds every module's declarations).
 * The test proves that
 *
 * - every filled seed runs, each after the seeds it depends on, and a second run changes nothing;
 * - the result holds the foundation's share and each area's part of the shared story;
 * - every table the load wrote is covered by an audit event, or is listed below with the reason
 *   it is written without one, and the evidence chain over those events verifies;
 * - no audit event is dated after the load's "now" (a seed's past goes through `at`).
 *
 * A later module that adds a table to the story either audits its writes or adds the table to
 * `WRITTEN_WITHOUT_OWN_EVENT` with its reason.
 */
import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { moduleDefaults, privacyDeclarations } from '../../server/composition';
import * as schema from '../../server/db/schema';
import { PLAN_VIEW, board } from '../../server/areas/insights';
import { mergePreview, recordStage } from '../../server/areas/people';
import { planCapacityFor } from '../../server/areas/recruiting/ports';
import { hiringCase, journey, offboardingCase } from '../../server/areas/journeys';
import { castPeoplePort } from '../../server/demo/cast-people-port';
import { bindStory } from '../../server/demo/domain/story';
import { type DemoLoadResult, loadDemo } from '../../server/demo/runner';
import { demoSeeds } from '../../server/demo/seeds';
import { story } from '../../server/demo/story';
import { myAccess } from '../../server/kernel/access';
import { verifyEvidenceChain } from '../../server/kernel/audit';
import { deviceCapabilityList } from '../../server/kernel/devices';
import { type Context, createContext, defineQuery } from '../../server/kernel/http';
import { inbox } from '../../server/kernel/inbox';
import { providePeoplePort } from '../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../server/kernel/seeding';
import { LocalDate } from '../../server/kernel/time';
import { PERSONAS } from '../../server/demo';
import { type TestContext, createTestContext, grantFor } from '../support';

/**
 * Tables the load writes with no audit event naming them, and why. Each is either kernel
 * bookkeeping or a row a command writes as part of a business action whose event names its parent.
 */
const WRITTEN_WITHOUT_OWN_EVENT: Readonly<Record<string, string>> = {
  number_series: 'bookkeeping: the counter behind a number the command\'s own event records',
  outbox_event: 'bookkeeping: an event published by a command that recorded its own audit event',
  outbox_delivery: 'bookkeeping: delivery state of an outbox event',
  due_work: 'bookkeeping: timed work scheduled by an audited command',
  audit_event: 'the audit trail itself',
  access_log: 'the access log itself: a read is logged there, never audited (ADR 0011)',
  analytics_query_log: 'the Analytics read and refusal log, not a business record',
  idempotency_key: 'kernel bookkeeping: claims and cached results of commands that keep their own audit trail',
  evidence_chain_entry: 'the evidence chain itself',
  evidence_chain_head: 'the evidence chain itself',
  access_seen_user: 'bookkeeping: the Host Users the access kernel has seen',
  access_profile_version: 'part of the Access Profile whose creation is audited',
  agreement_scope: 'part of the Collective Agreement whose registration is audited',
  approval_step: 'part of the Approval Case whose opening and decisions are audited',
  period_impact: 'raised by the audited Timeline write into a locked period',
  task: 'items of the Task List whose start and completions are audited',
  questionnaire: 'the container of the Questionnaire Version whose publication is audited',
  questionnaire_item: 'a derived index of the published Questionnaire Version',
  response: 'anonymous by design: an event naming it would link the answer to the respondent',
  answer: 'anonymous by design, as its response',
  questionnaire_buffer: 'anonymous by design: a survey\'s sealed answers, deleted when it closes; an event naming a row would link it to the respondent',
  questionnaire_text: 'anonymous by design: a released survey\'s comments, written at close with no key to anything; the close event names the Release',
  notification: 'emitted inside an audited command; not a business record',
  notification_delivery: 'delivery state of a notification',
  notification_batch_event: 'kernel bookkeeping: deduplication keys for events counted in a notification batch',
  import_row: 'rows of the Import Run whose steps are audited',
  org_setting: 'the settings row created on first read, before any change is audited',
  timeclock_journal: 'the Recorder Journal: every row is in the Organization\'s evidence chain (source timeclock.journal); the demo batch audits once per Recorder and names its last sequence',
  people_reporting_edge: 'derived: who managed whom, rebuilt from the audited appointments and Movements, never authoritative',
  people_spine: 'derived: the Population Spine, rebuilt from the audited Timeline writes in their own transaction, never authoritative',
  people_spine_allocation: 'derived: the Cost Allocation projection of the Population Spine, rebuilt with it',
  analytics_data_version: 'bookkeeping: the data version a source\'s owner raises in the audited command that wrote its facts',
  seeding_defaults_ledger: 'kernel bookkeeping of which reference defaults were applied; each default is inserted by its module\'s own audited command',
  payroll_preparer: 'who acted on a run revision, written by the audited run command that names the act',
  payroll_input_fact: 'part of the Input Set whose collection is audited (payroll.payroll_run.refreshed and .submitted name the set)',
  payroll_input_line: 'part of the Input Set whose collection is audited, as its facts',
  pay_adjustment_row: 'the rows a Collective Adjustment plans, part of the adjustment whose planning is audited (pay.collective_adjustment.planned); each revision names its row',
  worktime_day_result: 'derived: Day Results computed from the audited marks, arrangements and rules; the recompute\'s event (worktime.results.recomputed) names the Legal Entity and the count',
  worktime_period_result: 'derived: weekly Period Results computed with the Day Results, under the same recompute event',
  worktime_time_quantity: 'immutable detail of the Time Hand-off revision audited by worktime.handoff.issued',
  worktime_dirty_mark: 'derived recomputation queue, written by audited changes to calculation inputs',
  governance_ethics_reporter: 'the consenting reporter of an Ethics Referral, kept apart: the audited referral command names the referral only, so the audit trail never links a Person to a report',
  document_rendition: 'part of the Document Version whose storage is audited (documents.document.stored names the version): an image\'s display and thumb files, immutable with it',
};

/**
 * Tables the load writes without an audit event although it should: the gap is reported to the
 * owning module, and the entry goes when the gap is closed.
 */
const KNOWN_GAPS: Readonly<Record<string, string>> = {};

const TABLES = Object.values(schema).filter((value): value is PgTable => is(value, PgTable)).map(table => getTableName(table)).sort();

let t: TestContext;
let ctx: Context;
let loaded: DemoLoadResult;
let s: ReturnType<typeof bindStory>;

async function rows<T = Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<T[]> {
  const result = await t.db.execute(query);
  return (result as unknown as { rows: T[] }).rows;
}

/** The Organization's rows of an `huvela` table. */
const tableRows = <T = Record<string, unknown>>(table: string) =>
  rows<T>(sql`select * from ${sql.identifier('huvela')}.${sql.identifier(table)} where organization_id = ${t.organization.id}`);

/** Fingerprint every row so a second load cannot silently update a row in place. */
async function census(): Promise<Record<string, string>> {
  const counts: Record<string, string> = {};
  for (const table of TABLES) {
    const [row] = await rows<{ fingerprint: string }>(sql`
      select md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by r.id), '')) as fingerprint
      from ${sql.identifier('huvela')}.${sql.identifier(table)} as r where organization_id = ${t.organization.id}`);
    counts[table] = row!.fingerprint;
  }
  return counts;
}

/** A persona's own context: their Host User, with the Permissions an ordinary user acts with. */
async function asPersona(code: string, permissions = ['huvela.self.use', 'huvela.approvals.decide', 'huvela.tasks.use']): Promise<Context> {
  const persona = await t.asUser({ id: `demo-persona:${code}`, name: code }, { permissions });
  const host = { session: persona.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  return createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
}

beforeAll(async () => {
  registerProcessingDeclarations(privacyDeclarations);
  // Match the seeding plugin so persona Grants include the capabilities each area declares.
  for (const { module, defaults } of moduleDefaults) registerDefaults(module, defaults);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  loaded = await loadDemo(ctx);
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 1_500_000);

describe('the whole demo story', () => {
  it('keeps one demo offboarding plan with a vacation settlement action and a formalized Hiring Case', async () => {
    const hr = await asPersona('administrator', ['huvela.journeys.view', 'huvela.offboarding.view', 'huvela.hiring.view']);
    const offboardingId = s.id('journeys:offboarding-resignation');
    const planId = s.id('journeys:offboarding-journey-resignation');
    const ending = await offboardingCase(hr, { caseId: offboardingId });
    expect(ending).toMatchObject({ state: 'communicated', journeyId: planId });
    const plan = await journey(hr, { id: planId });
    expect(plan.items.filter(item => item.actionKey === 'time-off.settlement')).toHaveLength(1);
    expect(plan.items.filter(item => item.actionKey === 'payroll.termination_filing')).toHaveLength(1);
    const hiring = await hiringCase(hr, { caseId: s.id('journeys:hiring-developer') });
    expect(hiring).toMatchObject({ state: 'formalized' });
  });
  it('shows a prior closing with waived review and leaves blocked sheets open', async () => {
    const sheets = await tableRows<{ id: string; state: string; statement_version_id: string | null }>('worktime_time_sheet');
    const closed = sheets.filter(sheet => sheet.state === 'closed');
    const waivers = await tableRows<{ sheet_id: string; gate: string }>('worktime_gate_waiver');
    expect(closed.length).toBeGreaterThan(0);
    expect(closed.every(sheet => sheet.statement_version_id !== null && waivers.some(waiver => waiver.sheet_id === sheet.id && waiver.gate === 'manager_review'))).toBe(true);
    expect(sheets.some(sheet => sheet.state === 'open')).toBe(true);
  });

  it('runs every filled seed once, each after the seeds it depends on', () => {
    const filled = demoSeeds.filter(entry => entry.demo !== null);
    const order = loaded.status === 'loaded' ? loaded.modules : [];
    expect([...order].sort()).toEqual(filled.map(entry => entry.module).sort());
    const listed = new Set(filled.map(entry => entry.module));
    for (const entry of filled) {
      for (const dependency of entry.demo!.dependsOn.filter(module => listed.has(module))) {
        expect(order.indexOf(dependency), `${entry.module} runs after ${dependency}`).toBeLessThan(order.indexOf(entry.module));
      }
    }
  });

  it('changes nothing when it runs again', async () => {
    const before = await census();
    expect(await ensureDefaults(ctx)).toEqual([]);
    expect(await loadDemo(ctx)).toEqual({ status: 'already_demo', anchor: s.anchor });
    expect(await census()).toEqual(before);
  });
});

describe('the foundation\'s share of the story', () => {
  it('holds the group\'s Legal Entities, Establishments and Work Locations', async () => {
    expect(await tableRows('legal_entity')).toHaveLength(s.legalEntities.length);
    expect((await tableRows('establishment')).length).toBeGreaterThanOrEqual(s.establishments.length);
    expect((await tableRows('work_location')).length).toBeGreaterThan(0);
  });

  it('links every persona to its Person and gives them Grants, one temporary and one ended', async () => {
    const links = await tableRows<{ host_user_id: string; person_id: string; unlinked_at: string | null }>('person_user_link');
    for (const persona of s.personas) {
      expect(links).toContainEqual(expect.objectContaining({ host_user_id: `demo-persona:${persona.key}`, person_id: persona.personId, unlinked_at: null }));
    }
    // The other demo users of the access settings hold Grants too; the personas' are these. Grants
    // given in Settings only: an area Grant (a review's planner) is the area's record.
    const grants = (await tableRows<{ host_user_id: string; kind: string; ended_at: string | null; issued_by: string | null }>('access_grant'))
      .filter(grant => grant.host_user_id.startsWith('demo-persona:') && grant.issued_by === null);
    // The manager gets their team through the reporting-line rule and a separate scoped Grant
    // from the variable-pay seed for award nominations.
    const granted = PERSONAS.map(code => `demo-persona:${code}`);
    expect(new Set(grants.map(grant => grant.host_user_id))).toEqual(new Set(granted));
    expect(grants.some(grant => grant.kind === 'temporary')).toBe(true);
    expect(grants.some(grant => grant.ended_at !== null)).toBe(true);
  });

  it('holds the personas the records and pay areas need: a payroll approver of the cast and a Host User who is nobody in it', async () => {
    const approver = s.persona('payroll_approver');
    expect(approver.personId).not.toBe(s.persona('payroll_analyst').personId);
    expect(await tableRows('person_user_link')).toContainEqual(expect.objectContaining({ host_user_id: 'demo-persona:payroll_approver', person_id: approver.personId }));
    const processor = s.unlinkedPersona('processor');
    const seen = await tableRows<{ host_user_id: string; name: string; email: string | null }>('access_seen_user');
    expect(seen).toContainEqual(expect.objectContaining({ host_user_id: 'demo-persona:processor', name: processor.name, email: processor.email }));
    const links = await tableRows<{ host_user_id: string }>('person_user_link');
    expect(links.some(link => link.host_user_id === 'demo-persona:processor')).toBe(false);
    const grants = await tableRows<{ host_user_id: string }>('access_grant');
    expect(grants.some(grant => grant.host_user_id === 'demo-persona:processor')).toBe(false);
    // Signed in as themselves, the processor's contact is linked to no Person and holds no Grant.
    const own = await myAccess(await asPersona('processor'), {});
    expect(own).toMatchObject({ userId: 'demo-persona:processor', person: null, grants: [] });
  });

  it('holds Collective Agreements, one confirmed with typed clauses and one left uncertain, and a Company Policy', async () => {
    const decisions = await tableRows<{ state: string; outcome: string; superseded_at: string | null }>('applicability_decision');
    const believed = decisions.filter(decision => decision.superseded_at === null);
    expect(believed).toContainEqual(expect.objectContaining({ state: 'confirmed', outcome: 'applies' }));
    expect(believed).toContainEqual(expect.objectContaining({ outcome: 'uncertain' }));
    const clauses = await tableRows<{ state: string }>('agreement_clause_version');
    expect(clauses.some(clause => clause.state === 'approved')).toBe(true);
    expect((await tableRows('company_policy')).length).toBeGreaterThan(0);
  });

  it('holds a default Approval Route, a variant with a second stage, and a Substitute', async () => {
    const routes = await tableRows<{ variant: string; definition: { stages: unknown[] } }>('approval_route_version');
    expect(routes.some(route => route.variant === 'default')).toBe(true);
    expect(routes.some(route => route.variant !== 'default' && route.definition.stages.length >= 2)).toBe(true);
    expect((await tableRows('approver_substitute')).length).toBeGreaterThanOrEqual(1);
  });

  it('holds a checklist with one instance half done', async () => {
    expect((await tableRows('task_template_version')).length).toBeGreaterThan(0);
    const tasks = await tableRows<{ list_id: string; state: string }>('task');
    const halfDone = tasks.some(task => task.state === 'done' && tasks.some(other => other.list_id === task.list_id && other.state !== 'done'));
    expect(halfDone).toBe(true);
  });

  it('holds Catalog items, official and the Organization\'s own, and two Custom Fields', async () => {
    const items = await tableRows<{ official_code: string | null }>('catalog_item');
    expect(items.some(item => item.official_code !== null)).toBe(true);
    expect(items.some(item => item.official_code === null)).toBe(true);
    const fields = await tableRows<{ effective_dated: boolean; data_class: string }>('custom_field');
    expect(fields.some(field => field.effective_dated)).toBe(true);
    expect(fields.some(field => field.data_class === 'compensation')).toBe(true);
  });

  it('holds a policy Document with pending and completed Acceptances, and an expired document', async () => {
    expect((await tableRows('document_policy')).length).toBeGreaterThan(0);
    const requests = await tableRows<{ state: string }>('acceptance_request');
    expect(requests.some(request => request.state === 'pending')).toBe(true);
    expect((await tableRows('acceptance')).length).toBeGreaterThan(0);
    const documents = await tableRows<{ expires_on: string | null }>('document');
    expect(documents.some(document => document.expires_on !== null && document.expires_on < s.anchor)).toBe(true);
  });

  it('gives every persona Notifications and Inbox items', async () => {
    const notifications = await tableRows<{ recipient_person_id: string | null }>('notification');
    for (const persona of s.personas) {
      expect(notifications.some(notification => notification.recipient_person_id === persona.personId), persona.key).toBe(true);
      const page = await inbox(await asPersona(persona.key), { limit: 100 });
      expect(page.items.length, persona.key).toBeGreaterThan(0);
    }
  });

  it('holds a Period Lock with one unresolved Period Impact', async () => {
    // The payroll demo's approved run takes its own lock; the foundation's is the `periods`
    // owner's.
    expect((await tableRows<{ owner: string }>('period_lock')).filter(lock => lock.owner === 'periods')).toHaveLength(1);
    const impacts = await tableRows<{ owner: string; resolution: string | null }>('period_impact');
    expect(impacts.filter(impact => impact.owner === 'periods' && impact.resolution === null)).toHaveLength(1);
  });

  it('holds a data-subject request in progress and a Legal Hold', async () => {
    const requests = await tableRows<{ state: string }>('data_subject_request');
    expect(requests.some(request => request.state !== 'closed')).toBe(true);
    const holds = await tableRows<{ lifted_at: string | null }>('legal_hold');
    expect(holds.filter(hold => hold.lifted_at === null)).toHaveLength(1);
  });

  // A persona's own read during the load: the HR generalist downloads their occupational health
  // certificate, a sensitive class, through the self rule.
  it('holds access-log entries the load itself produced, under the reader\'s name', async () => {
    const entries = await tableRows<{ actor_id: string; rule: string | null; access: string; data_class: string }>('access_log');
    expect(entries).toContainEqual(expect.objectContaining({
      actor_id: 'demo-persona:hr_generalist',
      rule: 'access.self',
      access: 'download',
      data_class: 'health_occupational',
    }));
  });
});

describe('the people area\'s share of the story', () => {
  it('holds the structure, the Jobs with a Function, and the named relationship cases', async () => {
    expect((await tableRows('org_unit')).length).toBeGreaterThanOrEqual(s.units.length);
    expect((await tableRows('org_job')).length).toBeGreaterThanOrEqual(s.jobs.length);
    expect((await tableRows('org_cost_centre')).length).toBeGreaterThanOrEqual(s.costCentres.length);
    const relationships = await tableRows<{ id: string; kind: string; predecessor_relationship_id: string | null; recognised_service_from: string | null }>('people_relationship');
    const byId = new Map(relationships.map(row => [row.id, row]));
    for (const key of s.cases.twoRelationships) expect(byId.has(s.id(key)), key).toBe(true);
    expect(byId.get(s.id(s.cases.rehire[1]))?.predecessor_relationship_id).toBe(s.id(s.cases.rehire[0]));
    expect(byId.get(s.id(s.cases.groupTransfer[1]))?.recognised_service_from).not.toBeNull();
    expect(byId.get(s.id(s.cases.intern))?.kind).toBe('intern');
    expect(byId.get(s.id(s.cases.contractorWithClassificationReview))?.kind).toBe('contractor');
    for (const key of s.cases.externalWorkers) expect(byId.get(s.id(key))?.kind, key).toBe('external_worker');
    const reviews = await tableRows<{ relationship_id: string }>('people_classification_review');
    expect(reviews.some(review => review.relationship_id === s.id(s.cases.contractorWithClassificationReview))).toBe(true);
  });

  it('holds a pending job change, applied and draft batches, a draft Reorganization and a dotted line', async () => {
    const movements = await tableRows<{ id: string; state: string }>('people_movement');
    expect(movements.find(movement => movement.id === s.id(s.cases.pendingJobChange))?.state).toBe('pending');
    const batches = await tableRows<{ state: string }>('people_movement_batch');
    expect(batches.some(batch => batch.state === 'applied')).toBe(true);
    expect(batches.some(batch => batch.state === 'draft')).toBe(true);
    expect((await tableRows<{ state: string }>('people_reorganization')).some(reorganization => reorganization.state === 'draft')).toBe(true);
    const lines = await tableRows<{ dotted_line_ids: readonly string[] }>('people_reporting_line');
    expect(lines.some(line => line.dotted_line_ids.length > 0)).toBe(true);
  });

  it('holds the personal data cases: a social name, dependants, a submitted change, a residence permit and a Visibility Restriction', async () => {
    const identities = await tableRows<{ subject_id: string; social_name: string | null }>('people_civil_identity');
    expect(identities.some(identity => identity.subject_id === s.person(s.cases.socialName).id && identity.social_name !== null)).toBe(true);
    const parent = s.relationship(s.cases.parentWithDependants).personId;
    expect((await tableRows<{ person_id: string }>('people_dependant')).filter(dependant => dependant.person_id === parent).length).toBeGreaterThanOrEqual(3);
    const requests = await tableRows<{ person_id: string; state: string }>('people_change_request');
    expect(requests.some(request => request.person_id === s.relationship(s.cases.addressChangeSubmitted).personId && request.state === 'submitted')).toBe(true);
    const permits = await tableRows<{ person_id: string }>('people_immigration');
    expect(permits.some(permit => permit.person_id === s.relationship(s.cases.residencePermitExpiring).personId)).toBe(true);
    const restrictions = await tableRows<{ person_id: string }>('people_visibility_restriction');
    expect(restrictions.some(restriction => restriction.person_id === s.relationship(s.cases.visibilityRestriction).personId)).toBe(true);
    expect((await tableRows('people_quota_eligibility')).length).toBeGreaterThan(0);
  });

  it('holds a committed Import Run and a failed one', async () => {
    const runs = await tableRows<{ state: string }>('import_run');
    expect(runs.some(run => run.state === 'committed')).toBe(true);
    expect(runs.some(run => run.state === 'failed')).toBe(true);
  });

  it('leaves the merge candidate pair unmerged, and the former worker inside the operational window', async () => {
    // HR as the administrator persona: their Grant reaches every Legal Entity.
    const administrator = await t.asUser({ id: 'demo-persona:administrator', name: 'administrator' }, { permissions: ['huvela.people.view', 'huvela.people.manage', 'huvela.people.merge'] });
    const hr = createContext({ host: { session: administrator.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock });
    const survivor = s.person(s.cases.mergeCandidates[0]).id;
    const absorbed = s.person(s.cases.mergeCandidates[1]).id;
    const preview = await mergePreview(hr, { survivorId: survivor, absorbedId: absorbed });
    expect(preview.absorbed.personId).toBe(absorbed);
    expect(await tableRows('people_merge')).toEqual([]);
    const former = s.relationship(s.cases.terminated);
    expect(await recordStage(hr, { personId: former.personId })).toMatchObject({ stage: 'ended', lastDay: former.end });
  });

  it('serves every persona\'s Inbox through the people area\'s adapter, without the cast', async () => {
    for (const persona of s.personas) {
      const own = await t.asUser({ id: `demo-persona:${persona.key}`, name: persona.key }, { permissions: ['huvela.self.use', 'huvela.approvals.decide', 'huvela.tasks.use'] });
      const host = { session: own.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
      const page = await inbox(createContext({ host, clock: t.clock }), { limit: 100 });
      expect(page.items.length, persona.key).toBeGreaterThan(0);
    }
  });
});

describe('the application\'s share of the story', () => {
  // These are representative business records, not reference defaults or a check that a seed ran.
  const shares = {
    'governance': 'governance_ethics_referral',
    'org': 'org_unit',
    'people': 'people_relationship',
    'time-off': 'time_off_absence',
    'timeclock': 'timeclock_journal',
    'worktime': 'worktime_time_sheet',
    'pay': 'pay_base',
    'benefits': 'benefits_enrolment',
    'payroll': 'payroll_run',
    'obligations': 'obligations_obligation',
    'compensation': 'compensation_people_budget_line',
    'competencies': 'competencies_competency_version',
    'goals': 'goals_plan',
    'performance': 'performance_review',
    'learning': 'learning_activity_result',
    'career': 'career_promotion_nomination',
    'succession': 'succession_nomination',
    'recruiting': 'recruiting_requisition',
    'journeys': 'journeys_assessment',
    'assets': 'assets_asset',
    'safety': 'safety_occurrence',
    'occupational-health': 'ohealth_exam',
    'issuance': 'issuance_sitting',
    'wellbeing': 'wellbeing_programme',
    'services': 'services_request',
    'climate': 'climate_round',
    'recognition': 'recognition_recognition',
    'assessments': 'assessments_application',
    'intranet': 'intranet_publication',
    'insights': 'insights_pinboard',
  } satisfies Partial<Record<(typeof demoSeeds)[number]['module'], string>>;

  it.each(Object.entries(shares))('leaves %s business records', async (_area, table) => {
    expect(await tableRows(table)).not.toHaveLength(0);
  });

  it('holds historical Climate Rounds and a Round still collecting', async () => {
    const rounds = await tableRows<{ state: string; closes_at: Date }>('climate_round');
    const now = Date.parse(t.clock.now());
    expect(rounds.filter(round => ['closed', 'released', 'insufficient'].includes(round.state) && new Date(round.closes_at).getTime() < now).length).toBeGreaterThanOrEqual(2);
    expect(rounds.some(round => round.state === 'open' && new Date(round.closes_at).getTime() > now)).toBe(true);
  });

  it('calculates twelve historical headcount cells and twelve named projection months from the cast', async () => {
    await grantFor(t, t, { capabilities: ['huvela.insights.view'], dataClasses: ['directory', 'employment'] });
    const lastClosedMonth = LocalDate.addDays(LocalDate.startOfMonth(s.anchor), -1);
    const result = await board(ctx, 'hr', lastClosedMonth);
    const headcount = result.tiles.find(tile => tile.key === 'headcount');
    const cells = headcount?.kind === 'metric' ? headcount.evaluation.cells : [];
    expect(cells).toHaveLength(12);
    expect(cells).toEqual(Array.from({ length: 12 }, () => expect.objectContaining({ state: 'value', value: expect.any(Number) })));
    const executive = await board(ctx, 'executive', s.anchor);
    const recorded = executive.projections.find(item => item.metric === 'people.headcount' && item.method === 'recorded_future');
    expect(recorded?.series[0]?.cells).toHaveLength(12);
    expect(recorded?.series[0]?.cells[0]).toMatchObject({ kind: 'projection', value: expect.any(Number) });
  }, 60_000);

  it('distinguishes no Workforce Bridge plan from a recruiting caller without plan access', async () => {
    const readCapacity = defineQuery('demo.planCapacityContract', planCapacityFor);
    await grantFor(t, t, { capabilities: [PLAN_VIEW], dataClasses: [] });
    const outsider = await asPersona('employee', []);
    const request = {
      legalEntityId: s.legalEntity('legal-entity:taruvel-industria').id,
      unitId: s.unit('unit:technology').id,
      jobId: s.job('job:software-developer').id,
      costCentreId: null,
      fte: '100',
      on: LocalDate.addYears(s.anchor, 2),
    };
    expect(await readCapacity(ctx, request)).toBe('no_plan');
    expect(await readCapacity(outsider, request)).toBe('unavailable');
  });

  it('registers the areas\' device capabilities in the real Devices kernel at composition', () => {
    expect(deviceCapabilityList()).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'intranet.read_confirmation', kinds: ['kiosk'], identifiesWorker: true }),
      expect.objectContaining({ code: 'intranet.notice_screen', kinds: ['notice_screen'], identifiesWorker: false }),
      expect.objectContaining({ code: 'services.self_service', kinds: ['kiosk'], identifiesWorker: true }),
      expect.objectContaining({ code: 'issuance.confirm_receipt', kinds: ['kiosk'], identifiesWorker: true }),
    ]));
  });
});

describe('the audit trail of the load', () => {
  it('covers every table the load wrote, but those listed with their reason', async () => {
    const events = await tableRows<{ subject_id: string; changes: readonly { table: string; id: string }[] }>('audit_event');
    expect(events.length).toBeGreaterThan(0);
    const namedTables = new Set(events.flatMap(event => event.changes.map(change => change.table)));
    const namedRows = new Set(events.flatMap(event => [event.subject_id, ...event.changes.map(change => change.id)]));
    const uncovered: string[] = [];
    for (const table of TABLES) {
      if (namedTables.has(table) || table in WRITTEN_WITHOUT_OWN_EVENT || table in KNOWN_GAPS) continue;
      const ids = (await tableRows<{ id: string }>(table)).map(row => row.id);
      if (ids.length > 0 && !ids.some(id => namedRows.has(id))) uncovered.push(table);
    }
    expect(uncovered).toEqual([]);
  });

  it('chains every audit event, and the evidence chain verifies', async () => {
    const events = await tableRows<{ id: string }>('audit_event');
    const chained = new Set((await tableRows<{ source: string; source_id: string }>('evidence_chain_entry'))
      .filter(entry => entry.source === 'audit.event')
      .map(entry => entry.source_id));
    expect(events.filter(event => !chained.has(event.id))).toEqual([]);
    const verification = await verifyEvidenceChain(ctx, {});
    expect(verification).toMatchObject({ valid: true });
    expect(verification.valid && verification.checked).toBe((await tableRows('evidence_chain_entry')).length);
  });

  it('dates no audit event after the load\'s now: a seed writes only the past, with at()', async () => {
    const [row] = await rows<{ n: number }>(sql`
      select count(*)::int as n from ${sql.identifier('huvela')}.${sql.identifier('audit_event')}
      where organization_id = ${t.organization.id} and occurred_at > ${t.clock.now()}::timestamptz`);
    expect(row?.n).toBe(0);
  });
});
