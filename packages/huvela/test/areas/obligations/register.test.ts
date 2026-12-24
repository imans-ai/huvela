/**
 * The `obligations` area's `register` and `definitions` groups through their entry points (ADR
 * 0053): the register started per Legal Entity, recurring obligations opened from the Brazil pack's
 * dataset and the Organization's own definitions with their due dates on the calendar, producers
 * opening obligations from the `people` area's events and from a run, reconciliation (a cancelled
 * trigger, a Correction, a delivered obligation no longer expected), attempts with evidence levels,
 * "not applicable", waivers, who files, the Agenda replacing the pack's statutory calendar for the
 * register's families, typed errors and audit events.
 *
 * Hires and Movements go through the `people` entry point and the Movement core, as the pay tests
 * do; the fake people port answers from the real tables. Producer triggers run when the test drains
 * the outbox, as the outbox job does.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { journey, openJourney } from '../../../server/areas/journeys';
import {
  type ObligationRowView, decideReversed, listDefinitions, markNotApplicable, obligation, obligationsFor, recordAttempt, registerProducer, saveDefinition,
  setFiler, filers, startObligationsCalendar, waive, worklist, defineTrigger, reconcileFacts, quotaStatus,
  approveFilingPackage, decideRejection, filing, filings, recordDispatch, recordExternalFiling, recordResponse,
} from '../../../server/areas/obligations';
import { journeyAction } from '../../../server/areas/journeys/ports';
import {
  addIdentifier, cancelMovement, cancelRelationship, confirmRelationship, createPerson, draftRelationship, movementApplied, peoplePortAdapter, personalDataApplied,
} from '../../../server/areas/people';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import type { MovementType } from '../../../server/areas/people/relationships/core/ports';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { agendaItems } from '../../../server/kernel/agenda';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { defineEventType, drainOutbox, publish } from '../../../server/kernel/outbox';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import {
  type TestContext, auditEventsOf, createTestContext, expectAuditEvent, grantFor, recordTestAuditEvent, testLegalEntities, testSubjectKind,
} from '../../support';
import { placementFacts } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
const OBLIGATIONS = ['huvela.obligations.view', 'huvela.obligations.manage'];
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage'];
let names = 0;

/** The people port answers like the real one, from the tables the people area writes. */
function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface World {
  readonly t: TestContext;
  readonly br: Id;
  readonly pt: Id;
}

async function brazilian(t: TestContext, seed: string): Promise<Id> {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`obligations-test:${seed}`), 1),
    legalName: 'Empresa Teste Obrigações Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  return entity.id;
}

/** An Organization with a Brazilian and a Portuguese Legal Entity, the register started on 1 September 2026. */
async function world(options: { start?: boolean } = {}): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await grantFor(t, t, { capabilities: [...PEOPLE, ...OBLIGATIONS, 'huvela.filings.approve'] });
  const br = await brazilian(t, t.organization.id);
  const [pt] = await testLegalEntities(t, 1);
  if (options.start !== false) await startObligationsCalendar(t.ctx, { from: day('2026-09-01') });
  return { t, br, pt: pt! };
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly version: number;
}

async function hire(w: World, input: { legalEntityId?: Id; start: string }): Promise<Hired> {
  const legalEntityId = input.legalEntityId ?? w.br;
  names += 1;
  const person = await createPerson(w.t.ctx, { civilIdentity: { legalName: `Rita Moura ${names}`, givenNames: 'Rita', familyNames: `Moura ${names}`, birthDate: day('1991-03-04') } });
  if (legalEntityId === w.br) await addIdentifier(w.t.ctx, { personId: person.id, scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`obligations-test:${w.t.organization.id}:${names}`) });
  const drafted = await draftRelationship(w.t.ctx, {
    personId: person.id,
    legalEntityId,
    kind: 'employee',
    start: day(input.start),
    contractTerms: {},
    facts: await placementFacts(w.t, legalEntityId),
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  const confirmed = await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId: person.id, legalEntityId, version: confirmed.relationship.version };
}

/** A Movement applied through the Movement core. */
const move = defineCommand('test.obligationsMove', async (ctx, input: { hired: Hired; type: MovementType; effectiveDate: string; changes: Record<string, unknown>; reasonCode?: string | null }) => {
  const subject = { id: input.hired.id, personId: input.hired.personId, legalEntityId: input.hired.legalEntityId, country: 'BR', kind: 'employee' as const };
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: day(input.effectiveDate), proposed: input.changes, reasonCode: input.reasonCode ?? null });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  const movement = await insertMovement(ctx, { subject, type: input.type, reasonCode: input.reasonCode ?? null, effectiveDate: day(input.effectiveDate), validated });
  return applyMovement(ctx, movement, subject);
});

/** An event published as its owner would, for the facts the test cannot reach through a command. */
const announce = defineCommand('test.obligationsAnnounce', async (ctx, input: { data: z.infer<typeof movementApplied.data> }) => {
  await publish(ctx, movementApplied, { subject: { kind: testSubjectKind, id: input.data.relationshipId }, legalEntityId: input.data.legalEntityId, data: input.data });
  await recordTestAuditEvent(ctx);
});

