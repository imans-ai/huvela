/**
 * Operation group `base` of the `pay` area through its entry point (ADR 0051): base pay as the fact
 * group `base_pay` that a hire and a `pay_change` write through the Movement core, the decrease
 * rule, Pay Schedules and the Legal Entity's default, the stable reads (`basePay`,
 * `basePaySegments`, `payFacts`, `floorStatus`), the salary floor resolved from the minimum wage
 * dataset and a Company Policy, the import sheet, typed refusals, audit events, the access cases as
 * data and the Processing Registry.
 *
 * Hires and Movements go through the `people` entry point and the Movement core, as the placement
 * tests do; the fake people port answers `employment` and `workSetting` from the real tables.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { saveJob } from '../../../server/areas/org';
import { contributionFacts, offerFor, publishPlanVersion, requestEnrolment, savePlan, saveTransportDeclaration, transportDeclarationReference } from '../../../server/areas/benefits';
import { addIdentifier, confirmRelationship, createPerson, draftRelationship, factsMany, peoplePortAdapter } from '../../../server/areas/people';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import type { MovementType } from '../../../server/areas/people/relationships/core/ports';
import {
  type BasePayFact, basePay, basePayGroup, basePayMany, basePaySegments, floorStatus, getPaySchedule, hasBasePay, myPay, payFacts, payOf,
  payPeriods, paySchedules, planAdhesionReference, savePaySchedule, transportShare,
} from '../../../server/areas/pay';
import { writeBasePay } from '../../../server/areas/pay/base/fact-group';
import { privacy } from '../../../server/areas/pay/base/privacy';
import { underDisposal } from '../../../server/kernel/audit';
import { acceptDocument, requestAcceptance, storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { type CommandContext, defineCommand, defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, previewRun, registerImportJobs, startRun, validateRun } from '../../../server/kernel/import';
import { setCompanyPolicy } from '../../../server/kernel/rules';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity, getLegalEntity } from '../../../server/kernel/structure';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import meRoute from '../../../server/api/huvela/ui/pay/me.get';
import personPayRoute from '../../../server/api/huvela/ui/pay/persons/[personId]/pay.get';
import schedulesRoute from '../../../server/api/huvela/ui/pay/schedules.get';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent, testLegalEntities,
} from '../../support';
import { placementFacts, placementStructure, testEstablishment } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];
const PAY = ['huvela.pay.view'];
let names = 0;

/** Makes the test context's people port the `people` area's own adapter, reading the real tables. */
function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

/** An Organization whose people port answers like the real one, with a Grant over people and pay. */
async function world(): Promise<{ t: TestContext; pt: Id; second: Id }> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await grantFor(t, t, { capabilities: [...PEOPLE, ...PAY] });
  const [pt, second] = await testLegalEntities(t, 2);
  return { t, pt: pt!, second: second! };
}

/** A Brazilian Legal Entity (the minimum wage dataset and the Brazilian conversions apply). */
async function brazilian(t: TestContext, seed: string): Promise<Id> {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`pay-base-test:${seed}`), 1),
    legalName: 'Empresa Teste Pagamento Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  return entity.id;
}

async function person(t: TestContext, cpfSeed: string | null = null): Promise<Id> {
  names += 1;
  const civil = { legalName: `Ana Ribeiro ${names}`, givenNames: 'Ana', familyNames: `Ribeiro ${names}`, birthDate: day('1990-05-02') };
  const created = await createPerson(t.ctx, { civilIdentity: civil });
  if (cpfSeed !== null) await addIdentifier(t.ctx, { personId: created.id, scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`pay-base-test:${cpfSeed}`) });
  return created.id;
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly movementId: Id;
}

