/**
 * Operation group `observations` of the `competencies` area through the area's entry point (ADR
 * 0120): Observations never change the standing; direct assessments by the line manager or a Grant
 * holder, with their refusals; the person's response; the latest assessment by date; the team
 * matrix without totals; `compare`; Reference People; the hiring hand-over's tags; typed errors and
 * audit events; then who reads what, as data.
 */
import type { PermissionCode } from '@imans/app-kit';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  adoptFromHiring, catalogue, compare, declare, observations, observe, publishScale, recordAssessments, referencePeople, respondToAssessment, saveCompetency,
  saveProfileRows, saveTagMapping, setReferencePerson, standing, tagMappings, teamMatrix,
} from '../../../server/areas/competencies';
import { registerReviewConclusionWatch } from '../../../server/areas/competencies/ports';
import observationsRoute from '../../../server/api/huvela/ui/competencies/observations.get';
import compareRoute from '../../../server/api/huvela/ui/competencies/compare.get';
import teamMatrixRoute from '../../../server/api/huvela/ui/competencies/team-matrix.get';
import { defaults as competenciesDefaults } from '../../../server/areas/competencies/defaults';
import { competenciesObservation } from '../../../server/areas/competencies/schema';
import { saveJob } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defineCommand } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, linkFor, recordTestAuditEvent, testLegalEntities,
} from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('org', orgDefaults);
registerDefaults('competencies', competenciesDefaults);

const VIEW = 'huvela.competencies.view';
const MANAGE = 'huvela.competencies.manage';
const ASSESS = 'huvela.competencies.assess';
const day = (text: string) => LocalDate.parse(text);
const SINCE = day('2024-01-01');
const TODAY = day('2026-11-14');
const pt = (text: string) => ({ 'pt-br': text });
const LEVELS = ['Básico', 'Em desenvolvimento', 'Proficiente', 'Avançado', 'Referência'].map(name => ({ name: pt(name), anchor: pt(`Atua no nível ${name}.`) }));

type Code = 'PRENSA' | 'NORMAS' | 'ATITUDE' | 'SEMTIPO';

interface World {
  readonly t: TestContext;
  readonly legalEntityId: Id;
  readonly proficiency: Id;
  readonly ids: Readonly<Record<Code, Id>>;
  readonly versionOf: (code: Code) => Id;
  readonly head: { personId: Id; relationshipId: Id };
  readonly manager: { personId: Id; relationshipId: Id };
  readonly person: { personId: Id; relationshipId: Id };
  readonly colleague: { personId: Id; relationshipId: Id };
  readonly as: { manager: TestContext; head: TestContext; person: TestContext; colleague: TestContext };
}

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: [VIEW, MANAGE, ASSESS] });
  const proficiency = (await publishScale(t.ctx, { family: 'proficiencia', name: pt('Proficiência'), levels: LEVELS })).id;
  const kinds: Record<Code, 'skill' | 'knowledge' | 'attitude' | null> = { PRENSA: 'skill', NORMAS: 'knowledge', ATITUDE: 'attitude', SEMTIPO: null };
  const ids = {} as Record<Code, Id>;
  for (const code of Object.keys(kinds) as Code[]) {
    ids[code] = (await saveCompetency(t.ctx, { code, name: pt(`Competência ${code}`), kind: kinds[code], groupCode: 'technical', scaleVersionId: proficiency })).id;
  }
  const versions = await catalogue(t.ctx, {});
  const versionOf = (code: Code) => versions.find(entry => entry.code === code)!.versionId;
  const [legalEntityId] = await testLegalEntities(t, 1);
  const head = t.people.addRelationship({ name: 'Diretora Teste', legalEntityId: legalEntityId!, start: SINCE });
  const manager = t.people.addRelationship({ name: 'Gestora Teste', legalEntityId: legalEntityId!, start: SINCE, managerId: head.relationshipId });
  const person = t.people.addRelationship({ name: 'Bruna Operadora', legalEntityId: legalEntityId!, start: SINCE, managerId: manager.relationshipId });
  const colleague = t.people.addRelationship({ name: 'Alan Operador', legalEntityId: legalEntityId!, start: SINCE, managerId: manager.relationshipId });
  const viewer = async (key: string, personId: Id, permissions: PermissionCode[]) => {
    const as = await t.asUser({ id: `viewer-${key}` }, { permissions });
    await linkFor(t, as, personId);
    return as;
  };
  const as = {
    manager: await viewer('manager', manager.personId, [VIEW, ASSESS, 'huvela.team.use', 'huvela.self.use']),
    head: await viewer('head', head.personId, [VIEW, ASSESS, 'huvela.team.use']),
    person: await viewer('person', person.personId, [VIEW, ASSESS, 'huvela.self.use']),
    colleague: await viewer('colleague', colleague.personId, [VIEW, ASSESS]),
  };
  return { t, legalEntityId: legalEntityId!, proficiency, ids, versionOf, head, manager, person, colleague, as };
}

