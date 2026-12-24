/**
 * Who sees and changes an obligation about a person, as data: the register is reached through
 * Grants only. A Grant over the subject's Legal Entity reads it and records a delivery; one without
 * `employment` reads it without the fact date and may not write; a Grant over another Legal Entity,
 * the line manager and the person themself get nothing. Then the shared access cases of the
 * register's and settings' routes.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import obligationRoute from '../../../server/api/huvela/ui/obligations/[obligationId]/index.get';
import attemptsRoute from '../../../server/api/huvela/ui/obligations/[obligationId]/attempts.post';
import notApplicableRoute from '../../../server/api/huvela/ui/obligations/[obligationId]/not-applicable.post';
import waiveRoute from '../../../server/api/huvela/ui/obligations/[obligationId]/waive.post';
import worklistRoute from '../../../server/api/huvela/ui/obligations/index.get';
import personRoute from '../../../server/api/huvela/ui/obligations/persons/[personId].get';
import calendarRoute from '../../../server/api/huvela/ui/obligations/settings/calendar.post';
import definitionsRoute from '../../../server/api/huvela/ui/obligations/settings/definitions.get';
import saveDefinitionRoute from '../../../server/api/huvela/ui/obligations/settings/definitions.post';
import filersRoute from '../../../server/api/huvela/ui/obligations/settings/filers.get';
import setFilerRoute from '../../../server/api/huvela/ui/obligations/settings/filers.post';
import { PEOPLE_PRODUCER, obligation, reconcileFacts, recordAttempt, saveDefinition, startObligationsCalendar, worklist } from '../../../server/areas/obligations';
import { DATA_CLASSES } from '../../../server/db/schema/columns';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, describeAccessCases, grantFor, linkFor, recordTestAuditEvent, testLegalEntities } from '../../support';

const VIEW = 'huvela.obligations.view';
const MANAGE = 'huvela.obligations.manage';
const d = (text: string) => LocalDate.parse(text);
const START = d('2024-01-02');
let codes = 0;

/** Reports a relationship's admission to the register, as the `people` area's producer does. */
const reportAdmission = defineCommand('test.obligationsReportAdmission', async (ctx, input: { personId: Id; relationshipId: Id; legalEntityId: Id }) => {
  const done = await reconcileFacts(ctx, {
    producer: PEOPLE_PRODUCER,
    reports: [{
      holds: true,
      occurrence: {
        on: 'admission', reference: input.relationshipId, factDate: START, legalEntityId: input.legalEntityId, subjectId: input.relationshipId,
        relationshipId: input.relationshipId, personId: input.personId, relationshipKind: 'employee', variant: null,
      },
    }],
  });
  if (done.opened === 0) await recordTestAuditEvent(ctx);
});

/**
 * An admission duty the Organization defined, opened for a relationship of the fake people port:
 * the register started from 2024, the definition at every Legal Entity.
 */
async function arrangeObligation(t: TestContext, subject?: { personId: Id; relationshipId: Id; legalEntityId: Id }): Promise<{ id: Id; personId: Id; relationshipId: Id; version: number }> {
  const relationship = subject ?? await (async () => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { ...t.people.addRelationship({ name: 'Pessoa da Matriz', legalEntityId: legalEntityId!, start: START }), legalEntityId: legalEntityId! };
  })();
  codes += 1;
  await saveDefinition(t.ctx, {
    code: `welcome_kit_${codes}`,
    name: 'Entrega do kit de boas-vindas',
    counterparty: 'Pessoa admitida',
    trigger: 'admission',
    anchor: 'fact_date',
    rule: { kind: 'relative', amount: 5, unit: 'calendar_days', direction: 'after', dayKind: 'labour', shift: 'none' },
    completion: 'none',
    activeFrom: d('2024-01-01'),
  });
  await startObligationsCalendar(t.ctx, { from: d('2024-01-01') });
  await reportAdmission(t.ctx, relationship);
  const row = (await worklist(t.ctx, {})).find(item => item.relationshipId === relationship.relationshipId);
  if (!row) throw new Error('The admission duty did not open');
  return { id: row.id, personId: relationship.personId, relationshipId: relationship.relationshipId, version: row.version };
}

type Viewer = 'hr' | 'hr_without_employment' | 'other_entity' | 'manager' | 'self';