async function drain(w: World): Promise<void> {
  expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
}

it('records a hand-off and preserves the rejection and its decision', async () => {
  const w = await world();
  const worker = await hire(w, { start: '2026-12-01' });
  await drain(w);
  const list = await filings(w.t.ctx, { legalEntityIds: [w.br] });
  const admission = list.find(row => row.eventType === 'S-2200');
  expect(admission?.filing).toBeDefined();
  const detail = await filing(w.t.ctx, { id: admission!.filing!.id });
  expect(detail.revisions[0]).toMatchObject({ content: 'fact_notice', action: 'original' });
  const pkg = await approveFilingPackage(w.t.ctx, { requirementIds: [detail.filing.id] });
  await expect(recordDispatch(w.t.ctx, { packageId: pkg.id, channel: 'transmission', dispatchedOn: day('2026-09-01') })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  await recordDispatch(w.t.ctx, { packageId: pkg.id, channel: 'handoff', dispatchedOn: day('2026-09-01') });
  const result = await recordResponse(w.t.ctx, { obligationId: admission!.id, outcome: 'rejected', respondedOn: day('2026-09-01'), messages: [{ code: 'TEST', text: 'Review the source record.' }] }, { expectedVersion: admission!.version + 1 });
  expect(result.state).toBe('returned');
  await expect(decideRejection(w.t.ctx, { responseId: result.id, disposition: 'correct_source', reason: 'Review the source' })).resolves.toMatchObject({ disposition: 'correct_source', classification: 'data' });
  expect(worker.id).toBe(admission!.relationshipId);
  await recordExternalFiling(w.t.ctx, { requirementId: detail.filing.id, legalEntityId: w.br, relationshipId: worker.id, eventType: 'S-2200', receipt: 'DEMO-2200-1' });
  await expect(filing(w.t.ctx, { id: detail.filing.id })).resolves.toMatchObject({ state: 'fulfilled', filing: { mark: 'filed_externally', authority: 'accepted' } });
  expect((await actionsOnFiling(w.t)).filter(action => action.startsWith('obligations.'))).toEqual(expect.arrayContaining([
    'obligations.filing_package.approved', 'obligations.filing_package.dispatched', 'obligations.rejection.decided', 'obligations.external_filing.recorded',
  ]));
});

const actionsOnFiling = async (t: TestContext) => (await auditEventsOf(t)).map(event => event.action);

async function rows(w: World, filter: (row: ObligationRowView) => boolean = () => true): Promise<ObligationRowView[]> {
  return (await worklist(w.t.ctx, { includeClosed: true })).filter(filter);
}

const ofRelationship = (hired: Hired, code?: string) => (row: ObligationRowView) => row.relationshipId === hired.id && (code === undefined || row.definitionCode === code);

async function rejects(act: Promise<unknown>, code: string, rule?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (rule) expect((error as HuvelaError).details).toMatchObject({ rule });
}

afterAll(() => {
  vi.restoreAllMocks();
});

describe('recurring obligations', () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  });

  it('opens the pack\'s monthly obligations from the register\'s start, with the due date on the calendar and its explanation', async () => {
    const fgts = await rows(w, row => row.definitionCode === 'br.fgts_monthly');
    expect(fgts.map(row => [row.periodReference, row.dueOn])).toEqual([
      ['2026-09', '2026-10-20'],
      // Day 20, earlier when not a banking day: Friday 20 November 2026 is the Consciência Negra holiday.
      ['2026-10', '2026-11-19'],
      ['2026-11', '2026-12-18'],
      ['2026-12', '2027-01-20'],
    ]);
    expect(fgts.every(row => row.legalEntityId === w.br && row.personId === null && row.family === 'fgts' && row.completion === 'payment' && !row.waivable)).toBe(true);
    const detail = await obligation(w.t.ctx, { id: fgts[1]!.id });
    expect(detail.dueExplanation).toMatchObject({ anchor: '2026-10-01', start: '2026-11-20', stale: false, legalReference: expect.any(String) });
    expect(detail.urgency).toBe('due_soon');
    expect(fgts[0]!.urgency).toBe('overdue');
    // The Portuguese Legal Entity is served records only: it has none of the Brazil pack's.
    expect((await worklist(w.t.ctx, { legalEntityIds: [w.pt] })).length).toBe(0);
  });

  it('is idempotent: starting again opens nothing, and the start is kept', async () => {
    const before = (await rows(w)).length;
    expect(await startObligationsCalendar(w.t.ctx, { from: day('2026-11-01') })).toEqual({ opened: 0 });
    expect((await rows(w)).length).toBe(before);
  });

  it('opens an Organization-defined monthly duty at the Legal Entities it names, waivable', async () => {
    const defined = await expectAuditEvent(w.t, { action: 'obligations.definition.created', subject: { kind: 'obligation_definition' } }, () => saveDefinition(w.t.ctx, {
      code: 'inputs_to_accountant',
      name: 'Envio dos insumos à contabilidade',
      counterparty: 'Contábil Exemplo',
      legalEntityIds: [w.pt],
      trigger: 'monthly',
      anchor: 'period_end',
      rule: { kind: 'relative', amount: 3, unit: 'business_days', direction: 'before', dayKind: 'labour', shift: 'none' },
      completion: 'document',
      activeFrom: day('2026-01-01'),
    }));
    expect(defined).toMatchObject({ code: 'org.inputs_to_accountant', source: 'organization', family: 'organization', waivable: true, version: 1 });
    await startObligationsCalendar(w.t.ctx, {});
    const own = await worklist(w.t.ctx, { legalEntityIds: [w.pt] });
    expect(own.map(row => [row.definitionCode, row.periodReference, row.name, row.waivable])).toContainEqual(['org.inputs_to_accountant', '2026-11', 'Envio dos insumos à contabilidade', true]);
    expect(own.every(row => row.definitionCode === 'org.inputs_to_accountant')).toBe(true);
  });

  it('lists the pack\'s definitions and the Organization\'s for a Legal Entity, and refuses a malformed definition', async () => {
    const listed = await listDefinitions(w.t.ctx, { legalEntityId: w.br });
    expect(listed.recordsOnly).toBe(false);
    expect(listed.pin).toMatchObject({ pack: 'br', key: 'obligations.definitions' });
    expect(listed.definitions.find(item => item.code === 'br.admission_filing')).toMatchObject({ source: 'pack', kind: 'filing', eventType: 'S-2200', filingFamily: 'non_periodic', waivable: false });
    expect((await listDefinitions(w.t.ctx, { legalEntityId: w.pt })).recordsOnly).toBe(true);
    const base = { code: 'bad', name: 'X', counterparty: 'Y', trigger: 'monthly' as const, anchor: 'period_end' as const, completion: 'none' as const, activeFrom: day('2026-01-01') };
    await rejects(saveDefinition(w.t.ctx, { ...base, rule: { kind: 'day_of_month', day: 40, months: 1, dayKind: 'banking', shift: 'none' } }), 'invalid_input', 'rule_day');
    await rejects(saveDefinition(w.t.ctx, { ...base, anchor: 'fact_date', rule: { kind: 'last_business_day', months: 1, dayKind: 'banking' } }), 'invalid_input', 'anchor');
    await rejects(saveDefinition(w.t.ctx, { ...base, code: 'inputs_to_accountant', rule: { kind: 'last_business_day', months: 1, dayKind: 'banking' } }), 'domain_rule_violated', 'code_taken');
    expect(await quotaStatus(w.t.ctx, { legalEntityId: w.br, date: day('2026-11-14') })).toEqual({ status: 'needs_review', employeeBase: 0, establishments: [], unassigned: 0 });
  });
});

