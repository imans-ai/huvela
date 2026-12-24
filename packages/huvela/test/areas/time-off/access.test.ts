/**
 * Who sees and writes what about absences (ADR 0032), as data: a line manager sees a report's away
 * dates, and the category only where the type shows it; a colleague sees "away" and nothing else;
 * HR without `health_occupational` neither reads the type of a health absence nor records one; the
 * person sees their own. Then the shared access cases of the routes.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import absenceRoute from '../../../server/api/huvela/ui/time-off/absences/[absenceId].get';
import cancelRoute from '../../../server/api/huvela/ui/time-off/absences/[absenceId]/cancel.post';
import listRoute from '../../../server/api/huvela/ui/time-off/absences.get';
import recordRoute from '../../../server/api/huvela/ui/time-off/absences.post';
import personRoute from '../../../server/api/huvela/ui/time-off/persons/[personId]/absences.get';
import typesRoute from '../../../server/api/huvela/ui/time-off/types.get';
import saveTypeRoute from '../../../server/api/huvela/ui/time-off/types.post';
import { absence, absenceOverlay, absences, recordAbsence } from '../../../server/areas/time-off';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, createTestContext, describeAccessCases, grantFor, linkFor, testLegalEntities } from '../../support';

const VIEW = 'huvela.time_off.view';
const MANAGE = 'huvela.time_off.manage';
const d = (text: string) => LocalDate.parse(text);
const ON_VACATION = d('2026-12-05');
const ON_SICK_LEAVE = d('2027-01-10');

type Viewer = 'hr' | 'hr_time_only' | 'manager' | 'colleague' | 'self';

/** What each viewer gets about the report's vacation (category shown) and sickness (dates only). */
interface Expected {
  readonly listed: boolean;
  /** The type itself, a `health_occupational` field. */
  readonly vacationType: boolean;
  readonly sicknessType: boolean;
  /** The type a reader of `time` sees when the type shows it. */
  readonly shownVacation: boolean;
  readonly shownSickness: boolean;
  readonly treatment: boolean;
  /** What the people area's overlay says on a date of each. */
  readonly vacationLabel: string | null;
  readonly sicknessLabel: null;
  readonly recordsSickness: 'allowed' | 'no_access' | 'no_permission';
  readonly recordsMarriage: 'allowed' | 'no_access' | 'no_permission';
}

/**
 * The person reads their own absences through the self rule, which carries `health_occupational`
 * only for a holder of its Host Permission (`huvela.health_occupational.read`, not in the employee
 * Role): with the Permissions of an employee they see their dates and the types that show.
 */
const CASES: Readonly<Record<Viewer, Expected>> = {
  hr: { listed: true, vacationType: true, sicknessType: true, shownVacation: true, shownSickness: false, treatment: true, vacationLabel: 'vacation', sicknessLabel: null, recordsSickness: 'allowed', recordsMarriage: 'allowed' },
  hr_time_only: { listed: true, vacationType: false, sicknessType: false, shownVacation: true, shownSickness: false, treatment: false, vacationLabel: 'vacation', sicknessLabel: null, recordsSickness: 'no_access', recordsMarriage: 'allowed' },
  manager: { listed: true, vacationType: false, sicknessType: false, shownVacation: true, shownSickness: false, treatment: false, vacationLabel: 'vacation', sicknessLabel: null, recordsSickness: 'no_access', recordsMarriage: 'no_access' },
  colleague: { listed: false, vacationType: false, sicknessType: false, shownVacation: false, shownSickness: false, treatment: false, vacationLabel: null, sicknessLabel: null, recordsSickness: 'no_access', recordsMarriage: 'no_access' },
  self: { listed: true, vacationType: false, sicknessType: false, shownVacation: true, shownSickness: false, treatment: false, vacationLabel: 'vacation', sicknessLabel: null, recordsSickness: 'no_access', recordsMarriage: 'no_access' },
};

let t: TestContext;
let report: { personId: Id; relationshipId: Id };
let vacationId: Id;
let sicknessId: Id;
const viewers = new Map<Viewer, TestContext>();