const direct = (w: World, code: Code, level: number, note = 'Opera a prensa sozinha no turno da manhã.', assessedOn: LocalDate | null = null) => ({
  source: { kind: 'direct' as const },
  relationshipId: w.person.relationshipId,
  assessedOn,
  levels: [{ competencyVersionId: w.versionOf(code), level, note }],
});

/** `observe` writes nothing for a record already observed, so the caller's command records its own event, as learning's will. */
const observeInCompletion = defineCommand('test.competenciesObserveInCompletion', async (ctx, input: Parameters<typeof observe>[1]) => {
  const result = await observe(ctx, input);
  await recordTestAuditEvent(ctx);
  return result;
});

describe('Competency Observations', () => {
  it('records an Observation from another area once per record and never changes the standing', async () => {
    const w = await world();
    const input = { personId: w.person.personId, competencyVersionId: w.versionOf('PRENSA'), source: 'learning_completed' as const, ref: { kind: 'learning.training_record', id: newId() }, observedOn: day('2026-10-01') };
    const first = await expectAuditEvent(w.t, { action: 'competencies.observation.recorded' }, () => observe(w.t.ctx, input));
    expect(first.written).toBe(true);
    expect(await observeInCompletion(w.t.ctx, input)).toEqual({ observationId: first.observationId, written: false });
    const view = await standing(w.t.ctx, { relationshipId: w.person.relationshipId, date: TODAY });
    expect(view.entries.filter(entry => entry.assessed !== null)).toEqual([]);
    const read = await observations(w.t.ctx, { personId: w.person.personId });
    expect(read.observations).toMatchObject([{ code: 'PRENSA', source: 'learning_completed', ref: { kind: 'learning.training_record' }, observedOn: '2026-10-01' }]);
    await expect(observe(w.t.ctx, { ...input, source: 'self_declared' as never })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'observation_source_not_allowed' } });
    await expect(observe(w.t.ctx, { ...input, ref: { kind: 'Treino', id: '1' } })).rejects.toMatchObject({ details: { rule: 'observation_ref_invalid' } });
    await expectImmutable(w.t, competenciesObservation);
  });

  it('lets a person declare their own Observation, without a level, seen by their manager', async () => {
    const w = await world();
    const declared = await expectAuditEvent(w.t, { action: 'competencies.observation.recorded' }, () =>
      declare(w.as.person.ctx, { competencyId: w.ids.NORMAS, note: 'Fiz o curso de normas de qualidade por conta própria.' }));
    expect(declared).toMatchObject({ source: 'self_declared', ref: null, observedOn: TODAY, personId: w.person.personId });
    expect((await observations(w.as.manager.ctx, { personId: w.person.personId })).observations.map(row => row.note)).toEqual(['Fiz o curso de normas de qualidade por conta própria.']);
    expect((await standing(w.as.person.ctx, { relationshipId: w.person.relationshipId, date: TODAY })).entries.every(entry => entry.assessed === null)).toBe(true);
    await expect(declare(w.as.person.ctx, { competencyId: w.ids.NORMAS, observedOn: day('2026-12-01') })).rejects.toMatchObject({ details: { rule: 'date_in_future' } });
    await expect(declare(w.t.ctx, { competencyId: w.ids.NORMAS })).rejects.toMatchObject({ code: 'no_access' });
  });
});