describe('producers', () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  });

  it('opens the admission filing from a hire, delivered by the processor unless the Organization files', async () => {
    const hired = await hire(w, { start: '2026-12-01' });
    await drain(w);
    const [admission] = await rows(w, ofRelationship(hired));
    expect(admission).toMatchObject({
      definitionCode: 'br.admission_filing', kind: 'filing', eventType: 'S-2200', filingFamily: 'non_periodic', family: 'esocial', deliverer: 'processor',
      // The day before work starts.
      dueOn: '2026-11-30', factDate: '2026-12-01', personId: hired.personId, state: 'open',
    });
    expect((await rows(w, ofRelationship(hired))).length).toBe(1);
    // Redelivering the event changes nothing.
    await drain(w);
    expect((await rows(w, ofRelationship(hired))).length).toBe(1);

    const set = await setFiler(w.t.ctx, { legalEntityId: w.br, filingFamily: 'non_periodic', filer: 'huvela', from: day('2026-11-01') }, { expectedVersion: 0 });
    expect(set.rows.find(row => row.filingFamily === 'non_periodic')).toMatchObject({ filer: 'huvela', isDefault: false, from: '2026-11-01', version: 1 });
    const second = await hire(w, { start: '2026-12-07' });
    await drain(w);
    expect((await rows(w, ofRelationship(second)))[0]).toMatchObject({ deliverer: 'employer', dueOn: '2026-12-06' });
    await rejects(setFiler(w.t.ctx, { legalEntityId: w.br, filingFamily: 'periodic', filer: 'huvela', from: day('2026-11-01') }, { expectedVersion: 0 }), 'domain_rule_violated', 'needs_engine');
    await rejects(setFiler(w.t.ctx, { legalEntityId: w.br, filingFamily: 'weekly', filer: 'huvela', from: day('2026-11-01') }, { expectedVersion: 0 }), 'invalid_input', 'filing_family');
    expect((await filers(w.t.ctx, { legalEntityId: w.pt })).rows).toEqual([]);
    const health = (await filers(w.t.ctx, { legalEntityId: w.br })).rows.filter(row => row.eventType && row.filingFamily === 'sst');
    expect(health.map(row => row.eventType)).toEqual(['S-2210', 'S-2220', 'S-2240']);
    const changed = await setFiler(w.t.ctx, { legalEntityId: w.br, filingFamily: 'sst', eventType: 'S-2220', filer: 'huvela', from: day('2026-11-01') }, { expectedVersion: 0 });
    expect(changed.rows.find(row => row.eventType === 'S-2220')).toMatchObject({ filer: 'huvela', version: 1 });
    expect(changed.rows.find(row => row.eventType === 'S-2240')).toMatchObject({ filer: 'processor', version: 0 });
  });

  it('opens nothing for a fact before the register\'s start, nor at a Legal Entity whose register has not started', async () => {
    const before = await hire(w, { start: '2026-08-03' });
    await drain(w);
    expect(await rows(w, ofRelationship(before))).toEqual([]);
    const unstarted = await world({ start: false });
    const elsewhere = await hire(unstarted, { start: '2026-12-01' });
    await drain(unstarted);
    expect(await rows(unstarted, ofRelationship(elsewhere))).toEqual([]);
  });

  it('cancels the admission of a relationship cancelled before it started', async () => {
    const hired = await hire(w, { start: '2026-12-14' });
    await drain(w);
    const [opened] = await rows(w, ofRelationship(hired));
    await cancelRelationship(w.t.ctx, { relationshipId: hired.id, reason: 'Desistiu antes de começar' }, { expectedVersion: hired.version });
    await expectAuditEvent(w.t, { action: 'obligations.obligation.cancelled', subject: { kind: 'obligation', id: opened!.id } }, () => drain(w));
    expect((await rows(w, ofRelationship(hired)))[0]).toMatchObject({ state: 'cancelled', closedReason: 'trigger_reversed' });
  });

  it('opens the contract change filing from an applied Movement, and a Correction opens no new one but moves the date', async () => {
    const hired = await hire(w, { start: '2026-09-01' });
    const applied = await move(w.t.ctx, { hired, type: 'pay_change', effectiveDate: '2026-10-10', reasonCode: 'merit', changes: { base_pay: { amount: '3900.00', payUnit: 'monthly' } } });
    await drain(w);
    const changes = await rows(w, ofRelationship(hired, 'br.contract_change_filing'));
    // The 15th of the next month, not moved: Sunday 15 November 2026 stays the day.
    expect(changes.map(row => [row.factDate, row.dueOn])).toEqual([['2026-10-10', '2026-11-15']]);
    await announce(w.t.ctx, {
      data: {
        movementId: newId(), relationshipId: hired.id, personId: hired.personId, legalEntityId: hired.legalEntityId, type: 'pay_change', reasonClass: null,
        effectiveDate: day('2026-11-03'), factGroups: ['base_pay'], correctsMovementId: applied.id, batchId: null,
      },
    });
    await expectAuditEvent(w.t, { action: 'obligations.obligation.rescheduled' }, () => drain(w));
    const corrected = await rows(w, ofRelationship(hired, 'br.contract_change_filing'));
    expect(corrected.map(row => [row.id, row.factDate, row.dueOn])).toEqual([[changes[0]!.id, '2026-11-03', '2026-12-15']]);
  });

  it('cancels the filing of a future Movement that was cancelled', async () => {
    const hired = await hire(w, { start: '2026-09-01' });
    const applied = await move(w.t.ctx, { hired, type: 'pay_change', effectiveDate: '2026-12-01', reasonCode: 'merit', changes: { base_pay: { amount: '4100.00', payUnit: 'monthly' } } });
    await drain(w);
    expect((await rows(w, ofRelationship(hired, 'br.contract_change_filing')))[0]).toMatchObject({ state: 'open', dueOn: '2027-01-15' });
    await cancelMovement(w.t.ctx, { movementId: applied.id, reason: 'O reajuste foi adiado' }, { expectedVersion: applied.version });
    await drain(w);
    expect((await rows(w, ofRelationship(hired, 'br.contract_change_filing')))[0]).toMatchObject({ state: 'cancelled' });
  });

  it('opens the termination filing and duties from a termination, and asks for a decision when one delivered is no longer expected', async () => {
    const hired = await hire(w, { start: '2026-09-01' });
    const ended = await move(w.t.ctx, { hired, type: 'termination', effectiveDate: '2026-12-01', reasonCode: 'resignation', changes: { status: { status: 'ended' } } });
    await drain(w);
    const termination = await rows(w, row => row.relationshipId === hired.id && row.params.event === 'termination');
    expect(termination.map(row => [row.definitionCode, row.family, row.factDate, row.dueOn]).sort()).toEqual([
      ['br.fgts_termination', 'terminations', '2026-11-30', '2026-12-10'],
      ['br.termination_filing', 'esocial', '2026-11-30', '2026-12-10'],
      ['br.termination_payment', 'terminations', '2026-11-30', '2026-12-10'],
    ]);
    const payment = termination.find(row => row.definitionCode === 'br.termination_payment')!;
    await recordAttempt(w.t.ctx, { obligationId: payment.id, level: 'claimed', deliveredOn: day('2026-11-14'), note: 'Pago antecipado' }, { expectedVersion: payment.version });

    await cancelMovement(w.t.ctx, { movementId: ended.id, reason: 'A pessoa decidiu ficar' }, { expectedVersion: ended.version });
    await expectAuditEvent(w.t, { action: 'obligations.obligation.flagged', subject: { id: payment.id } }, () => drain(w));
    const after = await rows(w, row => row.relationshipId === hired.id && row.params.event === 'termination');
    expect(after.filter(row => row.state === 'cancelled').map(row => row.definitionCode).sort()).toEqual(['br.fgts_termination', 'br.termination_filing']);
    const flagged = after.find(row => row.id === payment.id)!;
    expect(flagged).toMatchObject({ state: 'delivered', decisionNeeded: true });

    await rejects(decideReversed(w.t.ctx, { obligationId: payment.id, decision: 'lapse', reason: ' ' }, { expectedVersion: flagged.version }), 'invalid_input', 'reason_required');
    const decided = await expectAuditEvent(w.t, { action: 'obligations.obligation.reversal_decided' }, () =>
      decideReversed(w.t.ctx, { obligationId: payment.id, decision: 'lapse', reason: 'Desligamento cancelado; valor estornado' }, { expectedVersion: flagged.version }));
    expect(decided).toMatchObject({ state: 'not_applicable', decisionNeeded: false });
  });

  it('opens the personal data filing from an applied change of a statutory group, and nothing from a correction', async () => {
    const hired = await hire(w, { start: '2026-09-01' });
    const changeRequestId = newId();
    const publishPersonal = defineCommand('test.obligationsPersonal', async (ctx, input: { kind: 'change' | 'correction' }) => {
      await publish(ctx, personalDataApplied, {
        subject: { kind: testSubjectKind, id: hired.personId },
        legalEntityId: hired.legalEntityId,
        data: { personId: hired.personId, legalEntityId: hired.legalEntityId, fieldGroup: 'address', kind: input.kind, effectiveDate: day('2026-11-02'), changeRequestId },
      });
      await recordTestAuditEvent(ctx);
    });
    await publishPersonal(w.t.ctx, { kind: 'correction' });
    await drain(w);
    expect(await rows(w, ofRelationship(hired, 'br.personal_data_filing'))).toEqual([]);
    await publishPersonal(w.t.ctx, { kind: 'change' });
    await drain(w);
    expect((await rows(w, ofRelationship(hired, 'br.personal_data_filing'))).map(row => [row.eventType, row.factDate, row.dueOn])).toEqual([['S-2205', '2026-11-02', '2026-12-15']]);
  });

  it('opens an Organization-defined obligation from a payroll run reported by a producer', async () => {
    const runEvent = defineEventType('payrolltest.run.approved.v1', z.object({ runId: z.string().uuid(), legalEntityId: z.string().uuid(), payDate: LocalDate.schema }));
    const undo = registerProducer({
      code: 'payrolltest.runs',
      area: 'payrolltest',
      subjectKind: 'payroll_run',
      triggers: [defineTrigger(runEvent, 'obligations.payrolltestRunApproved', async (_ctx, event) => [{
        holds: true,
        occurrence: {
          on: 'run', reference: event.data.runId, factDate: event.data.payDate, legalEntityId: event.data.legalEntityId as Id, subjectId: event.data.runId as Id,
          relationshipId: null, personId: null, relationshipKind: null, variant: null,
        },
      }])],
    });
    try {
      await saveDefinition(w.t.ctx, {
        code: 'payslips_published',
        name: 'Publicação dos holerites',
        counterparty: 'Empregados',
        trigger: 'run',
        anchor: 'fact_date',
        rule: { kind: 'relative', amount: 2, unit: 'business_days', direction: 'after', dayKind: 'labour', shift: 'none' },
        completion: 'none',
        activeFrom: day('2026-01-01'),
      });
      const runId = newId();
      const report = defineCommand('test.obligationsRun', async (ctx, input: { runId: Id }) => {
        const opened = await reconcileFacts(ctx, {
          producer: 'payrolltest.runs',
          reports: [{ holds: true, occurrence: { on: 'run', reference: input.runId, factDate: day('2026-11-30'), legalEntityId: w.br, subjectId: input.runId, relationshipId: null, personId: null, relationshipKind: null, variant: null } }],
        });
        if (opened.opened === 0) await recordTestAuditEvent(ctx);
        return opened;
      });
      expect(await report(w.t.ctx, { runId })).toMatchObject({ opened: 1 });
      expect(await report(w.t.ctx, { runId })).toMatchObject({ opened: 0 });
      const opened = await rows(w, row => row.definitionCode === 'org.payslips_published');
      // Two labour days after Monday 30 November 2026.
      expect(opened.map(row => [row.factDate, row.dueOn, row.personId])).toEqual([['2026-11-30', '2026-12-02', null]]);
    }
    finally {
      undo();
    }
  });
});

