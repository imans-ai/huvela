/**
 * The `structures` group of the `compensation` area through the area's entry point (ADR 0060, ADR
 * 0061): Pay Grades, Job Grade Mappings with the Legal Entity row winning, Pay Plans, Pay
 * Structures with immutable versions (a Change on publish, a Correction with a reason), drafts with
 * uplift, derive, compare and the impact simulation, publication refused on scopes that overlap
 * without containment, `rangeFor` with each reason, the range audiences as data, the Grant-only
 * capabilities, the demo share and the access cases of the routes.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyGradeShortcut, architectureStatus, compareVersions, correctStructureVersion, deriveDraft, discardDraft, getStructure, gradeMappings, listDrafts,
  listGrades, listPayPlans, listStructures, mapJobToGrade, myRange, positionInRange, previewRange, publishStructureVersion, rangeFor, rangesFor,
  registerPayFacts, retireStructure, saveGrade, savePayPlan, saveStructure, saveStructureDraft, setRangeAudiences, simulateDraft, teamPay, upliftDraft,
  type RangeAudience, type StructureContent,
} from '../../../server/areas/compensation';
import { demo as compensationDemo } from '../../../server/areas/compensation/demo';
import { saveJob } from '../../../server/areas/org';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { confirmRelationship, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import { GRANT_ONLY_CAPABILITIES, capabilityRegistrations } from '../../../server/kernel/access';
import type { Context } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { createEstablishment, createLegalEntity, createWorkLocation } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { fragment } from '../../../manifest/compensation';
import { payFactsAdapter } from '../../../server/composition/compensation/structures';
import gradesRoute from '../../../server/api/huvela/ui/compensation/grades.get';
import createGradeRoute from '../../../server/api/huvela/ui/compensation/grades.post';
import changeGradeRoute from '../../../server/api/huvela/ui/compensation/grades/[id].patch';
import structuresRoute from '../../../server/api/huvela/ui/compensation/structures.get';
import structureRoute from '../../../server/api/huvela/ui/compensation/structures/[id].get';
import publishRoute from '../../../server/api/huvela/ui/compensation/drafts/[id]/publish.post';
import myRangeRoute from '../../../server/api/huvela/ui/compensation/me/range.get';
import teamPayRoute from '../../../server/api/huvela/ui/compensation/team/pay.get';
import { type TestContext, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';
import { OPENED, placementFacts, placementStructure, testEstablishment } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const LAST_YEAR = day('2025-11-01');
const THIS_YEAR = day('2026-10-01');
let names = 0;
let numbers = 0;

// The composition registers the adapter over the `pay` area's base pay; a test that replaces it gets it back.
afterEach(() => {
  registerPayFacts(payFactsAdapter);
});

/** Runs `run` as if no area answered `payFacts` yet. */
async function withoutPay<T>(run: () => Promise<T>): Promise<T> {
  registerPayFacts(payFactsAdapter)();
  try {
    return await run();
  }
  finally {
    registerPayFacts(payFactsAdapter);
  }
}

/** Serves the people port from the people area, as the composition root does outside tests. */
function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface World {
  readonly t: TestContext;
  /** A generic-pack entity (EUR) with two Establishments; the second has a plant floor. */
  readonly entity: Id;
  readonly head: Id;
  readonly plantSite: Id;
  readonly floor: Id;
  /** A second generic-pack entity with no structure. */
  readonly other: Id;
  readonly analyst: Id;
  readonly operator: Id;
  readonly marketing: Id;
  readonly g1: Id;
  readonly g2: Id;
  readonly g3: Id;
}

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage'] });
  const [entity, other] = await testLegalEntities(t, 2);
  const head = await testEstablishment(t, entity!);
  numbers += 1;
  const plantSite = (await createEstablishment(t.ctx, { legalEntityId: entity!, registrationNumber: String(700000000 + numbers), openedOn: OPENED, name: 'Fábrica Norte' })).id;
  const floor = (await createWorkLocation(t.ctx, { establishmentId: plantSite, kind: 'plant', name: 'Chão de fábrica' })).id;
  await placementStructure(t);
  const analyst = (await saveJob(t.ctx, { code: 'ANA-QUA', title: 'Analista de Qualidade', validFrom: OPENED })).id;
  const operator = (await saveJob(t.ctx, { code: 'OPE-PRO', title: 'Operador de Produção', validFrom: OPENED })).id;
  const marketing = (await saveJob(t.ctx, { code: 'ANA-MKT', title: 'Analista de Marketing', validFrom: OPENED })).id;
  const g1 = (await saveGrade(t.ctx, { code: 'G1', name: 'Grau 1', sort: 10, activeFrom: OPENED })).id;
  const g2 = (await saveGrade(t.ctx, { code: 'G2', name: 'Grau 2', sort: 20, activeFrom: OPENED })).id;
  const g3 = (await saveGrade(t.ctx, { code: 'G3', name: 'Grau 3', sort: 30, activeFrom: OPENED })).id;
  return { t, entity: entity!, head, plantSite, floor, other: other!, analyst, operator, marketing, g1, g2, g3 };
}

const range = (gradeId: Id, min: string, midpoint: string, max: string) => ({ gradeId, min, midpoint, max, steps: [] });

/** Creates a draft with `content` from `validFrom` and publishes it. */
async function publishContent(ctx: Context, structureId: Id, validFrom: LocalDate, content: StructureContent) {
  const draft = await saveStructureDraft(ctx, { structureId, name: `Tabela ${validFrom}`, validFrom, content });
  return publishStructureVersion(ctx, { id: draft.id }, { expectedVersion: draft.version });
}

