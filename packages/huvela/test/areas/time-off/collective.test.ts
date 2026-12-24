/**
 * Collective Absences and Blackout Periods through the `time-off` area's entry point. HR drafts a
 * shutdown for a unit, previews each member, submits it to its route and applies it: under the `br`
 * pack members away are excluded, a recent hire takes proportional days with the rest as paid leave
 * and a new acquisition period, a member whose dates collide is rolled back and listed, the
 * Formalities of the whole open, members are notified; it can be cancelled before it starts.
 * Blackout Periods block or warn worker requests, only warn programming and never touch a protected
 * type. Then the shared access cases of the two lists' routes. Not legal advice.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import blackoutsRoute from '../../../server/api/huvela/ui/time-off/blackouts.get';
import collectiveRoute from '../../../server/api/huvela/ui/time-off/collective.get';
import { saveUnit } from '../../../server/areas/org';
import { confirmRelationship, createPerson, draftRelationship } from '../../../server/areas/people';
import {
  applyCollectiveAbsence, awayOn, blackoutCheck, blackoutPeriods, cancelCollectiveAbsence, collectiveAbsence, collectiveAbsences, draftCollectiveAbsence, draftRequest,
  endBlackoutPeriod, giveNotice, reconcile, recordAbsence, saveBlackoutPeriod, submitCollectiveAbsence, vacationOf,
} from '../../../server/areas/time-off';
import type { CollectiveDetail } from '../../../server/areas/time-off';
import { timeOffAbsence } from '../../../server/areas/time-off/absences/schema';
import { timeOffFormality } from '../../../server/areas/time-off/formalities/schema';
import { timeOffRequest } from '../../../server/areas/time-off/requests/schema';
import { approvalCase } from '../../../server/kernel/approvals/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { notification } from '../../../server/kernel/notifications/schema';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { LocalTime } from '../../../server/kernel/time';
import { fictionalCpf } from '../../../server/demo/domain/numbers';
import { describeAccessCases, expectAuditEvent, grantFor } from '../../support';
import { OPENED, placementFacts, placementStructure } from '../people/placement';
import { approver, decideCaseFor } from './changes-world';
import { ANNUAL_LEAVE, MANAGE, VIEW, type Hired, type World, companyPolicy, day, self, settle, world } from './world';

afterEach(() => {
  vi.clearAllMocks();
});

const PROGRAM = 'huvela.time_off.program';
const CONFIGURE = 'huvela.time_off.configure';

async function rejects(act: Promise<unknown>, code: string, rule?: string): Promise<HuvelaError> {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (rule) expect(((error as HuvelaError).details as { rule?: string } | undefined)?.rule ?? (error as HuvelaError).i18nKey).toContain(rule);
  return error as HuvelaError;
}

const period = (from: string, to: string) => ({ startsOn: day(from), endsOn: day(to) });

let w: World;
let approverUser: Awaited<ReturnType<typeof approver>>;
let units = 0;
let people = 0;

/** A unit of its own under the test structure, so that each test's population is its own. */
async function unit(name: string): Promise<Id> {
  units += 1;
  const structure = await placementStructure(w.t);
  return (await saveUnit(w.t.ctx, { name: `${name} ${units}`, parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: OPENED })).id;
}

/** A confirmed relationship placed in `unitId`, its regimes or policies reconciled. */
async function hireIn(unitId: Id, input: { legalEntityId?: Id; start?: string } = {}): Promise<Hired> {
  people += 1;
  const legalEntityId = input.legalEntityId ?? w.brazil;
  const brazilian = legalEntityId === w.brazil;
  const personId = (await createPerson(w.t.ctx, {
    civilIdentity: { legalName: `Cora Brandão ${people}`, givenNames: 'Cora', familyNames: `Brandão ${people}`, birthDate: day('1990-08-21'), nationalities: [brazilian ? 'BR' : 'PT'] },
    ...(brazilian ? { identifiers: [{ scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`time-off-collective-test:${people}`) }] } : {}),
  })).id;
  const structure = await placementStructure(w.t);
  const facts = await placementFacts(w.t, legalEntityId, { assignment: { unitId, jobId: structure.jobId } });
  const drafted = await draftRelationship(w.t.ctx, { personId, legalEntityId, kind: 'employee', start: day(input.start ?? '2024-03-04'), contractTerms: brazilian ? { contractType: 'indefinite', weeklyHours: 44 } : {}, facts });
  if (drafted.findings.length > 0) throw new TypeError(`The test hire has findings: ${JSON.stringify(drafted.findings)}`);
  await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  await settle(w);
  await reconcile(w.t.ctx, { relationshipId: drafted.relationship.id });
  return { id: drafted.relationship.id, personId, legalEntityId };
}