/** Drafts and confirms a hire; `facts` replaces groups of `placementFacts` (`base_pay` among them). */
async function hire(t: TestContext, input: {
  legalEntityId: Id;
  start: string;
  facts?: Record<string, unknown>;
  cpf?: string;
  contractTerms?: Record<string, unknown>;
  kind?: 'employee' | 'intern' | 'officer';
}): Promise<Hired> {
  const personId = await person(t, input.cpf ?? null);
  const contractTerms = input.kind === 'intern' ? { contractType: 'fixed_term' as const, plannedEnd: day('2027-12-31'), ...input.contractTerms } : { ...input.contractTerms };
  const drafted = await draftRelationship(t.ctx, {
    personId,
    legalEntityId: input.legalEntityId,
    kind: input.kind ?? 'employee',
    start: day(input.start),
    contractTerms,
    facts: await placementFacts(t, input.legalEntityId, input.facts ?? {}),
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  const confirmed = await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId, movementId: confirmed.movementId };
}

interface MoveInput {
  readonly hired: Hired;
  readonly country?: string;
  readonly type?: MovementType;
  readonly effectiveDate: string;
  readonly reasonCode?: string | null;
  readonly changes: Record<string, unknown>;
}

const subjectOf = (input: MoveInput) => ({ id: input.hired.id, personId: input.hired.personId, legalEntityId: input.hired.legalEntityId, country: input.country ?? 'PT', kind: 'employee' as const });

/** The findings a Movement would get, writing nothing. */
const findingsOf = defineQuery('test.payFindings88', async (ctx, input: MoveInput) => {
  const validated = await validateMovement(ctx, {
    subject: subjectOf(input),
    type: input.type ?? 'pay_change',
    effectiveDate: day(input.effectiveDate),
    proposed: input.changes,
    reasonCode: input.reasonCode ?? null,
  });
  return validated.findings.filter(finding => finding.severity === 'error').map(finding => ({ group: finding.group, labelKey: finding.labelKey, field: finding.field, params: finding.params }));
});

/** A later Movement applied through the Movement core (the Movement lifecycle is built on the same functions). */
const move = defineCommand('test.payMove88', async (ctx, input: MoveInput) => {
  const subject = subjectOf(input);
  const type = input.type ?? 'pay_change';
  const validated = await validateMovement(ctx, { subject, type, effectiveDate: day(input.effectiveDate), proposed: input.changes, reasonCode: input.reasonCode ?? null });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  const movement = await insertMovement(ctx, { subject, type, reasonCode: input.reasonCode ?? null, effectiveDate: day(input.effectiveDate), validated });
  return applyMovement(ctx, movement, subject);
});

const keys = (findings: readonly { labelKey: string }[]) => findings.map(finding => finding.labelKey.replace('huvela.pay.base.errors.', ''));
const monthly = (amount: string) => ({ base_pay: { amount, payUnit: 'monthly' } });

afterAll(() => {
  vi.restoreAllMocks();
});

describe('base pay is written by Movements', () => {
  it('returns only the transport share and verdict for a full month with one monthly base', async () => {
    const { t } = await world();
    const legalEntityId = await brazilian(t, 'transport-share');
    const worker = await hire(t, { legalEntityId, start: '2026-11-01', cpf: 'transport-share', facts: { base_pay: { amount: '3000', currency: 'BRL', payUnit: 'monthly' } } });
    const period = { from: day('2026-11-01'), to: day('2026-11-30') };
    const value = (amount: string, window = period) => transportShare(t.ctx, { relationshipId: worker.id, cost: { amount, currency: 'BRL' }, period: window });
    await expect(value('250')).resolves.toEqual({ verdict: 'salary_cap', amount: '180.00' });
    await expect(value('80')).resolves.toEqual({ verdict: 'actual_cost', amount: '80.00' });
    await expect(value('250', { ...period, from: day('2026-11-02') })).resolves.toEqual({ verdict: 'needs_review' });
  });
  it('deducts the statutory share only after the worker signs both the declaration and plan formula', async () => {
    const { t } = await world();
    registerDefaults('documents', documentDefaults);
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: ['huvela.documents.manage', 'huvela.documents.view'] });
    const legalEntityId = await brazilian(t, 'signed-transport');
    const worker = await hire(t, { legalEntityId, start: '2026-11-01', cpf: 'signed-transport', facts: { base_pay: { amount: '3000', currency: 'BRL', payUnit: 'monthly' } } });
    const from = day('2026-11-01');
    const to = day('2026-11-30');
    const self = await t.asUser({ id: 'transport-worker', name: 'Transport worker' }, { permissions: ['huvela.self.use', 'huvela.benefits.self', 'huvela.payroll_financial.read'] });
    await linkFor(t, self, worker.personId);
    const plan = await savePlan(t.ctx, { name: 'Fictional transport', kind: 'transport', delivery: 'card', regulatoryProfile: 'transport_voucher' });
    const version = await publishPlanVersion(t.ctx, { planId: plan.id, legalEntityId, from, source: 'law', mode: 'self_service', counting: 'planned_presential_days',
      currency: 'BRL', options: [{ code: 'standard', name: 'Standard', employer: '0', employee: '0' }] });
    const [offer] = await offerFor(self.ctx, { relationshipId: worker.id, date: from, self: true });
    const enrol = { relationshipId: worker.id, planId: plan.id, option: 'standard', date: from, channel: 'self', quoteToken: offer!.quoteToken } as const;
    const sign = async (agreedValue: string) => {
      const document = await storeDocument(t.ctx, { type: 'other', relationshipId: worker.id, dataClass: 'employment', title: 'Fictional transport terms',
        file: { name: 'transport.pdf', content: Buffer.from('%PDF-1.4\n% Fictional transport terms.\n%%EOF\n').toString('base64') } });
      const request = await requestAcceptance(t.ctx, { documentId: document.id, personId: worker.personId, level: 'simple_signature', agreedValue });
      const answer = await acceptDocument(self.ctx, { requestId: request.id, contentHash: request.contentHash, confirmed: true }, { expectedVersion: request.version });
      return answer.acceptance!.id;
    };
    const declaration = { relationshipId: worker.id, from, state: 'uses' as const, addressId: newId(), lines: [{ operator: 'Fictional Transit', fare: '10', trips: 2 }], presentialDays: [1, 2, 3, 4, 5] };
    const declarationId = await sign(transportDeclarationReference(declaration));
    await saveTransportDeclaration(self.ctx, { ...declaration, acceptanceId: declarationId });
    await expect(requestEnrolment(self.ctx, { ...enrol, acceptanceId: declarationId })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    const acceptanceId = await sign(planAdhesionReference({ relationshipId: worker.id, validFrom: from, planVersionId: version.id,
      option: 'standard', amount: '0', currency: 'BRL', valuation: 'statutory_transport' }));
    const enrolled = await requestEnrolment(self.ctx, { ...enrol, acceptanceId });
    const collect = defineQuery('test.transportContribution', async (ctx, _input: object) => contributionFacts(ctx, { legalEntityId, period: { from, to }, relationshipIds: [worker.id] }));
    await expect(collect(t.ctx, {})).resolves.toEqual([expect.objectContaining({ enrolmentId: enrolled.id, amount: '180.00', currency: 'BRL',
      transport: { declarationId: expect.any(String), verdict: 'salary_cap' } })]);
  });
  it('is written with the hire, on the Legal Entity\'s default schedule created from the pack, and read back with its origin', async () => {
    const { t, pt } = await world();
    expect(await paySchedules(t.ctx, { legalEntityId: pt })).toEqual([]);
    const hired = await hire(t, { legalEntityId: pt, start: '2025-01-02' });

    const reading = await basePay(t.ctx, { relationshipId: hired.id, date: day('2026-11-14') });
    expect(reading).toMatchObject({
      state: 'known',
      from: '2025-01-02',
      value: { amount: '3500.00', currency: 'EUR', payUnit: 'monthly', unitDescription: null, packData: {} },
      origin: { movementId: hired.movementId },
    });
    const schedules = await paySchedules(t.ctx, { legalEntityId: pt });
    expect(schedules).toEqual([expect.objectContaining({
      name: 'default', frequency: 'monthly', paymentRule: 'period_end', paymentOffset: 0, cutOffDays: 5, isDefault: true, activeFrom: '2025-01-01',
    })]);
    expect(reading.state === 'known' && reading.value.payScheduleId).toBe(schedules[0]!.id);
    expect((await basePay(t.ctx, { relationshipId: hired.id, date: day('2024-12-31') })).state).toBe('unknown');
    expect([...await hasBasePay(t.ctx, [hired.id])]).toEqual([hired.id]);
    expect((await auditEventsOf(t)).map(event => event.action)).toEqual(expect.arrayContaining(['pay.base_pay.changed', 'pay.pay_schedule.created']));
  });

  it('is required of a hire on payroll, and a hire may name a schedule of its own Legal Entity', async () => {
    const { t, pt, second } = await world();
    const personId = await person(t);
    const without = await draftRelationship(t.ctx, { personId, legalEntityId: pt, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: { ...await placementFacts(t, pt), base_pay: undefined } });
    expect(without.findings.map(finding => [finding.group, finding.labelKey])).toEqual([['base_pay', 'huvela.people.relationships_core.errors.group_required']]);

    const own = await savePaySchedule(t.ctx, { legalEntityId: pt, name: 'Weekly crew', frequency: 'weekly', paymentRule: 'days_after_period_end', paymentOffset: 3, activeFrom: day('2024-01-01') });
    const elsewhere = await savePaySchedule(t.ctx, { legalEntityId: second, name: 'Other entity', frequency: 'monthly', paymentRule: 'period_end', activeFrom: day('2024-01-01') });
    const named = await hire(t, { legalEntityId: pt, start: '2026-12-01', facts: { base_pay: { amount: '12.50', payUnit: 'hourly', payScheduleId: own.id } } });
    expect(await basePay(t.ctx, { relationshipId: named.id, date: day('2026-12-02') })).toMatchObject({ value: { amount: '12.50', payUnit: 'hourly', payScheduleId: own.id } });

    const refused = await draftRelationship(t.ctx, {
      personId: await person(t), legalEntityId: pt, kind: 'employee', start: day('2026-12-01'), contractTerms: {},
      facts: await placementFacts(t, pt, { base_pay: { amount: '10', payUnit: 'monthly', payScheduleId: elsewhere.id } }),
    });
    expect(keys(refused.findings)).toEqual(['pay_schedule_other_entity']);
  });

  it('is changed by a pay change from its date, and reads as segments with day counts over a window', async () => {
    const { t, pt } = await world();
    const hired = await hire(t, { legalEntityId: pt, start: '2025-01-02' });
    const applied = await move(t.ctx, { hired, effectiveDate: '2026-11-10', reasonCode: 'merit', changes: monthly('3850.00') });
    expect(applied.state).toBe('applied');
    expect(await basePay(t.ctx, { relationshipId: hired.id, date: day('2026-11-09') })).toMatchObject({ value: { amount: '3500.00' } });
    expect(await basePay(t.ctx, { relationshipId: hired.id, date: day('2026-11-10') })).toMatchObject({ value: { amount: '3850.00' }, origin: { movementId: applied.id } });

    const segments = (await basePaySegments(t.ctx, { relationshipIds: [hired.id], from: day('2026-11-01'), to: day('2026-11-30') })).get(hired.id)!;
    expect(segments.map(segment => [segment.from, segment.to, segment.amount, segment.days, segment.movementId])).toEqual([
      ['2026-11-01', '2026-11-09', '3500.00', 9, hired.movementId],
      ['2026-11-10', '2026-11-30', '3850.00', 21, applied.id],
    ]);
    expect(segments.every(segment => segment.currency === 'EUR' && segment.payUnit === 'monthly')).toBe(true);
    const early = (await basePaySegments(t.ctx, { relationshipIds: [hired.id], from: day('2024-12-20'), to: day('2025-01-05') })).get(hired.id)!;
    expect(early.map(segment => [segment.from, segment.to, segment.days])).toEqual([['2025-01-02', '2025-01-05', 4]]);

    const facts = (await payFacts(t.ctx, { relationshipIds: [hired.id], from: day('2026-11-01'), to: day('2026-11-30') })).get(hired.id)!;
    expect(facts).toMatchObject({ relationshipId: hired.id, fixedComponents: [], fixedComponentsKnown: true });
    expect(facts.segments).toHaveLength(2);
    expect([...await basePayMany(t.ctx, { relationshipIds: [hired.id], date: day('2026-11-20') })].map(([id, reading]) => [id, reading.state])).toEqual([[hired.id, 'known']]);
  });

  it('refuses a decrease unless the Movement\'s reason is a demotion, a collective adjustment or an adjustment', async () => {
    const { t, pt } = await world();
    const hired = await hire(t, { legalEntityId: pt, start: '2025-01-02' });
    const lower = (reasonCode: string | null) => findingsOf(t.ctx, { hired, effectiveDate: '2026-11-10', reasonCode, changes: monthly('3000.00') });
    expect(keys(await lower(null))).toEqual(['decrease_needs_reason']);
    expect(keys(await lower('merit'))).toEqual(['decrease_needs_reason']);
    expect(keys(await lower('own_item_of_the_organization'))).toEqual(['decrease_needs_reason']);
    for (const allowed of ['demotion', 'collective_adjustment', 'adjustment']) expect(await lower(allowed), allowed).toEqual([]);
    expect(await findingsOf(t.ctx, { hired, effectiveDate: '2026-11-10', reasonCode: null, changes: monthly('3600.00') })).toEqual([]);
    // Another unit is not a decrease: the amounts are not comparable.
    expect(await findingsOf(t.ctx, { hired, effectiveDate: '2026-11-10', reasonCode: null, changes: { base_pay: { amount: '10.00', payUnit: 'hourly' } } })).toEqual([]);
    await move(t.ctx, { hired, effectiveDate: '2026-11-10', reasonCode: 'demotion', changes: monthly('3000.00') });
    expect(await basePay(t.ctx, { relationshipId: hired.id, date: day('2026-11-10') })).toMatchObject({ value: { amount: '3000.00' } });
  });

  it('refuses what the fact group\'s rules refuse, each on its field and with its own copy key', async () => {
    const { t, pt } = await world();
    const hired = await hire(t, { legalEntityId: pt, start: '2025-01-02' });
    const refuse = async (base_pay: unknown) => findingsOf(t.ctx, { hired, effectiveDate: '2026-11-10', reasonCode: 'adjustment', changes: { base_pay } });
    expect(await refuse({ amount: '100', currency: 'EUR', payUnit: 'monthly' })).toEqual([]);
    expect(keys(await refuse({ amount: { amount: '100', currency: 'BRL' }, payUnit: 'monthly' }))).toEqual(['currency']);
    expect(keys(await refuse({ amount: '12,3456789', payUnit: 'monthly' }))).toEqual(['amount_format']);
    expect(keys(await refuse({ amount: '-5', payUnit: 'monthly' }))).toEqual(['amount_format']);
    expect(keys(await refuse({ payUnit: 'monthly' }))).toEqual(['amount_required']);
    expect(keys(await refuse({ amount: '10', payUnit: 'per_unit' }))).toEqual(['unit_description_required']);
    expect(keys(await refuse({ amount: '10', payUnit: 'variable_only', unitDescription: 'Commission' }))).toEqual(['amount_for_variable_only']);
    expect(await refuse({ payUnit: 'variable_only', unitDescription: 'Commission only' })).toEqual([]);
    expect(keys(await refuse({ amount: '10', payUnit: 'fortnight' }))).toEqual(['pay_unit']);
    expect(keys(await refuse({ amount: '10', payUnit: 'monthly', payScheduleId: '00000000-0000-4000-8000-000000000000' }))).toEqual(['pay_schedule_unknown']);
    const found = await refuse({ amount: '10', payUnit: 'monthly', payScheduleId: 'x' });
    expect(found).toEqual([expect.objectContaining({ field: ['payScheduleId'] })]);
  });

  it('keeps the fact group\'s Correction and cancellation: a Correction replaces what was recorded, a cancellation withdraws a change not yet in force', async () => {
    const { t, pt } = await world();
    const hired = await hire(t, { legalEntityId: pt, start: '2025-01-02' });
    const rewrite = defineCommand('test.payCorrect88', async (ctx: CommandContext, input: { value: BasePayFact; from: string; movementId: Id }) =>
      basePayGroup.correct(ctx, { relationshipId: hired.id, value: input.value, from: day(input.from), reason: 'Typed in the wrong unit', movementId: input.movementId }));
    const withdraw = defineCommand('test.payCancel88', async (ctx: CommandContext, input: { effectiveDate: string }) =>
      basePayGroup.cancel(ctx, { relationshipId: hired.id, effectiveDate: day(input.effectiveDate), reason: 'The change was cancelled' }));
    const current = await basePay(t.ctx, { relationshipId: hired.id, date: day('2026-01-01') });
    if (current.state !== 'known') throw new Error('no base pay');
    await rewrite(t.ctx, { value: { ...current.value, amount: '3550.00' }, from: '2025-01-02', movementId: hired.movementId });
    expect(await basePay(t.ctx, { relationshipId: hired.id, date: day('2026-01-01') })).toMatchObject({ kind: 'correction', reason: 'Typed in the wrong unit', value: { amount: '3550.00' } });
    expect((await auditEventsOf(t)).map(event => event.action)).toContain('pay.base_pay.corrected');

    await move(t.ctx, { hired, effectiveDate: '2026-12-15', reasonCode: 'merit', changes: monthly('4000.00') });
    expect(await basePay(t.ctx, { relationshipId: hired.id, date: day('2026-12-15') })).toMatchObject({ value: { amount: '4000.00' } });
    await withdraw(t.ctx, { effectiveDate: '2026-12-15' });
    expect(await basePay(t.ctx, { relationshipId: hired.id, date: day('2026-12-15') })).toMatchObject({ value: { amount: '3550.00' } });
  });
});