/** A structure over the entity (or a narrower scope) with one published version from last year. */
async function structure(w: World, input: { code: string; establishmentIds?: Id[]; workLocationIds?: Id[]; kinds?: ('employee' | 'intern' | 'officer')[]; content?: StructureContent } = { code: 'PT-GERAL' }) {
  const created = await saveStructure(w.t.ctx, {
    code: input.code,
    name: `Estrutura ${input.code}`,
    currency: 'EUR',
    basis: 'monthly',
    referenceWeeklyHours: '40',
    scope: { legalEntityIds: [w.entity], establishmentIds: input.establishmentIds ?? [], workLocationIds: input.workLocationIds ?? [], kinds: input.kinds ?? [] },
  });
  await publishContent(w.t.ctx, created.id, LAST_YEAR, input.content ?? { ranges: [range(w.g1, '1000.00', '1200.00', '1400.00'), range(w.g2, '2000.00', '2400.00', '2800.00')] });
  return created;
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

async function hire(w: World, input: { jobId: Id; establishmentId?: Id; workLocationId?: Id; legalEntityId?: Id; kind?: 'employee' | 'intern'; managerId?: Id; start?: string }): Promise<Hired> {
  names += 1;
  const { t } = w;
  const legalEntityId = input.legalEntityId ?? w.entity;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `Marta Lobo ${names}`, givenNames: 'Marta', familyNames: `Lobo ${names}`, birthDate: day('1990-02-03') } })).id;
  const unitId = (await placementStructure(t)).unitId;
  const facts = await placementFacts(t, legalEntityId, {
    work_setting: { establishmentId: input.establishmentId ?? await testEstablishment(t, legalEntityId), ...(input.workLocationId ? { workLocationId: input.workLocationId } : {}), arrangement: 'on_site' },
    assignment: { unitId, jobId: input.jobId },
    ...(input.managerId ? { reporting_line: { mode: 'explicit', managerRelationshipId: input.managerId } } : {}),
  });
  const contractTerms = input.kind === 'intern'
    ? { contractType: 'fixed_term' as const, plannedEnd: day('2027-12-31'), weeklyHours: 30 }
    : { contractType: 'indefinite' as const, weeklyHours: 20 };
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId, kind: input.kind ?? 'employee', start: day(input.start ?? '2024-01-02'), contractTerms, facts });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId };
}

async function eventsOf(t: TestContext, type: string) {
  return t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, type)));
}

describe('Pay Grades', () => {
  it('are created with an audit event, the code normalised, and refused when a code or an order repeats', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const grade = await expectAuditEvent(t, { action: 'compensation.pay_grade.created', subject: { kind: 'compensation_pay_grade' } }, () =>
      saveGrade(t.ctx, { code: 'g-1', name: 'Grau 1', sort: 10, activeFrom: OPENED }));
    expect(grade).toMatchObject({ code: 'G-1', sort: 10, active: true, jobCount: 0, version: 1 });
    await expect(saveGrade(t.ctx, { code: 'G-1', name: 'Outro', sort: 20 })).rejects.toMatchObject({
      code: 'domain_rule_violated', i18nKey: 'huvela.compensation.structures.errors.duplicate_grade_code', details: { issues: [{ path: ['code'] }] },
    });
    await expect(saveGrade(t.ctx, { code: 'G-2', name: 'Outro', sort: 10 })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.duplicate_grade_sort' });
    await expect(saveGrade(t.ctx, { code: 'G 2', name: 'Outro', sort: 20 })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.compensation.structures.errors.code_format' });
    await expect(saveGrade(t.ctx, { code: 'G-2', name: 'Outro', sort: 0 })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.grade_sort' });
  });

  it('change with the version last read, refuse a stale one, and cannot be retired while a mapping in force uses them', async () => {
    const w = await world();
    const renamed = await expectAuditEvent(w.t, { action: 'compensation.pay_grade.changed', subject: { kind: 'compensation_pay_grade', id: w.g1 } }, () =>
      saveGrade(w.t.ctx, { id: w.g1, code: 'G1', name: 'Grau inicial', sort: 10 }, { expectedVersion: 1 }));
    expect(renamed).toMatchObject({ name: 'Grau inicial', version: 2 });
    await expect(saveGrade(w.t.ctx, { id: w.g1, code: 'G1', name: 'Atrasado', sort: 10 }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED });
    await expect(saveGrade(w.t.ctx, { id: w.g1, code: 'G1', name: 'Grau inicial', sort: 10, activeUntil: day('2027-01-01') }, { expectedVersion: 2 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.compensation.structures.errors.grade_in_use', params: { count: '1' } });
    expect((await listGrades(w.t.ctx, { on: TODAY })).find(grade => grade.id === w.g1)).toMatchObject({ jobCount: 1 });
  });
});

describe('Job Grade Mappings', () => {
  it('map a Job for the Organization and for one Legal Entity, the entity row winning there, with the evidence and an event', async () => {
    const w = await world();
    await structure(w, { code: 'PT-GERAL' });
    await expectAuditEvent(w.t, { action: 'compensation.job_grade_mapping.changed', subject: { kind: 'compensation_job_grade_mapping' } }, () =>
      mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED, method: 'point_factor', result: '412 pontos', evaluatedOn: day('2019-12-01'), note: 'Comitê de cargos' }));
    const own = await mapJobToGrade(w.t.ctx, { jobId: w.analyst, legalEntityId: w.entity, gradeId: w.g2, validFrom: OPENED, method: 'market_pricing' });
    expect(own).toMatchObject({ legalEntityId: w.entity, gradeId: w.g2, method: 'market_pricing' });

    const atEntity = await previewRange(w.t.ctx, { legalEntityId: w.entity, kind: 'employee', jobId: w.analyst, date: TODAY });
    expect(atEntity).toMatchObject({ status: 'found', grade: { code: 'G2' }, min: '2000.00' });
    const view = await gradeMappings(w.t.ctx, { on: TODAY });
    const row = view.rows.find(item => item.jobId === w.analyst)!;
    expect(row.mappings.map(mapping => [mapping.legalEntityId, mapping.gradeCode]).sort()).toEqual([[null, 'G1'], [w.entity, 'G2']].sort());
    expect(row.mappings.find(mapping => mapping.legalEntityId === null)).toMatchObject({ method: 'point_factor', result: '412 pontos', evaluatedOn: '2019-12-01' });
    expect(await eventsOf(w.t, 'compensation.gradeMapping.changed.v1')).toHaveLength(2);

    // From next year the entity row ends: the Organization row applies again there.
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, legalEntityId: w.entity, gradeId: null, validFrom: day('2027-01-01') });
    expect(await previewRange(w.t.ctx, { legalEntityId: w.entity, kind: 'employee', jobId: w.analyst, date: day('2027-01-01') })).toMatchObject({ grade: { code: 'G1' } });
    expect(await previewRange(w.t.ctx, { legalEntityId: w.entity, kind: 'employee', jobId: w.analyst, date: TODAY })).toMatchObject({ grade: { code: 'G2' } });
  });

  it('refuse an unknown or inactive grade, a correction without a reason, and keep a correction with one', async () => {
    const w = await world();
    const later = (await saveGrade(w.t.ctx, { code: 'G9', name: 'Grau 9', sort: 90, activeFrom: day('2027-01-01') })).id;
    await expect(mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: later, validFrom: TODAY })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.grade_inactive' });
    await expect(mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.analyst, validFrom: TODAY })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.grade_unknown' });
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED });
    await expect(mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g2, validFrom: OPENED, kind: 'correction' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.compensation.structures.errors.reason_required' });
    await expectAuditEvent(w.t, { action: 'compensation.job_grade_mapping.corrected', subject: { kind: 'compensation_job_grade_mapping' } }, () =>
      mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g2, validFrom: OPENED, kind: 'correction', reason: 'Enquadramento errado' }));
    expect((await gradeMappings(w.t.ctx, { on: TODAY })).rows.find(item => item.jobId === w.analyst)?.mappings[0]).toMatchObject({ gradeCode: 'G2' });
  });

  it('come from a first-run shortcut, one grade per Job, mapping only Jobs without one', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const quality = await saveJob(t.ctx, { code: 'ANA-QUA', title: 'Analista de Qualidade', validFrom: OPENED });
    await saveJob(t.ctx, { code: 'TEC-MAN', title: 'Técnico de Manutenção', validFrom: OPENED });
    const first = await saveGrade(t.ctx, { code: 'G-ANA-QUA', name: 'Analista', sort: 5, activeFrom: OPENED });
    await mapJobToGrade(t.ctx, { jobId: quality.id, gradeId: first.id, validFrom: OPENED });
    expect(await applyGradeShortcut(t.ctx, { shortcut: 'per_job', validFrom: TODAY })).toEqual({ grades: 1, mappings: 1 });
    expect((await listGrades(t.ctx, { on: TODAY })).map(grade => [grade.code, grade.sort])).toEqual([['G-ANA-QUA', 5], ['G-TEC-MAN', 6]]);
    await expect(applyGradeShortcut(t.ctx, { shortcut: 'per_job', validFrom: TODAY })).rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.shortcut_nothing_to_do' });
  });
});