beforeAll(async () => {
  t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: [VIEW, MANAGE] });
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot('time-off-access-test'), 1),
    legalName: 'Empresa de Teste dos Acessos Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const start = d('2024-01-02');
  const manager = t.people.addRelationship({ name: 'Gestora Teste', legalEntityId: entity.id, start });
  report = t.people.addRelationship({ name: 'Pessoa Liderada', legalEntityId: entity.id, start, managerId: manager.relationshipId });
  const colleague = t.people.addRelationship({ name: 'Colega Teste', legalEntityId: entity.id, start, managerId: manager.relationshipId });
  vacationId = (await recordAbsence(t.ctx, { relationshipId: report.relationshipId, typeCode: 'br.vacation', startsOn: d('2026-12-01'), endsOn: d('2026-12-20') })).id;
  sicknessId = (await recordAbsence(t.ctx, { relationshipId: report.relationshipId, typeCode: 'br.sickness', startsOn: d('2027-01-05'), endsOn: d('2027-01-30') })).id;

  viewers.set('hr', t);
  const timeOnly = await t.asUser({ id: 'hr-time-only' }, { permissions: [VIEW, MANAGE] });
  await grantFor(t, timeOnly, { capabilities: [VIEW, MANAGE], dataClasses: ['directory', 'employment', 'time'] });
  viewers.set('hr_time_only', timeOnly);
  // Line managers, colleagues and the person hold the Host Permissions; the access rules decide.
  for (const [key, personId] of [['manager', manager.personId], ['colleague', colleague.personId], ['self', report.personId]] as const) {
    const viewer = await t.asUser({ id: `viewer-${key}` }, { permissions: [VIEW, MANAGE] });
    await linkFor(t, viewer, personId);
    viewers.set(key, viewer);
  }
});

const viewer = (key: Viewer) => viewers.get(key)!;
/** The overlay as the people area calls it: inside a read of the viewer. */
const awayOn = defineQuery('test.absenceOverlay', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate }) => absenceOverlay.away(ctx, input));
/** A month of its own per viewer, so that one viewer's record never overlaps another's. */
const MONTHS: Readonly<Record<Viewer, string>> = { hr: '2027-03', hr_time_only: '2027-04', manager: '2027-05', colleague: '2027-06', self: '2027-07' };

async function outcome(act: Promise<unknown>): Promise<'allowed' | 'no_access' | 'no_permission'> {
  const error = await act.then(() => null, (failure: unknown) => failure);
  if (error === null) return 'allowed';
  if (HuvelaError.is(error, 'no_access')) return 'no_access';
  if (HuvelaError.is(error, 'no_permission')) return 'no_permission';
  throw error;
}

describe.each(Object.entries(CASES) as [Viewer, Expected][])('what %s gets', (key, expected) => {
  it('in the list of the report\'s absences', async () => {
    const rows = (await absences(viewer(key).ctx, { personId: report.personId })).items;
    expect(rows.length > 0).toBe(expected.listed);
    if (!expected.listed) return;
    const vacation = rows.find(row => row.id === vacationId)!;
    const sickness = rows.find(row => row.id === sicknessId)!;
    expect(vacation.type !== null).toBe(expected.vacationType);
    expect(sickness.type !== null).toBe(expected.sicknessType);
    expect(sickness.category !== null).toBe(expected.sicknessType);
    expect(vacation.shownType !== null).toBe(expected.shownVacation);
    expect(sickness.shownType !== null).toBe(expected.shownSickness);
    expect(sickness.startsOn).toBe('2027-01-05');
  });

  it('in the detail of the sickness', async () => {
    const read = await absence(viewer(key).ctx, { absenceId: sicknessId }).then(detail => detail, (error: unknown) => error);
    if (!expected.listed) {
      expect(HuvelaError.is(read, 'not_found')).toBe(true);
      return;
    }
    const detail = read as Awaited<ReturnType<typeof absence>>;
    expect(detail.segments.every(segment => (segment.treatment !== null) === expected.treatment)).toBe(true);
    expect(detail.segments.map(segment => segment.kind)).toEqual(expected.treatment ? ['employer_paid', 'benefit_pending'] : ['main', 'main']);
  });

  it('from the people area\'s overlay: away, with the category only where shown', async () => {
    const onVacation = await awayOn(viewer(key).ctx, { relationshipIds: [report.relationshipId], date: ON_VACATION });
    expect(onVacation.get(report.relationshipId)).toMatchObject({ id: vacationId, coverage: 'full_day', label: expected.vacationLabel });
    const onSickLeave = await awayOn(viewer(key).ctx, { relationshipIds: [report.relationshipId], date: ON_SICK_LEAVE });
    expect(onSickLeave.get(report.relationshipId)).toMatchObject({ id: sicknessId, label: expected.sicknessLabel });
    expect(Object.keys(onSickLeave.get(report.relationshipId)!).sort()).toEqual(['coverage', 'from', 'id', 'label', 'to', 'toIsEstimate']);
  });

  it('when recording', async () => {
    const month = MONTHS[key];
    expect(await outcome(recordAbsence(viewer(key).ctx, { relationshipId: report.relationshipId, typeCode: 'br.sickness', startsOn: d(`${month}-01`), endsOn: d(`${month}-02`) }))).toBe(expected.recordsSickness);
    expect(await outcome(recordAbsence(viewer(key).ctx, { relationshipId: report.relationshipId, typeCode: 'br.marriage', startsOn: d(`${month}-10`), endsOn: d(`${month}-12`) }))).toBe(expected.recordsMarriage);
  });
});