async function detail(id: Id): Promise<CollectiveDetail> {
  return collectiveAbsence(w.t.ctx, { id });
}

/** Drafts, submits and has the approver approve a Collective Absence. */
async function approved(input: Parameters<typeof draftCollectiveAbsence>[1]): Promise<CollectiveDetail> {
  const drafted = await draftCollectiveAbsence(w.t.ctx, input);
  const submitted = await submitCollectiveAbsence(w.t.ctx, { id: drafted.id }, { expectedVersion: drafted.version });
  const caseId = (await detail(submitted.id)).approvalCaseId;
  await decideCaseFor(approverUser, caseId!, 'approved');
  return detail(drafted.id);
}

const lot1 = async (relationshipId: Id) => {
  const view = await vacationOf(w.t.ctx, { relationshipId, lens: 'hr' });
  if (view.status !== 'supported') throw new TypeError('statutory vacation is not computed here');
  return view.lots.find(item => item.sequence === 1);
};

beforeAll(async () => {
  w = await world();
  await grantFor(w.t, w.t, { capabilities: [PROGRAM, CONFIGURE, VIEW, MANAGE] });
  approverUser = await approver(w, 'collective-approver');
});

describe('a Collective Absence under the br pack', () => {
  it('previews each member, goes through its route and applies with the result of each member', async () => {
    const plant = await unit('Fábrica');
    const senior = await hireIn(plant);
    const recent = await hireIn(plant, { start: '2026-10-01' });
    const sick = await hireIn(plant);
    const colliding = await hireIn(plant);
    const returning = await hireIn(plant);
    await recordAbsence(w.t.ctx, { relationshipId: sick.id, typeCode: 'br.sickness', startsOn: day('2027-01-04'), endsOn: day('2027-01-29') });
    // Away today with only an estimated end before the shutdown: already on leave, whatever the dates.
    await recordAbsence(w.t.ctx, { relationshipId: returning.id, typeCode: 'br.sickness', startsOn: day('2026-11-14'), endsOn: day('2026-12-10'), expectedEnd: day('2026-12-10'), expectedEndEstimated: true });
    await recordAbsence(w.t.ctx, { relationshipId: colliding.id, typeCode: 'br.prenatal_appointment', startsOn: day('2027-01-12'), endsOn: day('2027-01-12'), dayPart: 'interval', startTime: LocalTime.parse('09:00'), endTime: LocalTime.parse('11:30') });
    await settle(w);

    const drafted = await expectAuditEvent(w.t, { action: 'time-off.collective.drafted', subject: { kind: 'time_off_collective_absence' } }, () =>
      draftCollectiveAbsence(w.t.ctx, { legalEntityId: w.brazil, scopeKind: 'units', scopeIds: [plant], name: 'Férias coletivas de janeiro', typeCode: 'br.vacation', periods: [period('2027-01-11', '2027-01-20')] }));
    expect(drafted).toMatchObject({ state: 'draft', version: 1 });

    // The preview: nothing is written yet.
    const preview = await detail(drafted.id);
    expect(preview).toMatchObject({ preview: true, recordsOnly: false, issues: [], hiddenMembers: 0, can: { submit: true, apply: false } });
    const byId = new Map(preview.members.map(member => [member.relationshipId, member]));
    expect(byId.get(senior.id)).toMatchObject({ outcome: 'include', proportional: false, paidLeaveDays: 0, days: 10 });
    expect(byId.get(recent.id)).toMatchObject({ outcome: 'include', proportional: true, entitledDays: '7.5', paidLeaveDays: 3 });
    expect(byId.get(recent.id)?.warnings).toContain('huvela.pack.br.time_off.collective.warnings.new_acquisition_period');
    expect(byId.get(sick.id)).toMatchObject({ outcome: 'exclude', reason: 'huvela.pack.br.time_off.collective.exclusions.on_leave' });
    expect(byId.get(returning.id)).toMatchObject({ outcome: 'exclude', reason: 'huvela.pack.br.time_off.collective.exclusions.on_leave' });
    expect(byId.get(colliding.id)).toMatchObject({ outcome: 'include' });
    expect(await awayOn(w.t.ctx, { relationshipIds: [senior.id], from: day('2027-01-01'), to: day('2027-01-31') })).toEqual([]);

    // The route: holders of the HR generalist profile decide, with facts that name no person.
    const submitted = await expectAuditEvent(w.t, { action: 'time-off.collective.submitted' }, () =>
      submitCollectiveAbsence(w.t.ctx, { id: drafted.id }, { expectedVersion: drafted.version }));
    expect(submitted.state).toBe('pending');
    const caseId = (await detail(drafted.id)).approvalCaseId!;
    const [caseRow] = await w.t.db.select().from(approvalCase).where(eq(approvalCase.id, caseId));
    expect(caseRow).toMatchObject({ requestType: 'time-off.collective_absence' });
    expect(caseRow?.facts).toMatchObject({ category: 'vacation', type: 'br.vacation', members: 3, days: 10, periods: 1 });
    await decideCaseFor(approverUser, caseId, 'approved');
    const decided = await detail(drafted.id);
    expect(decided).toMatchObject({ state: 'approved', can: { apply: true } });

    const applied = await expectAuditEvent(w.t, { action: 'time-off.collective.applied' }, () =>
      applyCollectiveAbsence(w.t.ctx, { id: drafted.id }, { expectedVersion: decided.version }));
    expect(applied).toMatchObject({ state: 'applied', included: 2, excluded: 2, failed: 1 });
    await settle(w);

    const after = await detail(drafted.id);
    expect(after.preview).toBe(false);
    const stored = new Map(after.members.map(member => [member.relationshipId, member]));
    expect(stored.get(senior.id)).toMatchObject({ outcome: 'included', paidLeaveDays: 0 });
    expect(stored.get(recent.id)).toMatchObject({ outcome: 'included', proportional: true, paidLeaveDays: 3 });
    expect(stored.get(sick.id)).toMatchObject({ outcome: 'excluded' });
    expect(stored.get(returning.id)).toMatchObject({ outcome: 'excluded' });
    expect(stored.get(colliding.id)?.outcome).toBe('failed');
    expect(stored.get(colliding.id)?.reason).toBeTruthy();

    // One Absence under the type, and the days beyond the proportional ones under paid leave.
    const absences = await w.t.db.select().from(timeOffAbsence).where(and(eq(timeOffAbsence.relationshipId, recent.id), eq(timeOffAbsence.origin, 'collective')));
    expect(absences.map(row => [row.typeCode, row.startsOn, row.endsOn]).sort()).toEqual([['br.paid_leave', '2027-01-18', '2027-01-20'], ['br.vacation', '2027-01-11', '2027-01-17']]);
    // The colliding member was rolled back: only their appointment is there.
    expect(await w.t.db.select().from(timeOffAbsence).where(and(eq(timeOffAbsence.relationshipId, colliding.id), eq(timeOffAbsence.origin, 'collective')))).toEqual([]);

    // Art. 140: the recent hire's period closes the day before, with its proportional days drawn on.
    expect(await lot1(recent.id)).toMatchObject({ earnTo: '2027-01-10', state: 'vested', earned: 7.5 });

    // The communications are Formalities of the whole, 15 days before the start.
    expect(after.formalities.map(item => [item.code, item.dueOn, item.state]).sort()).toEqual([
      ['collective_authority_notice', '2026-12-27', 'open'],
      ['collective_posting', '2026-12-27', 'open'],
      ['collective_union_notice', '2026-12-27', 'open'],
    ]);

    // Members are told, never asked; the event carries references and dates only.
    const notices = await w.t.db.select().from(notification).where(eq(notification.type, 'time-off.collective_absence_applied'));
    expect(notices.map(row => row.recipientPersonId).sort()).toEqual([senior.personId, recent.personId].sort());
    const [event] = await w.t.db.select().from(outboxEvent).where(eq(outboxEvent.type, 'time-off.collective.applied.v1'));
    expect(event?.data).toMatchObject({ collectiveAbsenceId: drafted.id, startsOn: '2027-01-11', endsOn: '2027-01-20' });

    // Applying again writes nobody twice.
    expect(await applyCollectiveAbsence(w.t.ctx, { id: drafted.id }, { expectedVersion: after.version })).toMatchObject({ included: 0, excluded: 0, failed: 0 });
    expect(await w.t.db.select().from(timeOffAbsence).where(and(eq(timeOffAbsence.relationshipId, senior.id), eq(timeOffAbsence.origin, 'collective')))).toHaveLength(1);
  });

  it('is cancelled before it starts: the Absences go, the days return, the Formalities no longer apply', async () => {
    const plant = await unit('Linha');
    const recent = await hireIn(plant, { start: '2026-10-01' });
    const ready = await approved({ legalEntityId: w.brazil, scopeKind: 'units', scopeIds: [plant], name: 'Parada da linha', typeCode: 'br.vacation', periods: [period('2027-02-01', '2027-02-10')] });
    const applied = await applyCollectiveAbsence(w.t.ctx, { id: ready.id }, { expectedVersion: ready.version });
    expect(applied.included).toBe(1);
    expect((await lot1(recent.id))?.state).toBe('vested');

    await rejects(cancelCollectiveAbsence(w.t.ctx, { id: ready.id, reason: ' ' }, { expectedVersion: applied.version }), 'invalid_input', 'reason_required');
    const cancelled = await expectAuditEvent(w.t, { action: 'time-off.collective.cancelled' }, () =>
      cancelCollectiveAbsence(w.t.ctx, { id: ready.id, reason: 'A manutenção foi adiada.' }, { expectedVersion: applied.version }));
    expect(cancelled.state).toBe('cancelled');
    await settle(w);
    expect(await awayOn(w.t.ctx, { relationshipIds: [recent.id], from: day('2027-01-01'), to: day('2027-03-31') })).toEqual([]);
    // The acquisition period is in course again.
    expect((await lot1(recent.id))?.state).toBe('accruing');
    const steps = await w.t.db.select().from(timeOffFormality).where(eq(timeOffFormality.collectiveAbsenceId, ready.id));
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every(step => step.state === 'not_applicable')).toBe(true);
    await rejects(cancelCollectiveAbsence(w.t.ctx, { id: ready.id, reason: 'De novo.' }, { expectedVersion: cancelled.version }), 'domain_rule_violated', 'already_cancelled');
  });

  it('refuses what the drafting rules and the pack refuse, with typed errors', async () => {
    const plant = await unit('Armazém');
    await hireIn(plant);
    const base = { legalEntityId: w.brazil, scopeKind: 'units' as const, scopeIds: [plant], name: 'Parada', typeCode: 'br.vacation' };
    await rejects(draftCollectiveAbsence(w.t.ctx, { ...base, periods: [] }), 'invalid_input', 'periods_required');
    await rejects(draftCollectiveAbsence(w.t.ctx, { ...base, periods: [period('2027-03-01', '2027-03-12'), period('2027-03-10', '2027-03-20')] }), 'invalid_input', 'periods_overlap');
    await rejects(draftCollectiveAbsence(w.t.ctx, { ...base, periods: [period('2027-03-12', '2027-03-01')] }), 'invalid_input', 'ends_before_start');
    await rejects(draftCollectiveAbsence(w.t.ctx, { ...base, scopeIds: [], periods: [period('2027-03-01', '2027-03-12')] }), 'invalid_input', 'scope_required');
    await rejects(draftCollectiveAbsence(w.t.ctx, { ...base, typeCode: 'br.sickness', periods: [period('2027-03-01', '2027-03-12')] }), 'invalid_input', 'type_not_collective');

    // A period shorter than ten days is an error of the pack's review: it cannot be sent.
    const short = await draftCollectiveAbsence(w.t.ctx, { ...base, periods: [period('2027-03-01', '2027-03-05')] });
    expect((await detail(short.id)).issues).toEqual([expect.objectContaining({ code: 'period_too_short', level: 'error' })]);
    expect((await detail(short.id)).can.submit).toBe(false);
    const refused = await rejects(submitCollectiveAbsence(w.t.ctx, { id: short.id }, { expectedVersion: short.version }), 'domain_rule_violated', 'review_errors');
    expect((refused.details as { checks: { code: string }[] }).checks.map(check => check.code)).toEqual(['period_too_short']);

    // Editing needs the version it was read at; an unapproved one cannot be applied.
    const changed = await draftCollectiveAbsence(w.t.ctx, { ...base, id: short.id, periods: [period('2027-03-01', '2027-03-10')] }, { expectedVersion: short.version });
    await rejects(submitCollectiveAbsence(w.t.ctx, { id: short.id }, { expectedVersion: short.version }), 'version_conflict');
    await rejects(applyCollectiveAbsence(w.t.ctx, { id: short.id }, { expectedVersion: changed.version }), 'domain_rule_violated', 'not_approved');

    // At most two collective periods a year in the Legal Entity, counting those already approved.
    await approved({ ...base, name: 'Primeira', periods: [period('2027-05-03', '2027-05-12')] });
    await approved({ ...base, name: 'Segunda', periods: [period('2027-07-05', '2027-07-14')] });
    const third = await draftCollectiveAbsence(w.t.ctx, { ...base, name: 'Terceira', periods: [period('2027-09-06', '2027-09-15')] });
    await rejects(submitCollectiveAbsence(w.t.ctx, { id: third.id }, { expectedVersion: third.version }), 'domain_rule_violated', 'review_errors');
  });

  it('is a plain shutdown where the Country Pack offers no review', async () => {
    await companyPolicy(w);
    const office = await unit('Escritório');
    const member = await hireIn(office, { legalEntityId: w.lisbon, start: '2024-01-02' });
    const drafted = await draftCollectiveAbsence(w.t.ctx, { legalEntityId: w.lisbon, scopeKind: 'units', scopeIds: [office], name: 'Encerramento de Natal', typeCode: ANNUAL_LEAVE, periods: [period('2026-12-24', '2026-12-31')] });
    const read = await detail(drafted.id);
    expect(read).toMatchObject({ recordsOnly: true, issues: [] });
    expect(read.members).toEqual([expect.objectContaining({ relationshipId: member.id, outcome: 'include', paidLeaveDays: 0 })]);
    expect((await collectiveAbsences(w.t.ctx, { legalEntityId: w.lisbon })).items.map(item => item.id)).toContain(drafted.id);
  });
});