describe('direct assessments', () => {
  it('lets the line manager assess a knowledge or skill competency with a note, which the person sees at once', async () => {
    const w = await world();
    const recorded = await expectAuditEvent(w.t, { action: 'competencies.assessment.recorded' }, () => recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 3)));
    expect(recorded).toMatchObject({ source: { kind: 'direct', version: 1 }, written: true });
    const seen = await standing(w.as.person.ctx, { relationshipId: w.person.relationshipId, date: TODAY });
    expect(seen.assessedHidden).toBe(false);
    expect(seen.entries.find(entry => entry.code === 'PRENSA')?.assessed).toMatchObject({
      level: 3,
      source: { kind: 'direct' },
      note: 'Opera a prensa sozinha no turno da manhã.',
      author: 'Gestora Teste',
      response: null,
      assessedOn: TODAY,
    });
  });

  it('refuses oneself, a manager further up, someone outside the line, an attitude, no kind, no note and a future date', async () => {
    const w = await world();
    await expect(recordAssessments(w.as.manager.ctx, { ...direct(w, 'PRENSA', 3), relationshipId: w.manager.relationshipId }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'direct_about_oneself' } });
    await expect(recordAssessments(w.as.head.ctx, direct(w, 'PRENSA', 3))).rejects.toMatchObject({ code: 'no_access', details: { rule: 'competencies.direct_not_line_manager' } });
    await expect(recordAssessments(w.as.colleague.ctx, direct(w, 'PRENSA', 3))).rejects.toMatchObject({ code: 'no_access' });
    await expect(recordAssessments(w.as.manager.ctx, direct(w, 'ATITUDE', 3))).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'direct_kind_not_allowed' } });
    await expect(recordAssessments(w.as.manager.ctx, direct(w, 'SEMTIPO', 3))).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'direct_kind_missing' } });
    await expect(recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 3, '  '))).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'note_required' } });
    await expect(recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 6))).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'level_beyond_scale' } });
    await expect(recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 3, 'Nota.', day('2026-12-01')))).rejects.toMatchObject({ details: { rule: 'date_in_future' } });
  });

  it('lets an HR Grant holder assess, and refuses while a review of the relationship is being concluded', async () => {
    const w = await world();
    expect(await recordAssessments(w.t.ctx, direct(w, 'NORMAS', 2))).toMatchObject({ written: true });
    const unregister = registerReviewConclusionWatch({ concluding: async (_ctx, { relationshipId }) => relationshipId === w.person.relationshipId });
    try {
      await expect(recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 3))).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'review_being_concluded' } });
    }
    finally {
      unregister();
    }
    expect(await recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 3))).toMatchObject({ written: true });
  });

  it('gives the level of the latest assessment by date, whatever its source', async () => {
    const w = await world();
    await recordAssessments(w.t.ctx, {
      source: { kind: 'review_result', id: newId(), version: 1 },
      relationshipId: w.person.relationshipId,
      assessedOn: day('2026-03-01'),
      levels: [{ competencyVersionId: w.versionOf('PRENSA'), scaleVersionId: w.proficiency, level: 2 }],
    });
    await recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 4, 'Assumiu a troca de ferramenta.', day('2026-06-01')));
    await recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 5, 'Registro de janeiro lançado depois.', day('2026-01-10')));
    const view = await standing(w.as.manager.ctx, { relationshipId: w.person.relationshipId, date: TODAY });
    expect(view.entries.find(entry => entry.code === 'PRENSA')?.assessed).toMatchObject({ level: 4, source: { kind: 'direct' }, assessedOn: '2026-06-01' });
    const before = await standing(w.as.manager.ctx, { relationshipId: w.person.relationshipId, date: day('2026-04-01') });
    expect(before.entries.find(entry => entry.code === 'PRENSA')?.assessed).toMatchObject({ level: 2, source: { kind: 'review_result' } });
  });

  it('lets the person respond once to a direct assessment, and nobody else', async () => {
    const w = await world();
    const recorded = await recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 3));
    const assessmentId = recorded.assessmentIds[0]!;
    await expect(respondToAssessment(w.as.manager.ctx, { assessmentId, response: 'Não é meu.' })).rejects.toMatchObject({ code: 'not_found' });
    const response = await expectAuditEvent(w.t, { action: 'competencies.assessment.responded' }, () =>
      respondToAssessment(w.as.person.ctx, { assessmentId, response: 'Concordo; ainda peço apoio na troca de ferramenta.' }));
    expect(response).toMatchObject({ assessmentId, response: 'Concordo; ainda peço apoio na troca de ferramenta.' });
    await expect(respondToAssessment(w.as.person.ctx, { assessmentId, response: 'De novo.' })).rejects.toMatchObject({ details: { rule: 'already_responded' } });
    const seen = await standing(w.as.manager.ctx, { relationshipId: w.person.relationshipId, date: TODAY });
    expect(seen.entries.find(entry => entry.code === 'PRENSA')?.assessed?.response).toBe('Concordo; ainda peço apoio na troca de ferramenta.');
    const released = await recordAssessments(w.t.ctx, {
      source: { kind: 'review_result', id: newId(), version: 1 },
      relationshipId: w.person.relationshipId,
      assessedOn: day('2026-03-01'),
      levels: [{ competencyVersionId: w.versionOf('NORMAS'), scaleVersionId: w.proficiency, level: 2 }],
    });
    await expect(respondToAssessment(w.as.person.ctx, { assessmentId: released.assessmentIds[0]!, response: 'Ok.' })).rejects.toMatchObject({ details: { rule: 'response_only_direct' } });
  });
});