describe('Pay Schedules', () => {
  it('belong to a Legal Entity, with one default, and cut Pay Periods from their rules', async () => {
    const { t, pt, second } = await world();
    const first = await expectAuditEvent(t, { action: 'pay.pay_schedule.created' }, () =>
      savePaySchedule(t.ctx, { legalEntityId: pt, name: 'Monthly', frequency: 'monthly', paymentRule: 'day_of_next_month', paymentOffset: 5, cutOffDays: 4, activeFrom: day('2026-01-01') }));
    expect(first).toMatchObject({ isDefault: true, version: 1, currentPeriod: { key: '2026-11', from: '2026-11-01', to: '2026-11-30', cutOff: '2026-11-26', paymentDate: '2026-12-05' } });
    const other = await savePaySchedule(t.ctx, { legalEntityId: pt, name: 'Weekly', frequency: 'weekly', paymentRule: 'days_after_period_end', paymentOffset: 2, anchorDate: day('2026-11-02'), activeFrom: day('2026-01-01') });
    expect(other.isDefault).toBe(false);

    const moved = await expectAuditEvent(t, { action: 'pay.pay_schedule.changed' }, () =>
      savePaySchedule(t.ctx, { id: other.id, legalEntityId: pt, name: 'Weekly', frequency: 'weekly', paymentRule: 'days_after_period_end', paymentOffset: 2, isDefault: true, anchorDate: day('2026-11-02'), activeFrom: day('2026-01-01') }, { expectedVersion: 1 }));
    expect(moved).toMatchObject({ isDefault: true, version: 2 });
    expect((await paySchedules(t.ctx, { legalEntityId: pt })).map(schedule => [schedule.name, schedule.isDefault])).toEqual([['Monthly', false], ['Weekly', true]]);
    expect(await paySchedules(t.ctx, { legalEntityId: second })).toEqual([]);
    expect(await getPaySchedule(t.ctx, { id: first.id })).toMatchObject({ name: 'Monthly', legalEntityId: pt });

    const periods = await payPeriods(t.ctx, { payScheduleId: other.id, from: day('2026-11-10'), to: day('2026-11-24') });
    expect(periods.map(period => [period.from, period.to, period.paymentDate])).toEqual([
      ['2026-11-09', '2026-11-15', '2026-11-17'], ['2026-11-16', '2026-11-22', '2026-11-24'], ['2026-11-23', '2026-11-29', '2026-12-01'],
    ]);
    await expect(payPeriods(t.ctx, { payScheduleId: other.id, from: day('2026-11-10'), to: day('2026-11-01') })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.pay.base.errors.interval' });
  });

  it('refuse a rule the pack or the closed lists do not allow, a stale version and a schedule that changes Legal Entity', async () => {
    const { t, pt, second } = await world();
    const entity = await brazilian(t, 'schedules');
    const brazilianSchedule = { legalEntityId: entity, name: 'Weekly', frequency: 'weekly' as const, paymentRule: 'period_end' as const, activeFrom: day('2026-01-01') };
    await expect(savePaySchedule(t.ctx, brazilianSchedule)).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.pay.base.errors.frequency_not_allowed' });
    expect(await savePaySchedule(t.ctx, { ...brazilianSchedule, frequency: 'monthly' })).toMatchObject({ isDefault: true });

    const base = { legalEntityId: pt, name: 'Monthly', frequency: 'monthly' as const, paymentRule: 'period_end' as const, activeFrom: day('2026-01-01') };
    await expect(savePaySchedule(t.ctx, { ...base, name: ' ' })).rejects.toMatchObject({ i18nKey: 'huvela.pay.base.errors.schedule_name' });
    await expect(savePaySchedule(t.ctx, { ...base, paymentRule: 'day_of_next_month', frequency: 'weekly' })).rejects.toMatchObject({ i18nKey: 'huvela.pay.base.errors.payment_rule_frequency' });
    await expect(savePaySchedule(t.ctx, { ...base, paymentOffset: 40 })).rejects.toMatchObject({ i18nKey: 'huvela.pay.base.errors.payment_offset' });
    await expect(savePaySchedule(t.ctx, { ...base, activeUntil: day('2025-12-31') })).rejects.toMatchObject({ i18nKey: 'huvela.pay.base.errors.active_until' });
    const saved = await savePaySchedule(t.ctx, base);
    await expect(savePaySchedule(t.ctx, { ...base, id: saved.id, name: 'Renamed' }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(savePaySchedule(t.ctx, { ...base, id: saved.id, legalEntityId: second }, { expectedVersion: 1 })).rejects.toMatchObject({ i18nKey: 'huvela.pay.base.errors.schedule_legal_entity' });
    await expect(getPaySchedule(t.ctx, { id: '00000000-0000-4000-8000-000000000000' as Id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('extend the Legal Entity\'s default back to an earlier base pay row', async () => {
    const { t, pt } = await world();
    await hire(t, { legalEntityId: pt, start: '2025-06-02' });
    const [first] = await paySchedules(t.ctx, { legalEntityId: pt });
    expect(first!.activeFrom).toBe('2025-06-01');
    const earlier = await hire(t, { legalEntityId: pt, start: '2024-02-05' });
    expect(await paySchedules(t.ctx, { legalEntityId: pt })).toEqual([expect.objectContaining({ id: first!.id, activeFrom: '2024-02-01' })]);
    expect(await basePay(t.ctx, { relationshipId: earlier.id, date: day('2024-02-05') })).toMatchObject({ value: { payScheduleId: first!.id } });
  });
});

describe('the salary floor', () => {
  /** A Brazilian Legal Entity with a hire on 2025-01-02, in force on 2026-11-14. */
  async function brazilianWorld() {
    const { t, pt } = await world();
    const entity = await brazilian(t, 'floor');
    await testEstablishment(t, entity);
    const hired = await hire(t, { legalEntityId: entity, start: '2025-01-02', cpf: 'floor-first' });
    return { t, pt, entity, hired };
  }

  const propose = (hired: Hired, base_pay: unknown, effectiveDate = '2026-11-10') => ({ hired, country: 'BR', effectiveDate, reasonCode: 'adjustment' as const, changes: { base_pay } });

  it('refuses an amount below the minimum wage of the date, compared across units and contracted hours', async () => {
    const { t, hired } = await brazilianWorld();
    const below = await findingsOf(t.ctx, propose(hired, { amount: '1500.00', payUnit: 'monthly' }));
    expect(below).toEqual([{ group: 'base_pay', labelKey: 'huvela.pay.base.errors.below_floor', field: ['amount'], params: { floor: '1621.00', source: 'Decreto 12.797/2025, art. 1º' } }]);
    expect(await findingsOf(t.ctx, propose(hired, { amount: '1621.00', payUnit: 'monthly' }))).toEqual([]);
    expect(keys(await findingsOf(t.ctx, propose(hired, { amount: '7.36', payUnit: 'hourly' })))).toEqual(['below_floor']);
    expect(await findingsOf(t.ctx, propose(hired, { amount: '7.37', payUnit: 'hourly' }))).toEqual([]);
    expect(keys(await findingsOf(t.ctx, propose(hired, { amount: '50.00', payUnit: 'daily' })))).toEqual(['below_floor']);
    expect(await findingsOf(t.ctx, propose(hired, { amount: '54.04', payUnit: 'daily' }))).toEqual([]);
    // The minimum wage of 2025 was R$ 1.518,00.
    expect(await findingsOf(t.ctx, propose(hired, { amount: '1518.00', payUnit: 'monthly' }, '2025-06-02'))).toEqual([]);
    expect(keys(await findingsOf(t.ctx, propose(hired, { amount: '1517.99', payUnit: 'monthly' }, '2025-06-02')))).toEqual(['below_floor']);
    // Pay with no monthly meaning is not compared.
    expect(await findingsOf(t.ctx, propose(hired, { amount: '3.00', payUnit: 'per_unit', unitDescription: 'Per piece' }))).toEqual([]);
    expect(await findingsOf(t.ctx, propose(hired, { payUnit: 'variable_only', unitDescription: 'Commission only' }))).toEqual([]);
  });

  it('compares a part-time contract as a month of the floor\'s hours', async () => {
    const { t, entity } = await brazilianWorld();
    const part = await hire(t, { legalEntityId: entity, start: '2025-01-02', cpf: 'floor-part', contractTerms: { weeklyHours: '22' }, facts: { base_pay: { amount: '900.00', payUnit: 'monthly' } } });
    expect(await findingsOf(t.ctx, propose(part, { amount: '810.50', payUnit: 'monthly' }))).toEqual([]);
    expect(keys(await findingsOf(t.ctx, propose(part, { amount: '800.00', payUnit: 'monthly' })))).toEqual(['below_floor']);
  });

  it('says what a worklist needs: below, at or above, needs review or not checked, with the floor used', async () => {
    const { t, pt, entity, hired } = await brazilianWorld();
    const low = await hire(t, { legalEntityId: entity, start: '2025-01-02', cpf: 'floor-low' });
    const abroad = await hire(t, { legalEntityId: pt, start: '2025-01-02' });
    // An import records what it finds, a row below the floor included: write one as an Import Run would.
    const record = defineCommand('test.payRecordBelow88', async (ctx: CommandContext, input: { id: Id; amount: string }) => {
      const current = await basePay(ctx, { relationshipId: input.id, date: day('2026-11-14') });
      if (current.state !== 'known') throw new Error('no base pay');
      return writeBasePay(ctx, { relationshipId: input.id, value: { ...current.value, amount: input.amount }, from: day('2026-02-02'), origin: { importRunId: newId() } });
    });
    await record(t.ctx, { id: low.id, amount: '1000.00' });
    const status = await floorStatus(t.ctx, { relationshipIds: [hired.id, low.id, abroad.id], date: day('2026-11-14') });
    expect(status.get(hired.id)).toMatchObject({ state: 'at_or_above', floor: { amount: '1621.00', currency: 'BRL', weeklyHours: 44, comparedAmount: '3500.0000', source: 'Decreto 12.797/2025, art. 1º' } });
    expect(status.get(low.id)).toMatchObject({ state: 'below', exception: false, floor: { comparedAmount: '1000.0000' } });
    expect(status.get(abroad.id)).toEqual({ state: 'not_checked', reason: 'no_floor' });
    // Before its first row a relationship has no entry, and past the dataset's coverage the minimum wage of the date is unknown.
    expect(await floorStatus(t.ctx, { relationshipIds: [hired.id], date: day('2024-06-01') })).toEqual(new Map());
    const later = await floorStatus(t.ctx, { relationshipIds: [hired.id], date: day('2027-02-01') });
    expect(later.get(hired.id)).toEqual({ state: 'needs_review', reason: 'stale_dataset' });
    // Review never refuses.
    expect(await findingsOf(t.ctx, propose(hired, { amount: '100.00', payUnit: 'monthly' }, '2027-02-01'))).toEqual([]);
  });

  it('takes the highest of the law and a Company Policy row for the Job, and asks for review when the policy has no row for the Job', async () => {
    const { t, entity, hired } = await brazilianWorld();
    const structure = await placementStructure(t);
    await setCompanyPolicy(t.ctx, {
      legalEntityId: entity,
      parameterKey: 'pay.salary_floor',
      from: day('2026-01-01'),
      value: { rows: [{ qualifiers: { job: structure.jobId }, value: { amount: '2500.00', currency: 'BRL', unit: 'per_month' } }] },
      note: 'Piso interno de analistas 2026',
    });
    const refused = await findingsOf(t.ctx, propose(hired, { amount: '2000.00', payUnit: 'monthly' }));
    expect(refused).toEqual([expect.objectContaining({ labelKey: 'huvela.pay.base.errors.below_floor', params: { floor: '2500.00', source: 'Piso interno de analistas 2026' } })]);
    expect(await findingsOf(t.ctx, propose(hired, { amount: '2500.00', payUnit: 'monthly' }))).toEqual([]);
    // The policy applied from 2026: an earlier date has the law's floor alone.
    expect(await findingsOf(t.ctx, propose(hired, { amount: '1700.00', payUnit: 'monthly' }, '2025-06-02'))).toEqual([]);

    const other = await saveJobFor(t, 'Auxiliar');
    const elsewhere = await hire(t, { legalEntityId: entity, start: '2025-01-02', cpf: 'floor-other', facts: { assignment: { unitId: structure.unitId, jobId: other } } });
    expect((await floorStatus(t.ctx, { relationshipIds: [elsewhere.id], date: day('2026-11-14') })).get(elsewhere.id)).toEqual({ state: 'needs_review', reason: 'needs_review' });
    expect(await findingsOf(t.ctx, propose(elsewhere, { amount: '1700.00', payUnit: 'monthly' }))).toEqual([]);
  });

  it('is not compared in a hire\'s draft, which is not in force yet, and is once the hire is confirmed', async () => {
    const { t, entity } = await brazilianWorld();
    const personId = await person(t, 'floor-draft');
    const drafted = await draftRelationship(t.ctx, {
      personId, legalEntityId: entity, kind: 'employee', start: day('2026-12-01'), contractTerms: {},
      facts: await placementFacts(t, entity, { base_pay: { amount: '900.00', payUnit: 'monthly' } }),
    });
    expect(drafted.findings).toEqual([]);
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
    const status = await floorStatus(t.ctx, { relationshipIds: [drafted.relationship.id], date: day('2026-12-02') });
    expect(status.get(drafted.relationship.id)).toMatchObject({ state: 'below', exception: false });
  });
});

async function saveJobFor(t: TestContext, title: string): Promise<Id> {
  const job = await saveJob(t.ctx, { code: `JOB-${title}`, title, validFrom: day('2000-01-01') });
  return job.id;
}

describe('the import sheet', () => {
  const HEADER = [
    'Legal entity tax ID [legal_entity_tax_id]', 'Registration number [registration_number]', 'Effective date [effective_date]', 'Amount [amount]',
    'Pay unit [pay_unit]', 'What is paid [unit_description]', 'Pay schedule [pay_schedule]',
  ].join(',');
  const file = (lines: readonly string[]) => ({ name: 'pay.base_pay.csv', content: Buffer.from([HEADER, ...lines].join('\n'), 'utf8').toString('base64') });

  async function importWorld() {
    const { t, pt } = await world();
    await grantFor(t, t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit'] });
    registerImportJobs({ clock: t.clock });
    const ana = await hire(t, { legalEntityId: pt, start: '2025-01-02' });
    const bruno = await hire(t, { legalEntityId: pt, start: '2025-02-03', facts: { base_pay: { amount: '10.00', payUnit: 'hourly' } } });
    const entity = await getLegalEntity(t.ctx, { id: pt });
    const numbers = await factsMany(t.ctx, { relationshipIds: [ana.id, bruno.id], date: day('2026-11-14'), groups: [] });
    return { t, pt, ana, bruno, tax: entity.taxId, number: (hired: Hired) => numbers.get(hired.id)!.registrationNumber! };
  }

  async function run(t: TestContext, lines: readonly string[]) {
    const started = await startRun(t.ctx, { files: [file(lines)], mode: 'changes', cutoverDate: day('2026-11-01') });
    await validateRun(t.ctx, { runId: started.id }, { expectedVersion: started.version });
    await t.jobs.run({ name: VALIDATE_JOB });
    return getRun(t.ctx, { runId: started.id });
  }

  it('validates, previews and commits creates, a Correction and unchanged rows, with the Import Run as origin', async () => {
    const { t, ana, bruno, tax, number } = await importWorld();
    const validated = await run(t, [
      `${tax},${number(ana)},2026-12-01,3600.00,monthly,,`,
      `${tax},${number(ana)},2025-01-02,3500.00,monthly,,`,
      `${tax},${number(bruno)},2025-02-03,11.00,hourly,,`,
    ]);
    expect(validated).toMatchObject({ state: 'validated', counts: { rows: 3, create: 1, update: 1, unchanged: 1, errors: 0 } });
    const preview = await previewRun(t.ctx, { runId: validated.id });
    expect(preview.rows.map(row => [row.line, row.action])).toEqual([[2, 'create'], [3, 'unchanged'], [4, 'update']]);
    expect(preview.rows[2]!.changes).toEqual({ amount: { from: '10.00', to: '11.00' } });

    await commitRun(t.ctx, { runId: validated.id }, { expectedVersion: validated.version });
    await t.jobs.run({ name: COMMIT_JOB });
    expect(await getRun(t.ctx, { runId: validated.id })).toMatchObject({ state: 'committed' });
    expect(await basePay(t.ctx, { relationshipId: ana.id, date: day('2026-12-01') })).toMatchObject({ value: { amount: '3600.00' }, origin: { importRunId: validated.id } });
    expect(await basePay(t.ctx, { relationshipId: bruno.id, date: day('2025-02-03') })).toMatchObject({ kind: 'correction', value: { amount: '11.00' }, origin: { importRunId: validated.id } });
    expect((await auditEventsOf(t)).map(event => event.action)).toContain('pay.base_pay.imported');
  });

  it('refuses a row with a Legal Entity or Registration Number that matches nothing, a unit the pack does not allow or an amount in no unit', async () => {
    const { t, tax, ana, number } = await importWorld();
    const entity = await brazilian(t, 'import');
    const brTax = (await getLegalEntity(t.ctx, { id: entity })).taxId;
    const validated = await run(t, [
      `00000000000000,${number(ana)},2026-12-01,10.00,monthly,,`,
      `${tax},999999,2026-12-01,10.00,monthly,,`,
      `${tax},${number(ana)},2026-12-01,,monthly,,`,
      `${tax},${number(ana)},2026-12-02,10.00,monthly,,No such schedule`,
      `${brTax},${number(ana)},2026-12-01,10.00,monthly,,`,
    ]);
    expect(validated.counts).toMatchObject({ rows: 5, errors: 5 });
    const issues = await previewRun(t.ctx, { runId: validated.id, filter: 'issues' });
    expect(issues.rows.map(row => row.issues.map(issue => issue.code))).toEqual([
      ['huvela.pay.base.sheet.issues.legal_entity_unknown'],
      ['huvela.pay.base.sheet.issues.relationship_unknown'],
      ['huvela.pay.base.errors.amount_required'],
      ['huvela.pay.base.errors.pay_schedule_unknown'],
      ['huvela.pay.base.sheet.issues.relationship_unknown'],
    ]);
    await expect(commitRun(t.ctx, { runId: validated.id }, { expectedVersion: validated.version })).rejects.toMatchObject({ i18nKey: 'huvela.import.errors.has_errors' });
  });
});

describe('the Processing Registry', () => {
  it('declares base pay under the payroll retention rule, exports every row and erases a Legal Entity\'s rows', async () => {
    const { t, pt, second } = await world();
    const hired = await hire(t, { legalEntityId: pt, start: '2025-01-02' });
    await move(t.ctx, { hired, effectiveDate: '2026-11-10', reasonCode: 'merit', changes: monthly('3850.00') });
    const other = await hire(t, { legalEntityId: second, start: '2025-01-02' });
    const [declaration] = privacy;
    expect(declaration).toMatchObject({ activity: 'pay.base_pay', retention: 'payroll.records', legalBasis: 'contract', dataClasses: ['compensation', 'directory'] });

    const exported = await defineQuery('test.payExport88', async ctx => declaration.export(ctx, hired.personId))(t.ctx, {});
    const believed = exported.filter(row => row.supersededAt === null);
    expect(believed.map(row => [row.validFrom, row.validTo, row.amount, row.kind])).toEqual([['2025-01-02', '2026-11-10', '3500.0000', 'change'], ['2026-11-10', null, '3850.0000', 'change']]);
    expect(exported.length).toBeGreaterThan(believed.length);
    expect(exported.every(row => row.paySchedule === 'default')).toBe(true);

    const erase = defineCommand('test.payErase88', async (ctx: CommandContext, input: { personId: Id; legalEntityId: Id }) => {
      await underDisposal(ctx, () => declaration.erase(ctx, input.personId, { legalEntityId: input.legalEntityId } as Parameters<typeof declaration.erase>[2]));
      await recordTestAuditEvent(ctx, 'test.pay.erased');
    });
    await erase(t.ctx, { personId: hired.personId, legalEntityId: second });
    expect(await hasBasePay(t.ctx, [hired.id, other.id])).toEqual(new Set([hired.id, other.id]));
    await erase(t.ctx, { personId: hired.personId, legalEntityId: pt });
    expect(await hasBasePay(t.ctx, [hired.id, other.id])).toEqual(new Set([other.id]));
  });
});

describe('the screens and the access cases', () => {
  it('shows the Pay tab to a Grant holder with the history of every relationship, and "My pay" to the worker only', async () => {
    const { t, pt } = await world();
    const hired = await hire(t, { legalEntityId: pt, start: '2025-01-02' });
    await move(t.ctx, { hired, effectiveDate: '2026-12-10', reasonCode: 'merit', changes: monthly('3850.00') });
    const view = await payOf(t.ctx, { personId: hired.personId });
    expect(view.hidden).toEqual([]);
    expect(view.relationships).toHaveLength(1);
    const [relationship] = view.relationships;
    expect(relationship!.current).toMatchObject({ amount: '3500.00', current: true, future: false, origin: 'movement', payScheduleName: 'default' });
    expect(relationship!.history.map(entry => [entry.from, entry.amount, entry.future])).toEqual([['2026-12-10', '3850.00', true], ['2025-01-02', '3500.00', false]]);

    const worker = await t.asUser({ id: 'worker-1' }, { permissions: ['huvela.self.use', 'huvela.pay.view_own', 'huvela.compensation.read'] });
    expect(await myPay(worker.ctx, {})).toEqual({ linked: false, relationships: [], hidden: [] });
    await linkFor(t, worker, hired.personId);
    const mine = await myPay(worker.ctx, {});
    expect(mine.linked).toBe(true);
    expect(mine.relationships[0]!.current).toMatchObject({ amount: '3500.00', currency: 'EUR' });
    expect(mine.relationships[0]!.history).toHaveLength(2);
    await expect(payOf(worker.ctx, { personId: hired.personId })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('shows a manager nothing of a report\'s pay, and a worker without the class Permission no amount of their own', async () => {
    const { t, pt } = await world();
    const boss = await hire(t, { legalEntityId: pt, start: '2024-01-02' });
    const report = await hire(t, { legalEntityId: pt, start: '2025-01-02', facts: { reporting_line: { mode: 'explicit', managerRelationshipId: boss.id } } });
    const manager = await t.asUser({ id: 'manager-1' }, { permissions: ['huvela.self.use', 'huvela.team.use', 'huvela.pay.view', 'huvela.compensation.read'] });
    await linkFor(t, manager, boss.personId);
    const seen = await payOf(manager.ctx, { personId: report.personId });
    expect(seen.relationships).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain('3500');

    const plain = await t.asUser({ id: 'worker-2' }, { permissions: ['huvela.self.use', 'huvela.pay.view_own'] });
    await linkFor(t, plain, report.personId);
    const mine = await myPay(plain.ctx, {});
    expect(mine.hidden).toContain('baseAmount');
    expect(JSON.stringify(mine)).not.toContain('3500');
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/persons/[personId]/pay',
  route: personPayRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    realPeople(t);
    const { personId } = await hire(t, { legalEntityId: legalEntityId!, start: '2025-01-02' });
    return { method: 'GET', params: { personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ relationships: [] }),
  population: {
    capability: 'huvela.pay.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      realPeople(t);
      const placed = await hire(t, { legalEntityId: subject.legalEntityId, start: '2025-01-02' });
      return { request: { method: 'GET', params: { personId: placed.personId } }, markers: [placed.id] };
    },
  },
  dataClasses: {
    capability: 'huvela.pay.view',
    classes: ['compensation'],
    fields: ['amount', 'currency'],
    arrange: async (t, subject) => {
      realPeople(t);
      const placed = await hire(t, { legalEntityId: subject.legalEntityId, start: '2025-01-02' });
      return { request: { method: 'GET', params: { personId: placed.personId } } };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/me',
  route: meRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toMatchObject({ relationships: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/schedules',
  route: schedulesRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toEqual([]),
});