describe('delivery, evidence and closing by hand', () => {
  let w: World;
  let periodic: ObligationRowView;
  beforeAll(async () => {
    w = await world();
    periodic = (await rows(w, row => row.definitionCode === 'br.periodic_closing' && row.periodReference === '2026-10'))[0]!;
  });

  it('keeps a delivery without a receipt delivered, overdue after the due date, and fulfils it with the receipt', async () => {
    expect(periodic).toMatchObject({ completion: 'receipt', state: 'open', dueOn: '2026-11-13', urgency: 'overdue' });
    const claimed = await expectAuditEvent(w.t, { action: 'obligations.obligation.delivered', subject: { kind: 'obligation', id: periodic.id } }, () =>
      recordAttempt(w.t.ctx, { obligationId: periodic.id, level: 'claimed', deliveredOn: day('2026-11-14'), onBehalfOf: 'Contábil Exemplo' }, { expectedVersion: periodic.version }));
    expect(claimed.state).toBe('delivered');
    const delivered = await obligation(w.t.ctx, { id: periodic.id });
    expect(delivered).toMatchObject({ state: 'delivered', evidence: 'claimed', urgency: 'overdue', deliveredOn: '2026-11-14', daysLate: 1 });

    await rejects(recordAttempt(w.t.ctx, { obligationId: periodic.id, level: 'receipt', deliveredOn: day('2026-11-14') }, { expectedVersion: delivered.version }), 'invalid_input', 'receipt_required');
    await rejects(recordAttempt(w.t.ctx, { obligationId: periodic.id, level: 'claimed', deliveredOn: day('2026-11-20') }, { expectedVersion: delivered.version }), 'invalid_input', 'delivered_in_future');
    await rejects(recordAttempt(w.t.ctx, { obligationId: periodic.id, level: 'claimed', deliveredOn: day('2026-11-14') }, { expectedVersion: 1 }), 'version_conflict');

    await expectAuditEvent(w.t, { action: 'obligations.obligation.fulfilled' }, () =>
      recordAttempt(w.t.ctx, { obligationId: periodic.id, level: 'receipt', receipt: '1.2.202611.0001', deliveredOn: day('2026-11-14') }, { expectedVersion: delivered.version }));
    const fulfilled = await obligation(w.t.ctx, { id: periodic.id });
    expect(fulfilled).toMatchObject({ state: 'fulfilled', evidence: 'receipt', urgency: 'closed', daysLate: 1 });
    expect(fulfilled.attempts.map(attempt => attempt.level)).toEqual(['claimed', 'receipt']);
    await rejects(recordAttempt(w.t.ctx, { obligationId: periodic.id, level: 'claimed', deliveredOn: day('2026-11-14') }, { expectedVersion: fulfilled.version }), 'domain_rule_violated', 'obligation_closed');
  });

  it('records "not applicable" with its reason, refuses to waive a statutory duty, and waives an Organization-defined one', async () => {
    const reinf = (await rows(w, row => row.definitionCode === 'br.efd_reinf' && row.periodReference === '2026-11'))[0]!;
    await rejects(waive(w.t.ctx, { obligationId: reinf.id, reason: 'Sem retenções' }, { expectedVersion: reinf.version }), 'domain_rule_violated', 'not_waivable');
    await rejects(markNotApplicable(w.t.ctx, { obligationId: reinf.id, reason: '' }, { expectedVersion: reinf.version }), 'invalid_input', 'reason_required');
    const marked = await expectAuditEvent(w.t, { action: 'obligations.obligation.not_applicable', reason: 'Sem retenções no período' }, () =>
      markNotApplicable(w.t.ctx, { obligationId: reinf.id, reason: 'Sem retenções no período' }, { expectedVersion: reinf.version }));
    expect(marked.state).toBe('not_applicable');

    await saveDefinition(w.t.ctx, {
      code: 'office_meeting',
      name: 'Reunião mensal com a contabilidade',
      counterparty: 'Contábil Exemplo',
      trigger: 'monthly',
      anchor: 'period_end',
      rule: { kind: 'relative', amount: 0, unit: 'calendar_days', direction: 'after', dayKind: 'labour', shift: 'none' },
      completion: 'none',
      activeFrom: day('2026-01-01'),
    });
    await startObligationsCalendar(w.t.ctx, {});
    const meeting = (await rows(w, row => row.definitionCode === 'org.office_meeting' && row.legalEntityId === w.br && row.periodReference === '2026-11'))[0]!;
    const waived = await expectAuditEvent(w.t, { action: 'obligations.obligation.waived' }, () =>
      waive(w.t.ctx, { obligationId: meeting.id, reason: 'Sem pauta no mês' }, { expectedVersion: meeting.version }));
    expect(waived.state).toBe('waived');
    expect((await worklist(w.t.ctx, { legalEntityIds: [w.br] })).some(row => row.id === meeting.id)).toBe(false);
    expect((await worklist(w.t.ctx, { legalEntityIds: [w.br], states: ['waived'] })).map(row => row.id)).toEqual([meeting.id]);
  });

  it('refuses a caller without the Permission and an unknown obligation', async () => {
    const viewer = await w.t.asUser({ id: 'viewer-only', name: 'Só vê' }, { permissions: ['huvela.obligations.view'] });
    const open = (await worklist(w.t.ctx, {}))[0]!;
    await rejects(recordAttempt(viewer.ctx, { obligationId: open.id, level: 'claimed', deliveredOn: day('2026-11-14') }, { expectedVersion: open.version }), 'no_permission');
    await rejects(obligation(w.t.ctx, { id: newId() }), 'not_found');
    const nobody = await w.t.asUser({ id: 'nobody', name: 'Ninguém' }, { permissions: [] });
    await rejects(worklist(nobody.ctx, {}), 'no_permission');
  });
});