describe('the team matrix', () => {
  it('lists current reports by name against knowledge and skill competencies, with coverage per column and no totals', async () => {
    const w = await world();
    await saveProfileRows(w.t.ctx, { scope: { kind: 'organization' }, rows: [{ competencyId: w.ids.PRENSA, expectedLevel: 2 }, { competencyId: w.ids.ATITUDE, expectedLevel: 3 }], validFrom: SINCE });
    await recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 3));
    await recordAssessments(w.as.manager.ctx, { ...direct(w, 'PRENSA', 1), relationshipId: w.colleague.relationshipId });
    await declare(w.as.person.ctx, { competencyId: w.ids.NORMAS, note: 'Leio as normas da linha.' });

    const matrix = await teamMatrix(w.as.manager.ctx, { managerRelationshipId: w.manager.relationshipId, date: TODAY });
    expect(matrix.columns.map(column => column.code)).toEqual(['NORMAS', 'PRENSA']);
    expect(matrix.rows.map(row => row.name)).toEqual(['Alan Operador', 'Bruna Operadora']);
    const prensa = matrix.columns.findIndex(column => column.code === 'PRENSA');
    expect(matrix.columns[prensa]?.coverage).toEqual({ assessed: 2, expected: 2, met: 1, atOrAbove: [2, 1, 1, 0, 0], threshold: 2 });
    expect(matrix.rows.map(row => row.cells[prensa]?.state)).toEqual(['below', 'met']);
    const normas = matrix.columns.findIndex(column => column.code === 'NORMAS');
    expect(matrix.rows[1]?.cells[normas]).toMatchObject({ state: 'not_assessed', observations: [{ source: 'self_declared' }] });
    expect(matrix.certificationColumns).toBeNull();
    for (const row of matrix.rows) expect(Object.keys(row).sort()).toEqual(['cells', 'certifications', 'name', 'personId', 'relationshipId']);

    await expect(teamMatrix(w.as.person.ctx, { managerRelationshipId: w.manager.relationshipId })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'competencies.not_own_team' } });
    const sorted = await w.as.manager.request(teamMatrixRoute, { query: { managerRelationshipId: w.manager.relationshipId, sort: 'total' } });
    expect(sorted.status).toBe(400);
  });
});

describe('compare', () => {
  it('gives the standing against another Job\'s profile per competency', async () => {
    const w = await world();
    const job = await saveJob(w.t.ctx, { code: 'LID-TUR', title: 'Líder de Turno', validFrom: SINCE });
    await saveProfileRows(w.t.ctx, {
      scope: { kind: 'job', refId: job.id },
      rows: [{ competencyId: w.ids.PRENSA, expectedLevel: 3 }, { competencyId: w.ids.NORMAS, expectedLevel: 2 }, { competencyId: w.ids.ATITUDE, expectedLevel: 2 }],
      validFrom: SINCE,
    });
    await recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 4));
    await recordAssessments(w.as.manager.ctx, direct(w, 'NORMAS', 1, 'Ainda não conhece as normas novas.'));
    const view = await compare(w.as.manager.ctx, { relationshipId: w.person.relationshipId, targetJobId: job.id, date: TODAY });
    expect(Object.fromEntries(view.entries.map(entry => [entry.code, entry.state]))).toEqual({ PRENSA: 'met', NORMAS: 'not_met', ATITUDE: 'not_assessed' });
    await expect(compare(w.as.manager.ctx, { relationshipId: w.person.relationshipId, targetJobId: newId(), date: TODAY })).rejects.toMatchObject({ details: { rule: 'scope_job_unknown' } });
  });
});