describe('Blackout Periods', () => {
  it('block a worker request, only warn employer programming, and never touch a protected type or a recording', async () => {
    await companyPolicy(w);
    const sales = await unit('Vendas');
    const worker = await hireIn(sales, { legalEntityId: w.lisbon, start: '2024-01-02' });
    const user = await self(w, worker, 'blackout-worker');
    const saved = await expectAuditEvent(w.t, { action: 'time-off.blackout.created', subject: { kind: 'time_off_blackout_period' } }, () =>
      saveBlackoutPeriod(w.t.ctx, { legalEntityId: w.lisbon, scopeKind: 'unit', scopeId: sales, name: 'Fecho do trimestre', startsOn: day('2026-12-14'), endsOn: day('2026-12-31'), effect: 'block' }));
    expect(saved).toMatchObject({ effect: 'block', active: true, scopeName: expect.stringContaining('Vendas'), exceptions: [] });

    const days = [{ startsOn: day('2026-12-21'), endsOn: day('2026-12-23'), dayPart: 'full' as const }];
    await rejects(draftRequest(user.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days, submit: true }), 'domain_rule_violated', 'blackout_blocks');
    const check = { relationshipId: worker.id, typeCode: ANNUAL_LEAVE, category: 'vacation', protected: false, periods: [period('2026-12-21', '2026-12-23')] };
    expect(await blackoutCheck(w.t.ctx, { ...check, origin: 'request' })).toMatchObject({ effect: 'block', matches: [{ id: saved.id }] });
    expect((await blackoutCheck(w.t.ctx, { ...check, origin: 'programming' })).effect).toBe('warn');
    expect((await blackoutCheck(w.t.ctx, { ...check, origin: 'recording' })).effect).toBe('none');
    expect((await blackoutCheck(w.t.ctx, { ...check, typeCode: 'generic.bereavement', category: 'bereavement', protected: true, origin: 'request' })).effect).toBe('none');
    // A protected type is given as a notice, which no Blackout Period refuses.
    await expect(giveNotice(user.ctx, { absenceTypeCode: 'generic.bereavement', periods: days })).resolves.toMatchObject({ state: 'approved' });
    // Outside its dates, or outside its scope, nothing applies.
    expect((await blackoutCheck(w.t.ctx, { ...check, periods: [period('2027-01-04', '2027-01-06')], origin: 'request' })).effect).toBe('none');
    const elsewhere = await hireIn(await unit('Finanças'), { legalEntityId: w.lisbon, start: '2024-01-02' });
    expect((await blackoutCheck(w.t.ctx, { ...check, relationshipId: elsewhere.id, origin: 'request' })).effect).toBe('none');

    // A warning lets the request through, with the route fact.
    const warned = await saveBlackoutPeriod(w.t.ctx, { id: saved.id, legalEntityId: w.lisbon, scopeKind: 'unit', scopeId: sales, name: 'Fecho do trimestre', startsOn: day('2026-12-14'), endsOn: day('2026-12-31'), effect: 'warn' }, { expectedVersion: saved.version });
    const sent = await draftRequest(user.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: [{ startsOn: day('2026-12-28'), endsOn: day('2026-12-29'), dayPart: 'full' }], submit: true });
    const [request] = await w.t.db.select().from(timeOffRequest).where(eq(timeOffRequest.id, sent.id));
    const [caseRow] = await w.t.db.select().from(approvalCase).where(eq(approvalCase.id, request!.approvalCaseId!));
    expect(caseRow?.facts).toMatchObject({ crosses_blackout: true });

    // A named exception is never touched; an ended Blackout Period applies to nothing.
    const excepted = await saveBlackoutPeriod(w.t.ctx, { id: saved.id, legalEntityId: w.lisbon, scopeKind: 'unit', scopeId: sales, name: 'Fecho do trimestre', startsOn: day('2026-12-14'), endsOn: day('2026-12-31'), effect: 'block', exceptions: [worker.id] }, { expectedVersion: warned.version });
    expect(excepted.exceptions).toEqual([{ relationshipId: worker.id, personName: expect.any(String) }]);
    expect((await blackoutCheck(w.t.ctx, { ...check, origin: 'request' })).effect).toBe('none');
    await rejects(endBlackoutPeriod(w.t.ctx, { id: saved.id }, { expectedVersion: warned.version }), 'version_conflict');
    await expectAuditEvent(w.t, { action: 'time-off.blackout.ended' }, () => endBlackoutPeriod(w.t.ctx, { id: saved.id }, { expectedVersion: excepted.version }));
    expect((await blackoutPeriods(w.t.ctx, { legalEntityId: w.lisbon })).items.map(item => item.id)).not.toContain(saved.id);
    expect((await blackoutPeriods(w.t.ctx, { legalEntityId: w.lisbon, includeEnded: true })).items.map(item => item.id)).toContain(saved.id);
  });

  it('refuses a scope outside its Legal Entity and dates that end before they start', async () => {
    const base = { legalEntityId: w.lisbon, scopeKind: 'legal_entity' as const, name: 'Inventário', effect: 'warn' as const };
    await rejects(saveBlackoutPeriod(w.t.ctx, { ...base, startsOn: day('2027-01-10'), endsOn: day('2027-01-02') }), 'invalid_input', 'ends_before_start');
    await rejects(saveBlackoutPeriod(w.t.ctx, { ...base, scopeId: w.brazil, startsOn: day('2027-01-02'), endsOn: day('2027-01-10') }), 'invalid_input', 'scope_outside_entity');
    await expect(saveBlackoutPeriod(w.t.ctx, { ...base, startsOn: day('2027-01-02'), endsOn: day('2027-01-10') })).resolves.toMatchObject({ scopeId: w.lisbon });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/collective',
  route: collectiveRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response.body).toEqual({ items: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/blackouts',
  route: blackoutsRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response.body).toEqual({ items: [] }),
});