describe('the Agenda', () => {
  it('shows the register\'s items for its families and no longer the pack\'s statutory calendar, before and after the register starts', async () => {
    const w = await world({ start: false });
    const window = { from: day('2026-11-01'), to: day('2026-12-31'), legalEntityIds: [w.br] };
    const before = await agendaItems(w.t.ctx, { ...window, families: ['fgts', 'payroll'] });
    const fgts = before.items.filter(item => item.family === 'fgts');
    // Answered from the register's definitions under the keys the obligations will open with.
    expect(fgts.map(item => [item.key, item.due, item.authoritative])).toEqual([
      [`br.fgts_monthly:period:${w.br}:2026-10`, '2026-11-19', true],
      [`br.fgts_monthly:period:${w.br}:2026-11`, '2026-12-18', true],
    ]);
    expect(before.sources.find(source => source.code === 'obligations.register')).toMatchObject({ status: 'answered', authoritative: true });
    // `payroll` stays with the pack's statutory calendar.
    expect(before.items.some(item => item.family === 'payroll' && item.authoritative === false)).toBe(true);

    await startObligationsCalendar(w.t.ctx, { from: day('2026-10-01') });
    const opened = (await worklist(w.t.ctx, {})).find(row => row.definitionCode === 'br.fgts_monthly' && row.periodReference === '2026-10')!;
    await recordAttempt(w.t.ctx, { obligationId: opened.id, level: 'claimed', deliveredOn: day('2026-11-13') }, { expectedVersion: opened.version });
    const after = await agendaItems(w.t.ctx, { ...window, families: ['fgts'] });
    const item = after.items.find(entry => entry.key === `br.fgts_monthly:period:${w.br}:2026-10`)!;
    // Delivered on the processor's word without the payment proof: still open, with its evidence named.
    expect(item).toMatchObject({ completion: 'open', link: `/huvela/obligations/${opened.id}`, evidence: { label: 'huvela.obligations.register.evidence.claimed' } });
    expect(after.items.filter(entry => entry.family === 'fgts')).toHaveLength(2);
  });
});