interface Expected {
  readonly listed: boolean;
  /** The fact date, an `employment` field. */
  readonly factDate: boolean;
  readonly records: 'allowed' | 'no_access' | 'not_found';
}

/** The register's capabilities have no self or manager rule: only a Grant reaches them. */
const CASES: Readonly<Record<Viewer, Expected>> = {
  hr: { listed: true, factDate: true, records: 'allowed' },
  hr_without_employment: { listed: true, factDate: false, records: 'no_access' },
  other_entity: { listed: false, factDate: false, records: 'no_access' },
  manager: { listed: false, factDate: false, records: 'no_access' },
  self: { listed: false, factDate: false, records: 'no_access' },
};

let t: TestContext;
let duty: { id: Id; personId: Id; version: number };
const viewers = new Map<Viewer, TestContext>();

beforeAll(async () => {
  t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: [VIEW, MANAGE] });
  const [legalEntityId, otherLegalEntityId] = await testLegalEntities(t, 2);
  const manager = t.people.addRelationship({ name: 'Gestora Teste', legalEntityId: legalEntityId!, start: START });
  const report = t.people.addRelationship({ name: 'Pessoa Liderada', legalEntityId: legalEntityId!, start: START, managerId: manager.relationshipId });
  duty = await arrangeObligation(t, { ...report, legalEntityId: legalEntityId! });

  const hr = await t.asUser({ id: 'hr-obligations' }, { permissions: [VIEW, MANAGE] });
  await grantFor(t, hr, { capabilities: [VIEW, MANAGE], legalEntityIds: [legalEntityId!] });
  viewers.set('hr', hr);
  const lacking = await t.asUser({ id: 'hr-without-employment' }, { permissions: [VIEW, MANAGE] });
  await grantFor(t, lacking, { capabilities: [VIEW, MANAGE], dataClasses: DATA_CLASSES.filter(item => item !== 'employment') });
  viewers.set('hr_without_employment', lacking);
  const elsewhere = await t.asUser({ id: 'hr-other-entity' }, { permissions: [VIEW, MANAGE] });
  await grantFor(t, elsewhere, { capabilities: [VIEW, MANAGE], legalEntityIds: [otherLegalEntityId!] });
  viewers.set('other_entity', elsewhere);
  for (const [key, personId] of [['manager', manager.personId], ['self', report.personId]] as const) {
    const viewer = await t.asUser({ id: `viewer-${key}` }, { permissions: [VIEW, MANAGE] });
    await linkFor(t, viewer, personId);
    viewers.set(key, viewer);
  }
});

const viewer = (key: Viewer) => viewers.get(key)!;

async function outcome(act: Promise<unknown>): Promise<'allowed' | 'no_access' | 'not_found'> {
  const error = await act.then(() => null, (failure: unknown) => failure);
  if (error === null) return 'allowed';
  if (HuvelaError.is(error, 'no_access')) return 'no_access';
  if (HuvelaError.is(error, 'not_found')) return 'not_found';
  throw error;
}