describe('Reference People and the hiring hand-over', () => {
  it('lets a person set, confirm and revoke their own label on a knowledge or skill competency', async () => {
    const w = await world();
    const set = await expectAuditEvent(w.t, { action: 'competencies.reference_person.set' }, () => setReferencePerson(w.as.person.ctx, { competencyId: w.ids.PRENSA, reference: true }));
    expect(set).toMatchObject({ code: 'PRENSA', since: TODAY, stale: false });
    await setReferencePerson(w.as.colleague.ctx, { competencyId: w.ids.PRENSA, reference: true });
    expect((await referencePeople(w.t.ctx, { competencyId: w.ids.PRENSA })).map(row => row.name)).toEqual(['Alan Operador', 'Bruna Operadora']);
    expect((await observations(w.as.person.ctx, { personId: w.person.personId })).references.map(row => row.code)).toEqual(['PRENSA']);
    await expect(setReferencePerson(w.as.person.ctx, { competencyId: w.ids.PRENSA, reference: true })).rejects.toMatchObject({ details: { rule: 'nothing_changed' } });
    await expect(setReferencePerson(w.as.person.ctx, { competencyId: w.ids.ATITUDE, reference: true })).rejects.toMatchObject({ details: { rule: 'reference_kind_not_allowed' } });
    await expectAuditEvent(w.t, { action: 'competencies.reference_person.revoked' }, () => setReferencePerson(w.as.person.ctx, { competencyId: w.ids.PRENSA, reference: false }));
    expect((await referencePeople(w.t.ctx, { competencyId: w.ids.PRENSA })).map(row => row.name)).toEqual(['Alan Operador']);
    await expect(setReferencePerson(w.as.person.ctx, { competencyId: w.ids.PRENSA, reference: false })).rejects.toMatchObject({ details: { rule: 'reference_not_set' } });
  });

  it('turns the confirmed tags the Organization mapped into selection Observations, once per hand-over', async () => {
    const w = await world();
    await expectAuditEvent(w.t, { action: 'competencies.tag_mapping.created' }, () => saveTagMapping(w.t.ctx, { tag: 'Prensa Hidráulica', competencyId: w.ids.PRENSA }));
    expect((await tagMappings(w.t.ctx, {})).map(row => [row.tag, row.code])).toEqual([['prensa hidráulica', 'PRENSA']]);
    const ref = { kind: 'recruiting.handover', id: newId() };
    const adopted = await adoptFromHiring(w.t.ctx, { personId: w.person.personId, tags: ['prensa hidráulica', 'Excel'], ref, observedOn: day('2026-09-01') });
    expect(adopted.unmapped).toEqual(['excel']);
    expect(adopted.observationIds).toHaveLength(1);
    const read = await observations(w.t.ctx, { personId: w.person.personId });
    expect(read.observations).toMatchObject([{ code: 'PRENSA', source: 'selection', ref }]);
    await expect(saveTagMapping(w.t.ctx, { tag: 'excel', competencyId: null })).rejects.toMatchObject({ details: { rule: 'tag_not_mapped' } });
  });

  it('writes an audit event for each command of the group', async () => {
    const w = await world();
    await declare(w.as.person.ctx, { competencyId: w.ids.PRENSA });
    await recordAssessments(w.as.manager.ctx, direct(w, 'PRENSA', 3));
    const actions = new Set((await auditEventsOf(w.t)).map(event => event.action));
    for (const action of ['competencies.observation.recorded', 'competencies.assessment.recorded']) expect(actions).toContain(action);
  });
});

/** Who reads a report's Observations: the person, their reporting line, HR with `development`; nobody else. */
type Viewer = 'hr' | 'hr_without_development' | 'manager' | 'head' | 'self' | 'colleague';

const CASES: Readonly<Record<Viewer, 'shown' | 'hidden' | 'none'>> = {
  hr: 'shown',
  hr_without_development: 'hidden',
  manager: 'shown',
  head: 'shown',
  self: 'shown',
  colleague: 'none',
};

