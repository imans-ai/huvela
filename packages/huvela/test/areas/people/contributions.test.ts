/**
 * What other areas contribute to the `people` area through its entry point: a team summary source
 * counts over the viewer's current reports only, an employment Merge Field renders in a generated
 * Document, and a Movement warning source is asked for its Movement types only and never stops a
 * submission.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  confirmRelationship, createPerson, draftRelationship, facts, movementConsequence, peoplePortAdapter, proposeMovement, registerMovementWarningSource,
  registerTeamSummarySource, submitMovement, teamSummary,
} from '../../../server/areas/people';
import type { MovementProposal } from '../../../server/areas/people/ports';
import summaryRoute from '../../../server/api/huvela/ui/people/team-summary.get';
import { saveUnit } from '../../../server/areas/org';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { createTemplate, generateDocument } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { documentGeneration, documentVersion } from '../../../server/kernel/documents/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { TEST_NOW, type TestContext, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';
import { placementFacts, placementStructure } from './placement';

const day = (text: string) => LocalDate.parse(text);
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view', 'huvela.documents.manage'];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration })));

const cleanups: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (cleanups.length > 0) cleanups.pop()!();
});

/** Serves the people port of every context of `t` from the people area, as the composition root does outside tests. */
function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

async function hire(t: TestContext, input: { legalEntityId: Id; managerId?: Id; start?: string; name: string }): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, {
    civilIdentity: { legalName: `${input.name} Teles ${names}`, givenNames: input.name, familyNames: `Teles ${names}`, birthDate: day('1988-03-04') },
  })).id;
  const placed = await placementFacts(t, input.legalEntityId, input.managerId ? { reporting_line: { mode: 'explicit', managerRelationshipId: input.managerId } } : {});
  const drafted = await draftRelationship(t.ctx, {
    personId, legalEntityId: input.legalEntityId, kind: 'employee', start: day(input.start ?? '2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts: placed,
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId };
}

/** HR (the test user); a boss with a report, the report's own report, someone coming next month and someone else. */
async function world() {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const boss = await hire(t, { legalEntityId: legalEntityId!, name: 'Marta' });
  const report = await hire(t, { legalEntityId: legalEntityId!, managerId: boss.id, name: 'Rui' });
  const second = await hire(t, { legalEntityId: legalEntityId!, managerId: report.id, name: 'Lia' });
  const coming = await hire(t, { legalEntityId: legalEntityId!, managerId: boss.id, start: '2026-12-01', name: 'Caio' });
  const other = await hire(t, { legalEntityId: legalEntityId!, name: 'Olga' });
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  const manager = await t.asUser({ id: 'boss', name: 'Marta Boss' }, { permissions: ['huvela.movements.request', 'huvela.team.use'] });
  await linkFor(t, manager, boss.personId);
  return { t, legalEntityId: legalEntityId!, boss, report, second, coming, other, manager };
}

describe('the team summary', () => {
  it('counts over the current reports only, asks only the sources the viewer may use, and leaves out what says nothing', async () => {
    const w = await world();
    const asked: (readonly Id[])[] = [];
    cleanups.push(registerTeamSummarySource({
      key: 'services.team_requests',
      order: 20,
      count: async (_ctx, { relationshipIds, date }) => {
        asked.push(relationshipIds);
        expect(date).toBe('2026-11-14');
        return { labelKey: 'huvela.services.team.requests', count: relationshipIds.length, to: '/huvela/team/requests' };
      },
    }));
    cleanups.push(registerTeamSummarySource({
      key: 'learning.team_overdue',
      order: 10,
      count: async () => ({ labelKey: 'huvela.learning.team.overdue', count: 2, to: '/huvela/team/learning' }),
    }));
    const unpermitted = vi.fn(async () => ({ labelKey: 'huvela.pay.team.changes', count: 1, to: '/huvela/team/pay' }));
    cleanups.push(registerTeamSummarySource({ key: 'pay.team_changes', permission: 'huvela.pay.manage', count: unpermitted }));
    cleanups.push(registerTeamSummarySource({ key: 'goals.team_none', count: async () => ({ labelKey: 'huvela.goals.team.none', count: 0, to: '/huvela/team/goals' }) }));
    cleanups.push(registerTeamSummarySource({ key: 'safety.team_silent', count: async () => null }));
    cleanups.push(registerTeamSummarySource({
      key: 'career.team_refused',
      count: async () => {
        throw new HuvelaError('unsupported');
      },
    }));

    const summary = await teamSummary(w.manager.ctx, {});
    expect(asked).toEqual([[w.report.id]]);
    expect(unpermitted).not.toHaveBeenCalled();
    expect(summary).toEqual({
      on: '2026-11-14',
      items: [
        { key: 'learning.team_overdue', labelKey: 'huvela.learning.team.overdue', count: 2, to: '/huvela/team/learning' },
        { key: 'services.team_requests', labelKey: 'huvela.services.team.requests', count: 1, to: '/huvela/team/requests' },
      ],
    });
    expect(await w.manager.request(summaryRoute, { method: 'GET' })).toMatchObject({ status: 200, body: { items: [{ key: 'learning.team_overdue' }, { key: 'services.team_requests' }] } });

    // A viewer who manages nobody, and one linked to no Person, are counted for by nobody.
    const plain = await w.t.asUser({ id: 'olga' }, { permissions: ['huvela.team.use'] });
    await linkFor(w.t, plain, w.other.personId);
    expect(await teamSummary(plain.ctx, {})).toEqual({ on: '2026-11-14', items: [] });
    const unlinked = await w.t.asUser({ id: 'nobody' }, { permissions: ['huvela.team.use'] });
    expect(await teamSummary(unlinked.ctx, {})).toEqual({ on: '2026-11-14', items: [] });
    // Asked once by the query and once through the route, never for the two viewers without a team.
    expect(asked).toHaveLength(2);
  });

  it('refuses a source key that does not name its module, and the same key twice', () => {
    expect(() => registerTeamSummarySource({ key: 'requests', count: async () => null })).toThrow(/<module folder>\.<snake_case>/);
    cleanups.push(registerTeamSummarySource({ key: 'services.twice', count: async () => null }));
    expect(() => registerTeamSummarySource({ key: 'services.twice', count: async () => null })).toThrow(/registered twice/);
  });
});

describe('the employment Merge Fields', () => {
  it('fill a generated Document from the relationship\'s record', async () => {
    const w = await world();
    const body = [
      'Declaramos que {{ person.name }} trabalha em {{ legal_entity.name }} como {{ employment.kind }} desde {{ employment.start_date }}{{ employment.end_date }},',
      'matrícula {{ employment.registration_number }}, no cargo de {{ employment.job_title }}, na unidade {{ employment.unit }},',
      'no estabelecimento {{ employment.establishment }}, com {{ employment.weekly_hours }} horas semanais.',
    ].join('\n');
    const template = await createTemplate(w.t.ctx, { code: 'employment_certificate', name: 'Declaração de vínculo', dataClass: 'employment', title: 'Declaração de vínculo', body });
    const generated = await generateDocument(w.t.ctx, { templateId: template.id, relationshipId: w.report.id });

    const recorded = await facts(w.t.ctx, { relationshipId: w.report.id, date: day('2026-11-14') });
    const [generation] = await w.t.db.select().from(documentGeneration).where(eq(documentGeneration.versionId, generated.current!.id));
    expect(generation?.inputSnapshot).toMatchObject({
      'employment.kind': 'empregado',
      'employment.start_date': '2024-01-02',
      'employment.end_date': '',
      'employment.registration_number': recorded.registrationNumber,
      'employment.job_title': 'Analista',
      'employment.unit': 'Grupo Teste',
      'employment.establishment': expect.stringMatching(/^Sede /),
      'employment.weekly_hours': '40',
    });
    expect(recorded.registrationNumber).toBeTruthy();

    const [version] = await w.t.db.select({ key: documentVersion.storageKey }).from(documentVersion)
      .where(and(eq(documentVersion.organizationId, w.t.organization.id), eq(documentVersion.id, generated.current!.id)));
    const stored = await w.t.storage.read(version!.key);
    const html = await new Response(stored!.stream).text();
    expect(html).toContain('no cargo de Analista, na unidade Grupo Teste');
    expect(html).toContain('com 40 horas semanais');
  });

  it('name the relationship kind in the document\'s language', async () => {
    const w = await world();
    const template = await createTemplate(w.t.ctx, { code: 'kind_letter', name: 'Kind', dataClass: 'employment', title: 'Kind', body: 'Kind: {{ employment.kind }}' });
    const generated = await generateDocument(w.t.ctx, { templateId: template.id, relationshipId: w.report.id, language: 'es' });
    const [generation] = await w.t.db.select().from(documentGeneration).where(eq(documentGeneration.versionId, generated.current!.id));
    expect(generation?.inputSnapshot).toMatchObject({ 'employment.kind': 'empleado' });
  });
});

describe('the Movement warning sources', () => {
  it('are asked for their Movement types only, and their warnings never stop a submission', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const unit = await saveUnit(w.t.ctx, { name: 'Qualidade', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
    const seen: MovementProposal[] = [];
    cleanups.push(registerMovementWarningSource({
      key: 'safety.exam_before_change',
      appliesTo: ['job_change'],
      warnings: async (_ctx, proposal) => {
        seen.push(proposal);
        return [{ labelKey: 'huvela.safety.movement.exam_due', params: { days: 10 } }];
      },
    }));
    const transferOnly = vi.fn(async () => [{ labelKey: 'huvela.career.movement.transfer' }]);
    cleanups.push(registerMovementWarningSource({ key: 'career.transfer_note', appliesTo: ['transfer'], warnings: transferOnly }));
    cleanups.push(registerMovementWarningSource({
      key: 'occupational-health.refusing',
      appliesTo: ['job_change'],
      warnings: async () => {
        throw new HuvelaError('unsupported');
      },
    }));

    const changes = { assignment: { unitId: unit.id, jobId: structure.jobId } };
    const input = { relationshipId: w.report.id, type: 'job_change' as const, effectiveDate: day('2026-12-01'), reasonCode: null, changes };
    const consequence = await movementConsequence(w.manager.ctx, input);
    const warning = { severity: 'warning', group: 'movement', field: [], labelKey: 'huvela.safety.movement.exam_due', params: { days: 10 } };
    expect(consequence.findings).toEqual([warning]);
    expect(seen[0]).toMatchObject({ relationshipId: w.report.id, personId: w.report.personId, legalEntityId: w.legalEntityId, type: 'job_change', effectiveDate: '2026-12-01', reasonCode: null });
    expect(seen[0]?.changes).toMatchObject({ assignment: { unitId: unit.id } });
    expect(transferOnly).not.toHaveBeenCalled();

    const proposed = await proposeMovement(w.manager.ctx, input);
    expect(proposed.findings).toEqual([warning]);
    const submitted = await submitMovement(w.manager.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    expect(submitted.state).toBe('pending');
    expect(transferOnly).not.toHaveBeenCalled();
  });

  it('refuses a source without Movement types or with an unknown one', () => {
    expect(() => registerMovementWarningSource({ key: 'safety.none', appliesTo: [], warnings: async () => [] })).toThrow(/Movement types/);
    expect(() => registerMovementWarningSource({ key: 'safety.unknown', appliesTo: ['promotion' as never], warnings: async () => [] })).toThrow(/Movement types/);
    expect(() => registerMovementWarningSource({ key: 'warnings', appliesTo: ['job_change'], warnings: async () => [] })).toThrow(/<module folder>\.<snake_case>/);
  });
});