describe.each(Object.entries(CASES) as [Viewer, Expected][])('what %s gets of an obligation about a person', (key, expected) => {
  it('in the worklist and on its page', async () => {
    const listed = (await worklist(viewer(key).ctx, { includeClosed: true })).find(row => row.id === duty.id);
    expect(listed !== undefined).toBe(expected.listed);
    const read = await obligation(viewer(key).ctx, { id: duty.id }).then(detail => detail, (error: unknown) => error);
    if (!expected.listed) {
      expect(HuvelaError.is(read, 'not_found')).toBe(true);
      return;
    }
    const detail = read as Awaited<ReturnType<typeof obligation>>;
    // A hidden field is `null` and named in `hidden`, with the due-date explanation it would reveal.
    expect(detail.factDate !== null).toBe(expected.factDate);
    expect(detail.hidden.includes('factDate')).toBe(!expected.factDate);
    expect(detail.dueExplanation !== null).toBe(expected.factDate);
  });

  it('when recording a delivery', async () => {
    const current = await obligation(t.ctx, { id: duty.id });
    const result = await outcome(recordAttempt(viewer(key).ctx, { obligationId: duty.id, level: 'claimed', deliveredOn: d('2024-01-05') }, { expectedVersion: current.version }));
    expect(result).toBe(expected.records);
    // The first delivery fulfils the duty (it asks for no evidence); the viewers after HR find it closed.
    if (result === 'allowed') expect((await obligation(t.ctx, { id: duty.id })).state).toBe('fulfilled');
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/obligations/[obligationId]',
  route: obligationRoute,
  arrange: async t => ({ params: { obligationId: (await arrangeObligation(t)).id } }),
  population: { capability: VIEW, arrange: async (t, subject) => ({ request: { params: { obligationId: (await arrangeObligation(t, subject)).id } } }) },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/obligations',
  route: worklistRoute,
  arrange: async (t) => {
    await arrangeObligation(t);
    return { query: {} };
  },
  anotherOrganization: response => expect(response.body).toEqual([]),
  population: { capability: VIEW, expect: 'absent', arrange: async (t, subject) => ({ request: { query: {} }, markers: [(await arrangeObligation(t, subject)).id] }) },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/obligations/persons/[personId]',
  route: personRoute,
  arrange: async t => ({ params: { personId: (await arrangeObligation(t)).personId } }),
  anotherOrganization: response => expect(response.body).toEqual([]),
  population: { capability: VIEW, expect: 'absent', arrange: async (t, subject) => ({ request: { params: { personId: (await arrangeObligation(t, subject)).personId } }, markers: [subject.relationshipId] }) },
});

const versionOf = (arranged: { version: number }) => ({ 'if-match': `"${arranged.version}"` });

describeAccessCases({
  name: 'POST /api/huvela/ui/obligations/[obligationId]/attempts',
  route: attemptsRoute,
  arrange: async (t) => {
    const arranged = await arrangeObligation(t);
    return { method: 'POST', params: { obligationId: arranged.id }, headers: versionOf(arranged), body: { level: 'claimed', deliveredOn: '2024-01-05' } };
  },
  selfWrite: {
    capability: MANAGE,
    arrange: async (t, subject) => {
      const arranged = await arrangeObligation(t, subject);
      return { request: { method: 'POST', params: { obligationId: arranged.id }, headers: versionOf(arranged), body: { level: 'claimed', deliveredOn: '2024-01-05' } } };
    },
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/obligations/[obligationId]/not-applicable',
  route: notApplicableRoute,
  arrange: async (t) => {
    const arranged = await arrangeObligation(t);
    return { method: 'POST', params: { obligationId: arranged.id }, headers: versionOf(arranged), body: { reason: 'Kit entregue em outra ocasião' } };
  },
  selfWrite: {
    capability: MANAGE,
    arrange: async (t, subject) => {
      const arranged = await arrangeObligation(t, subject);
      return { request: { method: 'POST', params: { obligationId: arranged.id }, headers: versionOf(arranged), body: { reason: 'Kit entregue em outra ocasião' } } };
    },
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/obligations/[obligationId]/waive',
  route: waiveRoute,
  arrange: async (t) => {
    const arranged = await arrangeObligation(t);
    return { method: 'POST', params: { obligationId: arranged.id }, headers: versionOf(arranged), body: { reason: 'Admissão sem kit neste mês' } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/obligations/settings/definitions',
  route: definitionsRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { query: { legalEntityId: legalEntityId! } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/obligations/settings/definitions',
  route: saveDefinitionRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return {
      method: 'POST',
      body: {
        code: 'inputs_to_accountant',
        name: 'Envio dos insumos à contabilidade',
        counterparty: 'Contábil Exemplo',
        legalEntityIds: [legalEntityId!],
        trigger: 'monthly',
        anchor: 'period_end',
        rule: { kind: 'last_business_day', months: 0, dayKind: 'labour' },
        completion: 'document',
        activeFrom: '2026-01-01',
      },
    };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/obligations/settings/filers',
  route: filersRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { query: { legalEntityId: legalEntityId! } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/obligations/settings/filers',
  route: setFilerRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { method: 'POST', headers: { 'if-match': '"0"' }, body: { legalEntityId: legalEntityId!, filingFamily: 'non_periodic', filer: 'huvela', from: '2026-11-01' } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/obligations/settings/calendar',
  route: calendarRoute,
  arrange: async () => ({ method: 'POST', body: { from: '2026-11-01' } }),
  // Starting the register is about the caller's own Organization: another one, with no Legal Entity, has nothing to start.
  anotherOrganization: response => expect(response.body).toMatchObject({ code: 'domain_rule_violated', details: { rule: 'no_legal_entity' } }),
});