describe('access to Observations', () => {
  const viewers = new Map<Viewer, TestContext>();
  let personId: Id;

  beforeAll(async () => {
    const w = await world();
    personId = w.person.personId;
    await declare(w.as.person.ctx, { competencyId: w.ids.PRENSA, note: 'Opero a prensa 4 desde março.' });
    viewers.set('hr', w.t);
    const without = await w.t.asUser({ id: 'hr-without-development' }, { permissions: [VIEW] });
    await grantFor(w.t, without, { capabilities: [VIEW], dataClasses: ['directory', 'employment'] });
    viewers.set('hr_without_development', without);
    viewers.set('manager', w.as.manager);
    viewers.set('head', w.as.head);
    viewers.set('self', w.as.person);
    viewers.set('colleague', w.as.colleague);
  });

  it.each(Object.entries(CASES) as [Viewer, (typeof CASES)[Viewer]][])('%s', async (key, expected) => {
    const view = await observations(viewers.get(key)!.ctx, { personId });
    expect(view.observations.map(row => row.note)).toEqual(expected === 'shown' ? ['Opero a prensa 4 desde março.'] : []);
    expect(view.hidden).toBe(expected === 'hidden');
  });
});

/** An Observation about the subject, for the routes' shared access cases. */
async function observedSubject(t: TestContext, personId: Id): Promise<void> {
  await ensureDefaults(t.ctx);
  const scale = await publishScale(t.ctx, { family: 'proficiencia', name: pt('Proficiência'), levels: LEVELS });
  const created = await saveCompetency(t.ctx, { code: 'PRENSA', name: pt('Prensa'), kind: 'skill', groupCode: 'technical', scaleVersionId: scale.id });
  await observe(t.ctx, { personId, competencyVersionId: created.current.id, source: 'experience', ref: { kind: 'career.participation', id: newId() }, note: 'Projeto 5S na linha 2.', observedOn: day('2026-05-01') });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/competencies/observations',
  route: observationsRoute,
  arrange: async (t) => {
    const relationship = t.people.addRelationship({ name: 'Pessoa Observada', legalEntityId: (await testLegalEntities(t, 1))[0]!, start: SINCE });
    await observedSubject(t, relationship.personId);
    return { query: { personId: relationship.personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ observations: [] }),
  population: {
    capability: VIEW,
    expect: 'absent',
    arrange: async (t, subject) => {
      await observedSubject(t, subject.personId);
      return { request: { query: { personId: subject.personId } }, markers: ['Projeto 5S'] };
    },
  },
  dataClasses: {
    capability: VIEW,
    classes: ['development'],
    fields: ['note', 'observedOn', 'ref'],
    arrange: async (t, subject) => {
      await observedSubject(t, subject.personId);
      return { request: { query: { personId: subject.personId } }, markers: ['Projeto 5S'] };
    },
  },
});

/** A Job whose profile expects a competency the subject was assessed on, for `compare`'s access cases. */
async function comparedSubject(t: TestContext, relationshipId: Id): Promise<{ targetJobId: Id }> {
  await ensureDefaults(t.ctx);
  const scale = await publishScale(t.ctx, { family: 'proficiencia', name: pt('Proficiência'), levels: LEVELS });
  const created = await saveCompetency(t.ctx, { code: 'PRENSA', name: pt('Prensa'), kind: 'skill', groupCode: 'technical', scaleVersionId: scale.id });
  const job = await saveJob(t.ctx, { code: 'LID-TUR', title: 'Líder de Turno', validFrom: SINCE });
  await saveProfileRows(t.ctx, { scope: { kind: 'job', refId: job.id }, rows: [{ competencyId: created.id, expectedLevel: 3 }], validFrom: SINCE });
  await recordAssessments(t.ctx, {
    source: { kind: 'review_result', id: newId(), version: 1 },
    relationshipId,
    assessedOn: day('2026-03-01'),
    levels: [{ competencyVersionId: created.current.id, scaleVersionId: scale.id, level: 4 }],
  });
  return { targetJobId: job.id };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/competencies/compare',
  route: compareRoute,
  arrange: async (t) => {
    const relationship = t.people.addRelationship({ name: 'Pessoa Comparada', legalEntityId: (await testLegalEntities(t, 1))[0]!, start: SINCE });
    const { targetJobId } = await comparedSubject(t, relationship.relationshipId);
    return { query: { relationshipId: relationship.relationshipId, targetJobId } };
  },
  anotherOrganization: response => expect(response.status).toBeGreaterThanOrEqual(400),
  dataClasses: {
    capability: VIEW,
    classes: ['performance'],
    fields: ['assessedOn'],
    arrange: async (t, subject) => {
      const { targetJobId } = await comparedSubject(t, subject.relationshipId);
      return { request: { query: { relationshipId: subject.relationshipId, targetJobId } }, markers: ['"level":4'] };
    },
  },
});