/** A relationship of a fresh Legal Entity of `t`'s Organization, with an annual leave. */
async function arrangeAbsence(t: TestContext, subject?: { relationshipId: Id; personId: Id }) {
  const relationship = subject ?? await (async () => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return t.people.addRelationship({ name: 'Pessoa da Matriz', legalEntityId: legalEntityId!, start: d('2024-01-02') });
  })();
  const recorded = await recordAbsence(t.ctx, { relationshipId: relationship.relationshipId, typeCode: 'generic.annual_leave', startsOn: d('2026-12-01'), endsOn: d('2026-12-04') });
  return { ...relationship, absenceId: recorded.id };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/absences/[absenceId]',
  route: absenceRoute,
  arrange: async t => ({ params: { absenceId: (await arrangeAbsence(t)).absenceId } }),
  population: { capability: VIEW, arrange: async (t, subject) => ({ request: { params: { absenceId: (await arrangeAbsence(t, subject)).absenceId } } }) },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/absences',
  route: listRoute,
  arrange: async (t) => {
    await arrangeAbsence(t);
    return { query: {} };
  },
  anotherOrganization: response => expect(response.body).toEqual({ items: [], truncated: false }),
  population: { capability: VIEW, expect: 'absent', arrange: async (t, subject) => ({ request: { query: { personId: (await arrangeAbsence(t, subject)).personId } } }) },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/persons/[personId]/absences',
  route: personRoute,
  arrange: async t => ({ params: { personId: (await arrangeAbsence(t)).personId } }),
  anotherOrganization: response => expect(response.body).toEqual({ items: [], truncated: false }),
  population: { capability: VIEW, expect: 'absent', arrange: async (t, subject) => ({ request: { params: { personId: (await arrangeAbsence(t, subject)).personId } } }) },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/time-off/absences',
  route: recordRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const relationship = t.people.addRelationship({ name: 'Pessoa da Matriz', legalEntityId: legalEntityId!, start: d('2024-01-02') });
    return { method: 'POST', body: { relationshipId: relationship.relationshipId, typeCode: 'generic.annual_leave', startsOn: '2026-12-01', endsOn: '2026-12-04' } };
  },
  selfWrite: {
    capability: MANAGE,
    arrange: async (_t, subject) => ({ request: { method: 'POST', body: { relationshipId: subject.relationshipId, typeCode: 'generic.annual_leave', startsOn: '2026-12-01', endsOn: '2026-12-04' } } }),
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/time-off/absences/[absenceId]/cancel',
  route: cancelRoute,
  arrange: async t => ({ method: 'POST', params: { absenceId: (await arrangeAbsence(t)).absenceId }, body: { reason: 'Registro em duplicidade' } }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/types',
  route: typesRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { query: { legalEntityId: legalEntityId! } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/time-off/types',
  route: saveTypeRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return {
      method: 'POST',
      body: {
        code: 'team_day',
        legalEntityId: legalEntityId!,
        from: '2026-01-01',
        labels: { 'pt-br': 'Dia do time' },
        attributes: { category: 'other', unit: 'calendar_days', requestMode: 'notification', evidence: 'none', evidenceDocumentType: null, evidenceDeliveryDays: null, partialDays: false, openEnd: false, managerVisibility: 'category', protected: false },
        effects: { pay: 'paid', paidFraction: null, countsAsService: true },
      },
    };
  },
});