describe('Pay Plans', () => {
  it('record a job-and-salary plan over structures, refusing an unknown structure and an agreement without its clause', async () => {
    const w = await world();
    const general = await structure(w, { code: 'PT-GERAL' });
    const plan = await expectAuditEvent(w.t, { action: 'compensation.pay_plan.created', subject: { kind: 'compensation_pay_plan' } }, () =>
      savePayPlan(w.t.ctx, { name: 'Plano de Cargos', instrument: 'internal_rule', adoptedOn: OPENED, promotionCriteria: 'merit', visibleToEmployees: true, structureIds: [general.id] }));
    expect(plan).toMatchObject({ name: 'Plano de Cargos', structures: [{ code: 'PT-GERAL' }], visibleToEmployees: true, version: 1 });
    await expect(savePayPlan(w.t.ctx, { name: 'X', instrument: 'internal_rule', adoptedOn: OPENED, promotionCriteria: 'merit', structureIds: [w.g1] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.structure_unknown' });
    await expect(savePayPlan(w.t.ctx, { name: 'X', instrument: 'collective_agreement', adoptedOn: OPENED, promotionCriteria: 'seniority', structureIds: [] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.clause_required' });
    const changed = await savePayPlan(w.t.ctx, { id: plan.id, name: 'Plano de Cargos e Salários', instrument: 'internal_rule', adoptedOn: OPENED, promotionCriteria: 'both', structureIds: [general.id] }, { expectedVersion: 1 });
    expect(changed).toMatchObject({ promotionCriteria: 'both', visibleToEmployees: false, version: 2 });
    expect(await listPayPlans(w.t.ctx, { visibleOnly: true })).toEqual([]);
  });
});

describe('Pay Structures', () => {
  it('take the pack\'s divisor and payments in a year, keep their currency, and need a divisor to compare hours', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const root = fictionalCnpjRoot(`compensation-structures:${t.organization.id}`);
    const brazil = await createLegalEntity(t.ctx, { country: 'BR', taxId: cnpjOf(root, 1), legalName: 'Beta Indústria Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo') });
    const [portugal] = await testLegalEntities(t, 1);
    const scope = (legalEntityId: Id) => ({ legalEntityIds: [legalEntityId], establishmentIds: [], workLocationIds: [], kinds: [] });
    const sp = await expectAuditEvent(t, { action: 'compensation.pay_structure.created', subject: { kind: 'compensation_pay_structure' } }, () =>
      saveStructure(t.ctx, { code: 'br-sp', name: 'São Paulo', currency: 'BRL', basis: 'monthly', referenceWeeklyHours: '44', scope: scope(brazil.id) }));
    expect(sp).toMatchObject({ code: 'BR-SP', monthlyDivisor: '220', paymentsPerYear: 13, referenceMeasure: 'base_only', stepEnforcement: 'envelope', audiences: ['specialists'], current: null });
    const lisbon = await saveStructure(t.ctx, { code: 'PT-LIS', name: 'Lisboa', currency: 'EUR', basis: 'monthly', referenceWeeklyHours: '40', paymentsPerYear: 14, scope: scope(portugal!) });
    expect(lisbon).toMatchObject({ monthlyDivisor: null, paymentsPerYear: 14 });
    await expect(saveStructure(t.ctx, { code: 'PT-H', name: 'Horistas', currency: 'EUR', basis: 'hourly', referenceWeeklyHours: '40', scope: scope(portugal!) }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.divisor_required' });
    await expect(saveStructure(t.ctx, { code: 'PT-X', name: 'Errada', currency: 'BRL', basis: 'monthly', referenceWeeklyHours: '40', scope: scope(portugal!) }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.compensation.structures.errors.scope_currency' });
    await expect(saveStructure(t.ctx, { id: sp.id, code: 'BR-SP', name: 'São Paulo', currency: 'USD', basis: 'monthly', referenceWeeklyHours: '44', scope: scope(brazil.id) }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.currency_immutable' });
    await expect(saveStructure(t.ctx, { code: 'BR-SP', name: 'Outra', currency: 'BRL', basis: 'monthly', referenceWeeklyHours: '44', scope: scope(brazil.id) }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.duplicate_structure_code' });
    await expect(saveStructure(t.ctx, { id: sp.id, code: 'BR-SP', name: 'Atrasada', currency: 'BRL', basis: 'monthly', referenceWeeklyHours: '44', scope: scope(brazil.id) }, { expectedVersion: 7 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('publish a Change from the draft\'s date, keep last year\'s version, and correct one with a reason', async () => {
    const w = await world();
    const general = await structure(w, { code: 'PT-GERAL' });
    const draft = await saveStructureDraft(w.t.ctx, { structureId: general.id, name: 'Tabela 2026', validFrom: THIS_YEAR });
    expect(draft.content.ranges.map(item => item.min)).toEqual(['1000.00', '2000.00']);
    const published = await expectAuditEvent(w.t, { action: 'compensation.pay_structure_version.changed', subject: { kind: 'compensation_pay_structure', id: general.id } }, () =>
      publishStructureVersion(w.t.ctx, { id: draft.id }, { expectedVersion: draft.version }));
    expect(published).toMatchObject({ closedAs: 'published' });
    await expect(saveStructureDraft(w.t.ctx, { id: draft.id, structureId: general.id, name: 'De novo', validFrom: THIS_YEAR }, { expectedVersion: published.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.draft_closed' });

    const detail = await getStructure(w.t.ctx, { id: general.id, on: TODAY });
    expect(detail.versions.map(version => [version.from, version.to, version.kind])).toEqual([['2025-11-01', '2026-10-01', 'change'], ['2026-10-01', null, 'change']]);
    expect(detail.structure.current).toMatchObject({ from: '2026-10-01', gradeCount: 2 });
    expect(await eventsOf(w.t, 'compensation.structureVersion.published.v1')).toHaveLength(2);

    const corrected = { ranges: [range(w.g1, '1100.00', '1250.00', '1400.00'), range(w.g2, '2000.00', '2400.00', '2800.00')] };
    await expect(correctStructureVersion(w.t.ctx, { id: general.id, from: THIS_YEAR, content: corrected, reason: '  ' }, { expectedVersion: detail.structure.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.required' });
    await expect(correctStructureVersion(w.t.ctx, { id: general.id, from: day('2026-10-02'), content: corrected, reason: 'Erro' }, { expectedVersion: detail.structure.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.no_version_from' });
    await expectAuditEvent(w.t, { action: 'compensation.pay_structure_version.corrected', subject: { kind: 'compensation_pay_structure', id: general.id } }, () =>
      correctStructureVersion(w.t.ctx, { id: general.id, from: THIS_YEAR, content: corrected, reason: 'Mínimo do grau 1 digitado errado' }, { expectedVersion: detail.structure.version }));
    const after = await getStructure(w.t.ctx, { id: general.id, on: TODAY });
    expect(after.versions.map(version => [version.from, version.kind, version.reason])).toEqual([['2025-11-01', 'change', null], ['2026-10-01', 'correction', 'Mínimo do grau 1 digitado errado']]);
    expect(await previewRange(w.t.ctx, { legalEntityId: w.entity, kind: 'employee', jobId: w.analyst, date: TODAY })).toMatchObject({ status: 'none', reason: 'no_mapping' });
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED });
    expect(await previewRange(w.t.ctx, { legalEntityId: w.entity, kind: 'employee', jobId: w.analyst, date: TODAY })).toMatchObject({ min: '1100.00', midpoint: '1250.00' });
    expect(await previewRange(w.t.ctx, { legalEntityId: w.entity, kind: 'employee', jobId: w.analyst, date: day('2026-01-15') })).toMatchObject({ min: '1000.00' });
    await expect(publishStructureVersion(w.t.ctx, { id: draft.id }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('refuse to publish a content that breaks a rule, naming the field', async () => {
    const w = await world();
    const general = await saveStructure(w.t.ctx, { code: 'PT-GERAL', name: 'Geral', currency: 'EUR', basis: 'monthly', referenceWeeklyHours: '40', scope: { legalEntityIds: [w.entity], establishmentIds: [], workLocationIds: [], kinds: [] } });
    const draft = await saveStructureDraft(w.t.ctx, { structureId: general.id, name: 'Errada', validFrom: THIS_YEAR, content: { ranges: [range(w.g1, '1500.00', '1200.00', '1400.00')] } });
    await expect(publishStructureVersion(w.t.ctx, { id: draft.id }, { expectedVersion: draft.version })).rejects.toMatchObject({
      code: 'invalid_input', i18nKey: 'huvela.compensation.structures.errors.range_order', details: { issues: [{ path: ['content', 'ranges', '0', 'midpoint'] }] },
    });
  });

  it('refuse a publication while two scopes overlap without either containing the other, naming the other structure', async () => {
    const w = await world();
    await structure(w, { code: 'PT-NORTE', establishmentIds: [w.plantSite] });
    // Set up freely: the plant floor, named without its Establishment, overlaps "Fábrica Norte" without containment.
    const floors = await saveStructure(w.t.ctx, {
      code: 'PT-CHAO', name: 'Chão de fábrica', currency: 'EUR', basis: 'monthly', referenceWeeklyHours: '40',
      scope: { legalEntityIds: [w.entity], establishmentIds: [], workLocationIds: [w.floor], kinds: [] },
    });
    const draft = await saveStructureDraft(w.t.ctx, { structureId: floors.id, name: 'Tabela', validFrom: THIS_YEAR, content: { ranges: [range(w.g1, '900.00', '1000.00', '1100.00')] } });
    await expect(publishStructureVersion(w.t.ctx, { id: draft.id }, { expectedVersion: draft.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.compensation.structures.errors.scope_ambiguous', params: { other: 'Estrutura PT-NORTE' } });
    // A scope contained in the other publishes: the plant floor inside "Fábrica Norte".
    const plant = await saveStructure(w.t.ctx, {
      code: 'PT-NORTE-CHAO', name: 'Norte — chão', currency: 'EUR', basis: 'monthly', referenceWeeklyHours: '40',
      scope: { legalEntityIds: [w.entity], establishmentIds: [w.plantSite], workLocationIds: [w.floor], kinds: [] },
    });
    await publishContent(w.t.ctx, plant.id, THIS_YEAR, { ranges: [range(w.g1, '900.00', '1000.00', '1100.00')] });
    expect((await listStructures(w.t.ctx, { on: TODAY })).map(item => [item.code, item.current?.gradeCount ?? null])).toEqual([['PT-CHAO', null], ['PT-NORTE', 2], ['PT-NORTE-CHAO', 1]]);
  });

  it('set range audiences, always keeping specialists, and retire from a date', async () => {
    const w = await world();
    const general = await structure(w, { code: 'PT-GERAL' });
    const shared = await expectAuditEvent(w.t, { action: 'compensation.pay_structure.audiences_changed', subject: { kind: 'compensation_pay_structure', id: general.id } }, () =>
      setRangeAudiences(w.t.ctx, { id: general.id, audiences: ['everyone', 'own_range'] }, { expectedVersion: 2 }));
    expect(shared.audiences).toEqual(['specialists', 'own_range', 'everyone']);
    await retireStructure(w.t.ctx, { id: general.id, on: day('2027-01-01'), reason: 'Substituída' }, { expectedVersion: shared.version });
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED });
    expect(await previewRange(w.t.ctx, { legalEntityId: w.entity, kind: 'employee', jobId: w.analyst, date: day('2027-01-01') })).toEqual({ status: 'none', reason: 'not_configured' });
    expect((await listStructures(w.t.ctx, { on: day('2027-01-01') }))).toEqual([]);
  });
});

describe('drafts', () => {
  it('uplift with per-grade overrides and rounding, derive another structure × a factor, and compare', async () => {
    const w = await world();
    const general = await structure(w, { code: 'PT-GERAL', establishmentIds: [w.head] });
    const draft = await saveStructureDraft(w.t.ctx, { structureId: general.id, name: 'Reajuste', validFrom: day('2027-04-01') });
    const raised = await expectAuditEvent(w.t, { action: 'compensation.pay_structure_draft.uplifted', subject: { kind: 'compensation_pay_structure_draft', id: draft.id } }, () =>
      upliftDraft(w.t.ctx, { id: draft.id, percent: '5', overrides: { [w.g1]: '7.5' }, rounding: { places: 2, multiple: '10' } }, { expectedVersion: draft.version }));
    expect(raised.content.ranges.map(item => [item.min, item.midpoint, item.max])).toEqual([['1080.00', '1290.00', '1510.00'], ['2100.00', '2520.00', '2940.00']]);
    expect(raised.comparison[0]).toMatchObject({ change: 'changed', delta: { min: '80.00' }, minimumFalls: false });
    await expect(upliftDraft(w.t.ctx, { id: draft.id, percent: 'cinco', rounding: { places: 2 } }, { expectedVersion: raised.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.percent_format' });
    await expect(upliftDraft(w.t.ctx, { id: draft.id, percent: '5', rounding: { places: 2 } }, { expectedVersion: draft.version })).rejects.toMatchObject({ code: 'version_conflict' });

    const north = await saveStructure(w.t.ctx, {
      code: 'PT-NORTE', name: 'Norte', currency: 'EUR', basis: 'monthly', referenceWeeklyHours: '40',
      scope: { legalEntityIds: [w.entity], establishmentIds: [w.plantSite], workLocationIds: [], kinds: [] },
    });
    const derived = await expectAuditEvent(w.t, { action: 'compensation.pay_structure_draft.derived', subject: { kind: 'compensation_pay_structure_draft' } }, () =>
      deriveDraft(w.t.ctx, { structureId: north.id, sourceStructureId: general.id, sourceOn: TODAY, factor: '0.88', rounding: { places: 2, multiple: '10' }, name: 'Norte × 0,88', validFrom: THIS_YEAR }));
    expect(derived.content.ranges.map(item => item.min)).toEqual(['880.00', '1760.00']);
    expect(derived.origin).toMatchObject({ kind: 'derived', factor: '0.88' });
    await expect(deriveDraft(w.t.ctx, { structureId: north.id, sourceStructureId: general.id, sourceOn: day('2020-01-01'), factor: '0.88', rounding: { places: 2 }, name: 'X', validFrom: THIS_YEAR }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.structures.errors.source_has_no_version' });
    await publishStructureVersion(w.t.ctx, { id: derived.id }, { expectedVersion: derived.version });
    // The source moving later leaves the derived values as they were.
    await publishContent(w.t.ctx, general.id, day('2026-11-01'), { ranges: [range(w.g1, '1500.00', '1600.00', '1700.00')] });
    expect((await getStructure(w.t.ctx, { id: north.id, on: TODAY })).versions[0]?.content.ranges[0]?.min).toBe('880.00');

    const deltas = await compareVersions(w.t.ctx, { structureId: general.id, on: TODAY, withOn: day('2026-01-01') });
    expect(deltas.deltas).toEqual([
      expect.objectContaining({ change: 'changed', delta: { min: '500.00', midpoint: '400.00', max: '300.00' } }),
      expect.objectContaining({ change: 'removed', minimumFalls: true }),
    ]);
    const discarded = await expectAuditEvent(w.t, { action: 'compensation.pay_structure_draft.discarded', subject: { kind: 'compensation_pay_structure_draft', id: draft.id } }, () =>
      discardDraft(w.t.ctx, { id: draft.id, reason: 'Proposta recusada' }, { expectedVersion: raised.version }));
    expect(discarded.closedAs).toBe('discarded');
    expect(await listDrafts(w.t.ctx, { structureId: general.id })).toEqual([]);
    expect(await listDrafts(w.t.ctx, { structureId: general.id, includeClosed: true })).toHaveLength(3);
  });

  it('simulate the impact on the workforce per Legal Entity and Establishment, counting people while pay is not recorded', async () => {
    const w = await world();
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED });
    await mapJobToGrade(w.t.ctx, { jobId: w.operator, gradeId: w.g2, validFrom: OPENED });
    const general = await structure(w, { code: 'PT-GERAL' });
    await structure(w, { code: 'PT-NORTE-CHAO', establishmentIds: [w.plantSite], workLocationIds: [w.floor] });
    const analyst = await hire(w, { jobId: w.analyst });
    const operator = await hire(w, { jobId: w.operator, establishmentId: w.plantSite });
    await hire(w, { jobId: w.marketing, establishmentId: w.plantSite });
    await hire(w, { jobId: w.operator, establishmentId: w.plantSite, workLocationId: w.floor });
    await hire(w, { jobId: w.analyst, legalEntityId: w.other });
    const draft = await saveStructureDraft(w.t.ctx, { structureId: general.id, name: 'Reajuste', validFrom: day('2027-01-01') });
    const simulated = await withoutPay(() => simulateDraft(w.t.ctx, { id: draft.id, on: TODAY }, { expectedVersion: draft.version }));
    const unpaid = { belowMinimum: null, aboveMaximum: null, costToMinimumMonthly: null, costToMinimumAnnual: null };
    expect(simulated.simulation).toEqual({
      on: '2026-11-14',
      payStatus: 'unsupported',
      currency: 'EUR',
      population: 3,
      missingInputs: 1,
      ...unpaid,
      groups: [
        { legalEntityId: w.entity, establishmentId: w.head, population: 1, missingInputs: 0, ...unpaid },
        { legalEntityId: w.entity, establishmentId: w.plantSite, population: 2, missingInputs: 1, ...unpaid },
      ].sort((a, b) => a.establishmentId.localeCompare(b.establishmentId)),
    });

    // With pay readable, at 20 hours a week: the analyst's 450 is 900 at full time (100 below G1's
    // minimum), the operator's 1500 is 3000 (above G2's maximum); twelve payments a year.
    const amounts = new Map<Id, string>([[analyst.id, '450.00'], [operator.id, '1500.00']]);
    const unregister = registerPayFacts({
      basePay: async () => new Map(),
      referencePay: async (_ctx, input) => new Map(input.relationshipIds.map(id => [id, amounts.has(id)
        ? { status: 'known' as const, amount: amounts.get(id)!, currency: 'EUR', basis: 'monthly' as const, arrangement: 'fixed' as const, includedComponents: [], asKnownAt: null }
        : { status: 'missing' as const }])),
    });
    try {
      const paid = (await simulateDraft(w.t.ctx, { id: draft.id, on: TODAY }, { expectedVersion: simulated.version })).simulation;
      expect(paid).toMatchObject({
        payStatus: 'read', population: 3, belowMinimum: 1, aboveMaximum: 1, missingInputs: 1, costToMinimumMonthly: '100.00', costToMinimumAnnual: '1200.00',
      });
      expect(paid?.groups.find(group => group.establishmentId === w.head)).toMatchObject({ belowMinimum: 1, costToMinimumMonthly: '100.00' });
    }
    finally {
      unregister();
    }
  });
});

describe('rangeFor', () => {
  it('answers the range of a relationship and of a proposed hire, the most specific structure winning', async () => {
    const w = await world();
    await mapJobToGrade(w.t.ctx, { jobId: w.operator, gradeId: w.g2, validFrom: OPENED });
    await structure(w, { code: 'PT-GERAL' });
    await structure(w, { code: 'PT-NORTE-CHAO', establishmentIds: [w.plantSite], workLocationIds: [w.floor], content: { ranges: [{ gradeId: w.g2, min: '1800.00', midpoint: '1900.00', max: '2000.00', steps: [{ code: 'S1', value: '1800.00' }, { code: 'S2', value: '2000.00' }] }] } });
    const office = await hire(w, { jobId: w.operator });
    const floor = await hire(w, { jobId: w.operator, establishmentId: w.plantSite, workLocationId: w.floor });
    expect(await rangeFor(w.t.ctx, { subject: { relationshipId: office.id }, date: TODAY })).toMatchObject({
      status: 'found', structureCode: 'PT-GERAL', grade: { code: 'G2' }, min: '2000.00', midpoint: '2400.00', max: '2800.00', steps: [], step: null, currency: 'EUR', measure: 'base_only',
    });
    const ranges = await rangesFor(w.t.ctx, { relationshipIds: [office.id, floor.id], date: TODAY });
    expect(ranges.get(floor.id)).toMatchObject({ structureCode: 'PT-NORTE-CHAO', steps: [{ code: 'S1' }, { code: 'S2' }] });
    expect(await rangeFor(w.t.ctx, { subject: { proposedHire: { legalEntityId: w.entity, establishmentId: w.plantSite, workLocationId: w.floor, kind: 'employee', jobId: w.operator } }, date: TODAY }))
      .toMatchObject({ structureCode: 'PT-NORTE-CHAO' });
  });

  it('says why there is no range: kind_not_covered, not_configured, no_mapping', async () => {
    const w = await world();
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED });
    await mapJobToGrade(w.t.ctx, { jobId: w.operator, gradeId: w.g3, validFrom: OPENED });
    await structure(w, { code: 'PT-GERAL' });
    const intern = await hire(w, { jobId: w.analyst, kind: 'intern' });
    const marketing = await hire(w, { jobId: w.marketing });
    const unranged = await hire(w, { jobId: w.operator });
    const elsewhere = await hire(w, { jobId: w.analyst, legalEntityId: w.other });
    const answers = await rangesFor(w.t.ctx, { relationshipIds: [intern.id, marketing.id, unranged.id, elsewhere.id], date: TODAY });
    expect(Object.fromEntries([...answers.values()].map((answer, index) => [index, answer]))).toEqual({
      0: { status: 'none', reason: 'kind_not_covered' },
      1: { status: 'none', reason: 'no_mapping' },
      2: { status: 'none', reason: 'not_configured' },
      3: { status: 'none', reason: 'not_configured' },
    });
    expect(await rangeFor(w.t.ctx, { subject: { proposedHire: { legalEntityId: w.entity, kind: 'contractor', jobId: w.analyst } }, date: TODAY })).toEqual({ status: 'none', reason: 'kind_not_covered' });
    expect(await rangeFor(w.t.ctx, { subject: { proposedHire: { legalEntityId: w.entity, kind: 'employee', jobId: w.analyst } }, date: TODAY })).toMatchObject({ status: 'found', grade: { code: 'G1' } });
    // An intern structure makes the intern's range appear.
    await structure(w, { code: 'PT-EST', kinds: ['intern'], content: { ranges: [range(w.g1, '600.00', '700.00', '800.00')] } });
    expect(await rangeFor(w.t.ctx, { subject: { relationshipId: intern.id }, date: TODAY })).toMatchObject({ structureCode: 'PT-EST', min: '600.00' });
  });

  it('measures Reference Pay at full-time equivalent through payFacts, and answers pay_unsupported until it is registered', async () => {
    const w = await world();
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED });
    await structure(w, { code: 'PT-GERAL' });
    const halfTime = await hire(w, { jobId: w.analyst });
    const marketing = await hire(w, { jobId: w.marketing });
    expect(await withoutPay(() => positionInRange(w.t.ctx, { relationshipIds: [halfTime.id], date: TODAY }))).toEqual([
      expect.objectContaining({ relationshipId: halfTime.id, pay: { status: 'pay_unsupported' } }),
    ]);
    const unregister = registerPayFacts({
      basePay: async () => new Map(),
      referencePay: async (_ctx, input) => new Map(input.relationshipIds.map(id => [id, { status: 'known' as const, amount: '550.00', currency: 'EUR', basis: 'monthly' as const, arrangement: 'fixed' as const, includedComponents: [], asKnownAt: null }])),
    });
    try {
      const [measured, unranged] = await positionInRange(w.t.ctx, { relationshipIds: [halfTime.id, marketing.id], date: TODAY });
      expect(measured?.pay).toEqual({
        status: 'measured',
        contractual: { amount: '550.00', currency: 'EUR', basis: 'monthly' },
        referencePay: '1100.00',
        fteFactor: '2.0000',
        compaRatio: '0.9167',
        rangePosition: '0.2500',
        belowMinimum: false,
        aboveMaximum: false,
        stepCode: null,
      });
      expect(unranged?.pay).toEqual({ status: 'no_range' });
    }
    finally {
      unregister();
    }
  });
});

describe('range audiences, as data', () => {
  /** Who sees a report's range, per audience set: the person themself and their line manager. */
  const CASES: readonly { audiences: RangeAudience[]; self: 'shown' | 'not_shared'; manager: 'shown' | 'not_shared' }[] = [
    { audiences: ['specialists'], self: 'not_shared', manager: 'not_shared' },
    { audiences: ['own_range'], self: 'shown', manager: 'not_shared' },
    { audiences: ['managers_for_reports'], self: 'not_shared', manager: 'shown' },
    { audiences: ['candidates'], self: 'not_shared', manager: 'not_shared' },
    { audiences: ['everyone'], self: 'shown', manager: 'shown' },
    { audiences: ['own_range', 'managers_for_reports'], self: 'shown', manager: 'shown' },
  ];

  it.each(CASES)('$audiences: the person sees $self, the manager $manager', async ({ audiences, self, manager }) => {
    const w = await world();
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED });
    const general = await structure(w, { code: 'PT-GERAL' });
    await setRangeAudiences(w.t.ctx, { id: general.id, audiences }, { expectedVersion: 2 });
    const lead = await hire(w, { jobId: w.analyst });
    const report = await hire(w, { jobId: w.analyst, managerId: lead.id });
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ gaveUp: 0 });
    const person = await w.t.asUser({ id: 'report-user' }, { permissions: ['huvela.self.use'] });
    await linkFor(w.t, person, report.personId);
    const boss = await w.t.asUser({ id: 'lead-user' }, { permissions: ['huvela.team.use'] });
    await linkFor(w.t, boss, lead.personId);

    const mine = await myRange(person.ctx, {});
    expect(mine.rows).toHaveLength(1);
    expect(mine.rows[0]).toMatchObject({ relationshipId: report.id, jobTitle: 'Analista de Qualidade', range: { status: self } });
    if (self === 'shown') expect(mine.rows[0]?.range).toMatchObject({ range: { min: '1000.00', grade: { code: 'G1' } } });
    const team = await teamPay(boss.ctx, {});
    expect(team).toMatchObject({ manages: true, pay: 'supported' });
    expect(team.rows.map(row => [row.relationshipId, row.range.status])).toEqual([[report.id, manager]]);
    expect((await teamPay(person.ctx, {})).manages).toBe(false);
  });

  it('give no range to someone who is not a worker yet', async () => {
    const w = await world();
    const future = await hire(w, { jobId: w.analyst, start: '2027-03-01' });
    const person = await w.t.asUser({ id: 'pre-hire-user' }, { permissions: ['huvela.self.use'] });
    await linkFor(w.t, person, future.personId);
    await expect(myRange(person.ctx, {})).rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.stage' } });
  });
});

describe('the Grant-only capabilities', () => {
  it('cover the compensation fragment except the two self-service capabilities', () => {
    const codes = fragment.permissions.map(permission => permission.code);
    expect(codes.length).toBeGreaterThan(0);
    const registrations = capabilityRegistrations();
    const selfService = new Map([
      ['huvela.total_reward.view_own', 'read'],
      ['huvela.benefit_choices.elect', 'write'],
    ]);
    for (const code of codes) {
      if (selfService.has(code)) continue;
      expect(registrations.find(item => item.code === code), code).toMatchObject({ owner: 'compensation', self: 'none', manager: 'none' });
    }
    for (const [code, self] of selfService) {
      expect(codes).toContain(code);
      expect(GRANT_ONLY_CAPABILITIES as readonly string[]).not.toContain(code);
      expect(registrations.find(item => item.code === code)).toMatchObject({ owner: 'compensation', self, manager: 'none' });
    }
    expect(GRANT_ONLY_CAPABILITIES as readonly string[]).toContain('huvela.compensation_planning.read');
  });
});

describe('the overview', () => {
  it('says what is set up, so range features hide where there is nothing to show', async () => {
    const t = await createTestContext({ permissions: 'all' });
    expect(await architectureStatus(t.ctx, {})).toMatchObject({ grades: 0, structures: 0, rangesReady: false, pay: 'supported' });
    expect(await withoutPay(() => architectureStatus(t.ctx, {}))).toMatchObject({ pay: 'unsupported' });
    const w = await world();
    await mapJobToGrade(w.t.ctx, { jobId: w.analyst, gradeId: w.g1, validFrom: OPENED });
    await structure(w, { code: 'PT-GERAL' });
    expect(await architectureStatus(w.t.ctx, { on: TODAY })).toMatchObject({ grades: 3, mappedJobs: 1, structures: 1, publishedStructures: 1, rangesReady: true });
  });
});

describe('the demo story', () => {
  it('seeds the log\'s grades and mappings, a Pay Plan and the structures of the Brazilian entities and Lisbon, with a simulated draft', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'country', demo: null },
        { module: 'rules', demo: null },
        { module: 'catalog', demo: null },
        { module: 'documents', demo: null },
        { module: 'approvals', demo: null },
        { module: 'access', demo: null },
        { module: 'org', demo: orgDemo },
        { module: 'people', demo: null },
        { module: 'benefits', demo: null },
        { module: 'goals', demo: null },
        { module: 'compensation', demo: compensationDemo },
      ],
    });
    expect((await listGrades(t.ctx, { on: TODAY })).map(grade => grade.code)).toEqual(['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9']);
    const structures = await listStructures(t.ctx, { on: TODAY });
    expect(structures.map(item => item.code)).toEqual(['BR-EST', 'BR-MAO', 'BR-MAO-OPS', 'BR-SP', 'PT-LIS']);
    expect(structures.every(item => item.current !== null)).toBe(true);
    expect(structures.find(item => item.code === 'BR-SP')).toMatchObject({ monthlyDivisor: '220', paymentsPerYear: 13, audiences: ['specialists', 'managers_for_reports'], openDrafts: 1 });
    expect(structures.find(item => item.code === 'PT-LIS')).toMatchObject({ paymentsPerYear: 14, audiences: ['specialists', 'own_range', 'candidates'] });
    const sp = structures.find(item => item.code === 'BR-SP')!;
    expect((await getStructure(t.ctx, { id: sp.id, on: TODAY })).versions).toHaveLength(2);
    const [draft] = await listDrafts(t.ctx, { structureId: sp.id });
    expect(draft?.simulation).toMatchObject({ payStatus: 'read' });
    const mappings = await gradeMappings(t.ctx, { on: TODAY });
    expect(mappings.rows.filter(row => row.mappings.length > 0)).toHaveLength(15);
    expect(mappings.rows.filter(row => row.mappings.some(mapping => mapping.evaluatedOn !== null))).toHaveLength(3);
    expect(await listPayPlans(t.ctx, {})).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Access cases of the routes

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/grades',
  route: gradesRoute,
  arrange: async (t) => {
    await saveGrade(t.ctx, { code: 'G1', name: 'Grau 1', sort: 10 });
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/compensation/grades',
  route: createGradeRoute,
  arrange: async () => ({ method: 'POST', body: { code: 'G1', name: 'Grau 1', sort: 10 } }),
  anotherOrganization: response => expect(response.status).toBe(201),
});

describeAccessCases({
  name: 'PATCH /api/huvela/ui/compensation/grades/[id]',
  route: changeGradeRoute,
  arrange: async (t) => {
    const grade = await saveGrade(t.ctx, { code: 'G1', name: 'Grau 1', sort: 10 });
    return { method: 'PATCH', params: { id: grade.id }, body: { code: 'G1', name: 'Grau inicial', sort: 10 } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/structures',
  route: structuresRoute,
  arrange: async (t) => {
    const [entity] = await testLegalEntities(t, 1);
    await saveStructure(t.ctx, { code: 'PT', name: 'Geral', currency: 'EUR', basis: 'monthly', referenceWeeklyHours: '40', scope: { legalEntityIds: [entity!], establishmentIds: [], workLocationIds: [], kinds: [] } });
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/structures/[id]',
  route: structureRoute,
  arrange: async (t) => {
    const [entity] = await testLegalEntities(t, 1);
    const created = await saveStructure(t.ctx, { code: 'PT', name: 'Geral', currency: 'EUR', basis: 'monthly', referenceWeeklyHours: '40', scope: { legalEntityIds: [entity!], establishmentIds: [], workLocationIds: [], kinds: [] } });
    return { params: { id: created.id } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/compensation/drafts/[id]/publish',
  route: publishRoute,
  arrange: async (t) => {
    const [entity] = await testLegalEntities(t, 1);
    const grade = await saveGrade(t.ctx, { code: 'G1', name: 'Grau 1', sort: 10 });
    const created = await saveStructure(t.ctx, { code: 'PT', name: 'Geral', currency: 'EUR', basis: 'monthly', referenceWeeklyHours: '40', scope: { legalEntityIds: [entity!], establishmentIds: [], workLocationIds: [], kinds: [] } });
    const draft = await saveStructureDraft(t.ctx, { structureId: created.id, name: 'Tabela', validFrom: THIS_YEAR, content: { ranges: [range(grade.id, '1', '2', '3')] } });
    return { method: 'POST', params: { id: draft.id }, body: {} };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/me/range',
  route: myRangeRoute,
  arrange: async () => ({}),
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { rows: [] } }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/team/pay',
  route: teamPayRoute,
  arrange: async () => ({}),
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { manages: false, rows: [] } }),
});