describe('audit and isolation', () => {
  it('records the opening of every obligation and keeps each Organization\'s obligations to itself', async () => {
    const w = await world();
    const actions = (await auditEventsOf(w.t)).map(event => event.action);
    expect(actions).toEqual(expect.arrayContaining(['obligations.calendar.started', 'obligations.calendar.generated', 'obligations.obligation.opened']));
    const other = await w.t.otherOrganization({ permissions: 'all' });
    await grantFor(other, other, { capabilities: OBLIGATIONS });
    expect(await worklist(other.ctx, { includeClosed: true })).toEqual([]);
    const mine = (await worklist(w.t.ctx, {}))[0]!;
    await rejects(obligation(other.ctx, { id: mine.id }), 'not_found');
    expect(await obligationsFor(w.t.ctx, { personId: newId() })).toEqual([]);
  });
});

describe('Journey Actions', () => {
  it('does not treat an ending without register coverage as completed filing or payment', async () => {
    const w = await world({ start: false });
    await grantFor(w.t, w.t, { capabilities: ['huvela.journeys.view', 'huvela.journeys.manage'] });
    const worker = await hire(w, { start: '2026-09-01' });
    await move(w.t.ctx, { hired: worker, type: 'termination', effectiveDate: '2026-12-01', reasonCode: 'resignation', changes: { status: { status: 'ended' } } });
    await drain(w);
    const { journeyId } = await openJourney(w.t.ctx, {
      kind: 'offboarding', relationshipId: worker.id, trigger: { kind: 'manual', ref: 'ending-without-register' },
      referenceDates: { last_day_worked: day('2026-11-30'), termination_date: day('2026-11-30') },
    });
    expect((await journey(w.t.ctx, { id: journeyId })).items).toEqual(expect.arrayContaining([
      expect.objectContaining({ actionKey: 'payroll.termination_settlement', actionStatus: 'open' }),
      expect.objectContaining({ actionKey: 'payroll.termination_filing', actionStatus: 'open' }),
    ]));
  });
  it('keeps offboarding duties and filing open until the ending and its evidence exist', async () => {
    const w = await world();
    const unregister = registerDefaults('documents', documentDefaults);
    try {
      await ensureDefaults(w.t.ctx);
    }
    finally {
      unregister();
    }
    await grantFor(w.t, w.t, { capabilities: ['huvela.journeys.view', 'huvela.journeys.manage', 'huvela.documents.view', 'huvela.documents.manage'] });
    const worker = await hire(w, { start: '2026-09-01' });
    const input = {
      kind: 'offboarding' as const, relationshipId: worker.id, trigger: { kind: 'manual' as const, ref: 'wave-two-termination' },
      referenceDates: { last_day_worked: day('2026-11-30'), termination_date: day('2026-11-30') },
    };
    const { journeyId } = await openJourney(w.t.ctx, input);
    expect(await openJourney(w.t.ctx, input)).toMatchObject({ journeyId, created: false });
    const read = async () => (await journey(w.t.ctx, { id: journeyId })).items;
    const expectStatus = async (settlement: string, filing: string) => {
      expect(await read()).toEqual(expect.arrayContaining([
        expect.objectContaining({ actionKey: 'payroll.termination_settlement', actionStatus: settlement }),
        expect.objectContaining({ actionKey: 'payroll.termination_filing', actionStatus: filing }),
      ]));
    };
    await expectStatus('open', 'open');
    await move(w.t.ctx, { hired: worker, type: 'termination', effectiveDate: '2026-12-01', reasonCode: 'resignation', changes: { status: { status: 'ended' } } });
    await drain(w);
    const termination = await rows(w, row => row.relationshipId === worker.id && row.params.event === 'termination');
    expect(termination).toHaveLength(3);
    await expectStatus('open', 'open');
    const filing = termination.find(row => row.definitionCode === 'br.termination_filing')!;
    await recordAttempt(w.t.ctx, { obligationId: filing.id, level: 'receipt', receipt: '1.1.2299.0001', deliveredOn: day('2026-11-14') }, { expectedVersion: filing.version });
    await expectStatus('open', 'done');
    for (const duty of termination.filter(row => row.id !== filing.id)) {
      const proof = await storeDocument(w.t.ctx, {
        legalEntityId: w.br, personId: worker.personId, relationshipId: worker.id, type: 'other', dataClass: 'employment',
        file: { name: 'comprovante.html', bytes: new TextEncoder().encode('<p>Comprovante fictício.</p>'), generated: 'text/html' },
      });
      expect(await recordAttempt(w.t.ctx, {
        obligationId: duty.id, level: 'document', documentId: proof.id, paymentProof: true, deliveredOn: day('2026-11-14'),
      }, { expectedVersion: duty.version })).toMatchObject({ state: 'fulfilled' });
    }
    await expectStatus('done', 'done');
  });

  it('shows the hire schedule and waits for the filing owner’s receipt on the hiring Journey', async () => {
    const w = await world();
    await grantFor(w.t, w.t, { capabilities: ['huvela.journeys.view', 'huvela.journeys.manage'] });
    const worker = await hire(w, { start: '2026-12-01' });
    await drain(w);
    const input = {
      kind: 'hiring' as const, relationshipId: worker.id, trigger: { kind: 'manual' as const, ref: 'wave-two-admission' },
      referenceDates: { start_date: day('2026-12-01') },
    };
    const { journeyId } = await openJourney(w.t.ctx, input);
    expect(await openJourney(w.t.ctx, input)).toMatchObject({ journeyId, created: false });
    const read = async () => (await journey(w.t.ctx, { id: journeyId })).items;
    expect(await read()).toEqual(expect.arrayContaining([
      expect.objectContaining({ actionKey: 'worktime.schedule_assigned', actionStatus: 'done' }),
      expect.objectContaining({ actionKey: 'payroll.admission_filing', actionStatus: 'open' }),
    ]));
    const [admission] = await rows(w, ofRelationship(worker));
    expect(await rows(w, ofRelationship(worker))).toHaveLength(1);
    await recordAttempt(w.t.ctx, { obligationId: admission!.id, level: 'receipt', receipt: '1.1.2200.0002', deliveredOn: day('2026-11-14') }, { expectedVersion: admission!.version });
    expect((await read()).find(item => item.actionKey === 'payroll.admission_filing')).toMatchObject({ actionStatus: 'done' });
  });

  it('are taken by the journeys area\'s registry, and follow the admission filing from open to done', async () => {
    const w = await world();
    const hired = await hire(w, { start: '2026-12-01' });
    await drain(w);
    const admissionFilingAction = journeyAction('payroll.admission_filing')!;
    expect(admissionFilingAction).toBeDefined();
    {
      const start = defineCommand('test.obligationsJourneyStart', async (ctx, input: { relationshipId: Id }) => {
        const ref = await admissionFilingAction.start(ctx, { journeyId: newId(), itemKey: 'admission_filing', relationshipId: input.relationshipId, params: {} });
        await recordTestAuditEvent(ctx);
        return ref;
      });
      const status = defineQuery('test.obligationsJourneyStatus', (ctx, input: { ref: string }) => admissionFilingAction.status(ctx, input.ref));
      const ref = await start(w.t.ctx, { relationshipId: hired.id });
      // Starting again finds the same obligation: nothing new is opened.
      expect(await start(w.t.ctx, { relationshipId: hired.id })).toBe(ref);
      expect(await rows(w, ofRelationship(hired))).toHaveLength(1);
      expect(await status(w.t.ctx, { ref })).toBe('open');
      const [admission] = await rows(w, ofRelationship(hired));
      await recordAttempt(w.t.ctx, { obligationId: admission!.id, level: 'receipt', receipt: '1.1.2200.0001', deliveredOn: day('2026-11-14') }, { expectedVersion: admission!.version });
      expect(await status(w.t.ctx, { ref })).toBe('done');
      const reverse = defineCommand('test.obligationsJourneyReverse', async (ctx, input: { ref: string }) => {
        const outcome = await admissionFilingAction.reverse(ctx, input.ref, 'Jornada cancelada');
        await recordTestAuditEvent(ctx);
        return outcome;
      });
      // A delivered filing is a person's decision to exclude.
      expect(await reverse(w.t.ctx, { ref })).toBe('needs_human');
    }
  });
});
