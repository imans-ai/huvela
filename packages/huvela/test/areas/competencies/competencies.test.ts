/**
 * The `competencies` area through its entry point (ADR 0103): the library with versions and Company
 * Value references, Proficiency Scales and their comparability, profile rows by scope from a date,
 * `resolveProfile`, `standing`, assessments recorded and withdrawn by source, typed errors and
 * audit events; then who sees assessed levels, as data.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type RecordAssessmentsInput, catalogue, comparableScales, competencyDetail, library, profiles, publishScale, recordAssessments, resolveForJob, resolveProfile, retireCompetency,
  saveCompetency, saveProfileRows, standing, standingHistory, withdrawAssessments,
} from '../../../server/areas/competencies';
import detailRoute from '../../../server/api/huvela/ui/competencies/[id].get';
import historyRoute from '../../../server/api/huvela/ui/competencies/standing-history.get';
import { defaults as competenciesDefaults } from '../../../server/areas/competencies/defaults';
import { competenciesCompetencyVersion, competenciesScaleVersion } from '../../../server/areas/competencies/schema';
import { saveJob, saveJobFamily, saveJobLevel } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { addCatalogItem, deactivateCatalogItem } from '../../../server/kernel/catalog';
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
const day = (text: string) => LocalDate.parse(text);
const SINCE = day('2024-01-01');
const pt = (text: string) => ({ 'pt-br': text });
const LEVELS = ['Básico', 'Em desenvolvimento', 'Proficiente', 'Avançado', 'Referência'].map(name => ({ name: pt(name), anchor: pt(`Atua no nível ${name}.`) }));

/** A test context holding the area's Permissions and a Grant over everyone, with the reference defaults applied. */
async function world(): Promise<TestContext> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: [VIEW, MANAGE] });
  return t;
}

async function scale(t: TestContext, family = 'proficiencia', comparableWithPrevious = false) {
  return publishScale(t.ctx, { family, name: pt('Proficiência'), levels: LEVELS, comparableWithPrevious });
}

async function competency(t: TestContext, code: string, scaleVersionId: Id, extra: { groupCode?: string; companyValue?: string | null } = {}) {
  return saveCompetency(t.ctx, {
    code,
    name: pt(`Competência ${code}`),
    groupCode: extra.groupCode ?? 'behavioural',
    scaleVersionId,
    behaviours: [{ text: pt('Escuta antes de decidir.') }],
    ...(extra.companyValue !== undefined ? { companyValue: extra.companyValue } : {}),
  });
}

/** The calls that may write nothing, inside a command that records its own audit event, as performance's release does. */
const recordInRelease = defineCommand('test.competenciesRecordInRelease', async (ctx, input: RecordAssessmentsInput) => {
  const result = await recordAssessments(ctx, input);
  await recordTestAuditEvent(ctx);
  return result;
});
const withdrawInCancellation = defineCommand('test.competenciesWithdrawInCancellation', async (ctx, input: { source: { kind: 'review_result'; id: Id } }) => {
  const result = await withdrawAssessments(ctx, input);
  await recordTestAuditEvent(ctx);
  return result;
});

describe('the library', () => {
  it('saves a competency and writes a new version on every edit, keeping the old one readable', async () => {
    const t = await world();
    const proficiency = await scale(t);
    const created = await expectAuditEvent(t, { action: 'competencies.competency.created' }, () => competency(t, 'comunicacao', proficiency.id));
    expect(created).toMatchObject({ code: 'COMUNICACAO', state: 'active', version: 1, current: { number: 1, groupCode: 'behavioural' } });
    const behaviour = created.current.behaviours[0]!;
    const revised = await expectAuditEvent(t, { action: 'competencies.competency.revised' }, () => saveCompetency(t.ctx, {
      id: created.id,
      code: 'COMUNICACAO',
      name: pt('Comunicação clara'),
      groupCode: 'behavioural',
      scaleVersionId: proficiency.id,
      behaviours: [{ id: behaviour.id, text: behaviour.text }, { text: pt('Confirma o entendimento.') }],
    }, { expectedVersion: created.version }));
    expect(revised.current).toMatchObject({ number: 2, name: pt('Comunicação clara') });
    expect(revised.current.behaviours[0]?.id).toBe(behaviour.id);
    expect(revised.versions.map(version => version.number)).toEqual([2, 1]);
    const old = await competencyDetail(t.ctx, { id: created.id, version: 1 });
    expect(old.shown.name).toEqual(pt('Competência comunicacao'));
    await expectImmutable(t, competenciesCompetencyVersion);
  });

  it('refuses an identical version, a duplicate code, an unknown group and a retired competency', async () => {
    const t = await world();
    const proficiency = await scale(t);
    const created = await competency(t, 'FEEDBACK', proficiency.id);
    const same = { id: created.id, code: 'FEEDBACK', name: pt('Competência FEEDBACK'), groupCode: 'behavioural', scaleVersionId: proficiency.id, behaviours: created.current.behaviours };
    await expect(saveCompetency(t.ctx, same, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.competencies.errors.nothing_changed' });
    await expect(competency(t, 'feedback', proficiency.id)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'duplicate_code' } });
    await expect(competency(t, 'OUTRA', proficiency.id, { groupCode: 'nothing' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'group_unknown' } });
    await expectAuditEvent(t, { action: 'competencies.competency.retired' }, () => retireCompetency(t.ctx, { id: created.id, reason: 'Fora de uso' }, { expectedVersion: 1 }));
    await expect(saveCompetency(t.ctx, { ...same, name: pt('Outro nome') }, { expectedVersion: 2 })).rejects.toMatchObject({ details: { rule: 'competency_retired' } });
    expect((await library(t.ctx, {})).competencies.map(row => row.code)).toEqual([]);
    expect((await library(t.ctx, { includeRetired: true })).competencies.map(row => row.code)).toEqual(['FEEDBACK']);
  });

  it('files competencies under the starter groups and offers the active ones in the catalogue', async () => {
    const t = await world();
    const proficiency = await scale(t);
    await competency(t, 'TEC-1', proficiency.id, { groupCode: 'technical' });
    const view = await library(t.ctx, {});
    expect(view.groups.map(group => group.code)).toEqual(expect.arrayContaining(['values', 'behavioural', 'technical', 'leadership']));
    expect(view.competencies).toMatchObject([{ code: 'TEC-1', scaleFamily: proficiency.family, scaleName: proficiency.name, scaleNumber: 1 }]);
    expect(await catalogue(t.ctx, {})).toMatchObject([{ code: 'TEC-1', versionNumber: 1, groupCode: 'technical', scaleVersionId: proficiency.id }]);
  });

  it('lets a values competency cite a Company Value, keeps the label shown then, and refuses a retired value', async () => {
    const t = await world();
    const proficiency = await scale(t);
    await addCatalogItem(t.ctx, { kind: 'org.company_value', code: 'juntos', labels: pt('Fazer juntos'), activeFrom: SINCE });
    const retired = await addCatalogItem(t.ctx, { kind: 'org.company_value', code: 'excelencia', labels: pt('Excelência'), activeFrom: SINCE });
    await deactivateCatalogItem(t.ctx, { id: retired.id!, from: day('2025-01-01') });
    const cited = await competency(t, 'JUNTOS', proficiency.id, { groupCode: 'values', companyValue: 'juntos' });
    expect(cited.current.companyValue).toEqual({ code: 'juntos', labels: pt('Fazer juntos'), labelKey: null });
    await expect(competency(t, 'EXCELENCIA', proficiency.id, { groupCode: 'values', companyValue: 'excelencia' })).rejects.toMatchObject({
      code: 'domain_rule_violated',
      details: { rule: 'company_value_retired' },
    });
    await expect(competency(t, 'TECNICA', proficiency.id, { groupCode: 'technical', companyValue: 'juntos' })).rejects.toMatchObject({
      code: 'invalid_input',
      details: { rule: 'company_value_outside_values' },
    });
    const uncited = await competency(t, 'RESPEITO', proficiency.id, { groupCode: 'values' });
    expect(uncited.current.companyValue).toBeNull();
  });
});

describe('Proficiency Scales', () => {
  it('publishes versions of a family, comparable only where the publisher declared it', async () => {
    const t = await world();
    const first = await expectAuditEvent(t, { action: 'competencies.scale.published' }, () => scale(t));
    expect(first).toMatchObject({ family: 'proficiencia', number: 1, comparableWithPrevious: false });
    const second = await scale(t, 'proficiencia', true);
    const third = await scale(t, 'proficiencia', false);
    expect(await comparableScales(t.ctx, { a: first.id, b: second.id })).toBe(true);
    expect(await comparableScales(t.ctx, { a: second.id, b: third.id })).toBe(false);
    expect(await scale(t, 'nova', true)).toMatchObject({ number: 1, comparableWithPrevious: false });
    await expectImmutable(t, competenciesScaleVersion);
  });
});

interface Architecture {
  readonly t: TestContext;
  readonly proficiency: Id;
  readonly ids: Readonly<Record<'COMUNICACAO' | 'SEGURANCA' | 'LIDERANCA' | 'QUALIDADE', Id>>;
  readonly familyId: Id;
  readonly levelId: Id;
  readonly jobId: Id;
  readonly legalEntityId: Id;
}

async function architecture(): Promise<Architecture> {
  const t = await world();
  const proficiency = (await scale(t)).id;
  const ids = {
    COMUNICACAO: (await competency(t, 'COMUNICACAO', proficiency)).id,
    SEGURANCA: (await competency(t, 'SEGURANCA', proficiency)).id,
    LIDERANCA: (await competency(t, 'LIDERANCA', proficiency, { groupCode: 'leadership' })).id,
    QUALIDADE: (await competency(t, 'QUALIDADE', proficiency, { groupCode: 'technical' })).id,
  };
  const family = await saveJobFamily(t.ctx, { code: 'OPS-QUA', name: 'Qualidade', activeFrom: SINCE });
  const level = await saveJobLevel(t.ctx, { code: 'P1', name: 'Profissional I', track: 'individual_contributor', rankInTrack: 3, activeFrom: SINCE });
  const job = await saveJob(t.ctx, { code: 'ANA-QUA', title: 'Analista de Qualidade', familyId: family.id, levelId: level.id, validFrom: SINCE });
  const [legalEntityId] = await testLegalEntities(t, 1);
  return { t, proficiency, ids, familyId: family.id, levelId: level.id, jobId: job.id, legalEntityId: legalEntityId! };
}

describe('profiles and their resolution', () => {
  it('saves profile rows by scope from a date and resolves the most specific level with its source', async () => {
    const a = await architecture();
    const { t, ids } = a;
    await expectAuditEvent(t, { action: 'competencies.profile.created' }, () =>
      saveProfileRows(t.ctx, { scope: { kind: 'organization' }, rows: [{ competencyId: ids.COMUNICACAO, expectedLevel: 2 }, { competencyId: ids.SEGURANCA, expectedLevel: 2 }], validFrom: SINCE }));
    await saveProfileRows(t.ctx, { scope: { kind: 'leadership' }, rows: [{ competencyId: ids.LIDERANCA, expectedLevel: 3 }, { competencyId: ids.COMUNICACAO, expectedLevel: 4 }], validFrom: SINCE });
    await saveProfileRows(t.ctx, { scope: { kind: 'job_family', refId: a.familyId }, rows: [{ competencyId: ids.QUALIDADE, expectedLevel: 2 }], validFrom: SINCE });
    await saveProfileRows(t.ctx, { scope: { kind: 'job_level', refId: a.levelId }, rows: [{ competencyId: ids.QUALIDADE, expectedLevel: 3 }], validFrom: SINCE });
    const job = await saveProfileRows(t.ctx, { scope: { kind: 'job', refId: a.jobId }, rows: [{ competencyId: ids.SEGURANCA, expectedLevel: 4 }], validFrom: SINCE });
    await saveProfileRows(t.ctx, { scope: { kind: 'job', refId: a.jobId }, rows: [{ competencyId: ids.SEGURANCA, expectedLevel: 5 }], validFrom: day('2027-01-01') }, { expectedVersion: job.version });

    const analyst = t.people.addRelationship({ name: 'Analista Teste', legalEntityId: a.legalEntityId, start: SINCE, jobId: a.jobId });
    const resolved = await resolveProfile(t.ctx, { relationshipId: analyst.relationshipId, date: day('2026-11-14') });
    expect(resolved.facts).toEqual({ jobId: a.jobId, familyId: a.familyId, levelId: a.levelId, leads: false });
    expect(resolved.entries.map(entry => [entry.code, entry.expectedLevel, entry.source.scope.kind])).toEqual([
      ['SEGURANCA', 4, 'job'],
      ['QUALIDADE', 3, 'job_level'],
      ['COMUNICACAO', 2, 'organization'],
    ]);
    expect(resolved.entries[0]?.overridden).toMatchObject([{ scope: { kind: 'organization' }, expectedLevel: 2 }]);
    expect(resolved.entries[0]?.source.scope.label).toBe('Analista de Qualidade');
    const later = await resolveProfile(t.ctx, { relationshipId: analyst.relationshipId, date: day('2027-02-01') });
    expect(later.entries.find(entry => entry.code === 'SEGURANCA')?.expectedLevel).toBe(5);

    const lead = t.people.addRelationship({ name: 'Líder Teste', legalEntityId: a.legalEntityId, start: SINCE, jobId: a.jobId });
    t.people.addRelationship({ name: 'Liderada Teste', legalEntityId: a.legalEntityId, start: SINCE, managerId: lead.relationshipId });
    const led = await resolveProfile(t.ctx, { relationshipId: lead.relationshipId, date: day('2026-11-14') });
    expect(led.facts.leads).toBe(true);
    expect(led.entries.map(entry => [entry.code, entry.expectedLevel, entry.source.scope.kind])).toContainEqual(['COMUNICACAO', 4, 'leadership']);
    expect((await resolveForJob(t.ctx, { jobId: a.jobId, on: day('2026-11-14'), leads: true })).entries.map(entry => entry.code)).toContain('LIDERANCA');
    expect((await profiles(t.ctx, { on: day('2026-11-14') })).map(profile => profile.scope.kind)).toEqual(['organization', 'leadership', 'job_family', 'job_level', 'job']);
  });

  it('refuses scopes org does not offer, a level beyond the scale, and a stale version', async () => {
    const a = await architecture();
    const { t, ids } = a;
    const rows = [{ competencyId: ids.COMUNICACAO, expectedLevel: 2 }];
    await expect(saveProfileRows(t.ctx, { scope: { kind: 'job_family', refId: newId() }, rows, validFrom: SINCE })).rejects.toMatchObject({ details: { rule: 'scope_family_unknown' } });
    await expect(saveProfileRows(t.ctx, { scope: { kind: 'job_level', refId: newId() }, rows, validFrom: SINCE })).rejects.toMatchObject({ details: { rule: 'scope_level_unknown' } });
    await expect(saveProfileRows(t.ctx, { scope: { kind: 'job', refId: newId() }, rows, validFrom: SINCE })).rejects.toMatchObject({ details: { rule: 'scope_job_unknown' } });
    await expect(saveProfileRows(t.ctx, { scope: { kind: 'organization', refId: a.jobId }, rows, validFrom: SINCE })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(saveProfileRows(t.ctx, { scope: { kind: 'organization' }, rows: [{ competencyId: ids.COMUNICACAO, expectedLevel: 6 }], validFrom: SINCE }))
      .rejects.toMatchObject({ details: { rule: 'level_beyond_scale' } });
    await saveProfileRows(t.ctx, { scope: { kind: 'organization' }, rows, validFrom: SINCE });
    await expect(saveProfileRows(t.ctx, { scope: { kind: 'organization' }, rows, validFrom: day('2025-01-01') }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
  });
});

describe('assessments and standing', () => {
  async function assessed() {
    const a = await architecture();
    const { t, ids } = a;
    await saveProfileRows(t.ctx, { scope: { kind: 'organization' }, rows: [{ competencyId: ids.COMUNICACAO, expectedLevel: 3 }, { competencyId: ids.SEGURANCA, expectedLevel: 3 }], validFrom: SINCE });
    const manager = t.people.addRelationship({ name: 'Gestora Teste', legalEntityId: a.legalEntityId, start: SINCE });
    const person = t.people.addRelationship({ name: 'Pessoa Avaliada', legalEntityId: a.legalEntityId, start: SINCE, managerId: manager.relationshipId });
    const versions = await catalogue(t.ctx, {});
    const versionOf = (code: string) => versions.find(entry => entry.code === code)!.versionId;
    return { ...a, manager, person, versionOf };
  }

  it('records levels idempotently per source, supersedes by a newer version, refuses an older one, and withdraws', async () => {
    const { t, person, proficiency, versionOf } = await assessed();
    const source = { kind: 'review_result' as const, id: newId(), version: 1 };
    const levels = [{ competencyVersionId: versionOf('COMUNICACAO'), scaleVersionId: proficiency, level: 2 }, { competencyVersionId: versionOf('SEGURANCA'), scaleVersionId: proficiency, level: 4 }];
    const input = { source, relationshipId: person.relationshipId, assessedOn: day('2026-03-01'), levels };
    const first = await expectAuditEvent(t, { action: 'competencies.assessment.recorded' }, () => recordAssessments(t.ctx, input));
    expect(first).toMatchObject({ written: true });
    expect(first.assessmentIds).toHaveLength(2);
    const again = await recordInRelease(t.ctx, input);
    expect(again).toMatchObject({ written: false, assessmentIds: first.assessmentIds });

    const now = await standing(t.ctx, { relationshipId: person.relationshipId, date: day('2026-11-14') });
    expect(now.assessedHidden).toBe(false);
    expect(now.entries.map(entry => [entry.code, entry.expected?.level, entry.assessed?.level, entry.gap])).toEqual([['COMUNICACAO', 3, 2, -1], ['SEGURANCA', 3, 4, 1]]);

    await recordAssessments(t.ctx, { ...input, source: { ...source, version: 2 }, levels: [{ ...levels[0]!, level: 3 }] });
    const amended = await standing(t.ctx, { relationshipId: person.relationshipId, date: day('2026-11-14') });
    expect(amended.entries.map(entry => [entry.code, entry.assessed?.level ?? null])).toEqual([['COMUNICACAO', 3], ['SEGURANCA', null]]);
    await expect(recordAssessments(t.ctx, input)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'source_version_outdated' } });

    const withdrawn = await expectAuditEvent(t, { action: 'competencies.assessment.withdrawn' }, () =>
      withdrawAssessments(t.ctx, { source: { kind: 'review_result', id: source.id }, reason: 'Avaliação cancelada' }));
    expect(withdrawn).toEqual({ withdrawn: 1 });
    expect((await standing(t.ctx, { relationshipId: person.relationshipId, date: day('2026-11-14') })).entries.every(entry => entry.assessed === null)).toBe(true);
    expect(await withdrawInCancellation(t.ctx, { source: { kind: 'review_result', id: source.id } })).toEqual({ withdrawn: 0 });
  });

  it('computes no gap when the assessed scale is not comparable with the expected one', async () => {
    const { t, person, versionOf } = await assessed();
    const other = await scale(t, 'outra');
    await recordAssessments(t.ctx, {
      source: { kind: 'review_result', id: newId(), version: 1 },
      relationshipId: person.relationshipId,
      assessedOn: day('2026-03-01'),
      levels: [{ competencyVersionId: versionOf('COMUNICACAO'), scaleVersionId: other.id, level: 5 }],
    });
    const view = await standing(t.ctx, { relationshipId: person.relationshipId, date: day('2026-11-14') });
    expect(view.entries.find(entry => entry.code === 'COMUNICACAO')).toMatchObject({ assessed: { level: 5 }, gap: null, incomparable: true });
    const history = await standingHistory(t.ctx, { relationshipId: person.relationshipId, competencyId: (await catalogue(t.ctx, {})).find(entry => entry.code === 'COMUNICACAO')!.id });
    expect(history).toMatchObject([{ level: 5, comparableWithLatest: true }]);
  });

  it('refuses a level beyond the scale, an unknown competency version and a source of another relationship', async () => {
    const { t, person, manager, proficiency, versionOf } = await assessed();
    const base = { source: { kind: 'review_result' as const, id: newId(), version: 1 }, relationshipId: person.relationshipId, assessedOn: day('2026-03-01') };
    await expect(recordAssessments(t.ctx, { ...base, levels: [{ competencyVersionId: versionOf('COMUNICACAO'), scaleVersionId: proficiency, level: 6 }] }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'level_beyond_scale' } });
    await expect(recordAssessments(t.ctx, { ...base, levels: [{ competencyVersionId: newId(), scaleVersionId: proficiency, level: 2 }] }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'competency_version_unknown' } });
    await recordAssessments(t.ctx, { ...base, levels: [{ competencyVersionId: versionOf('COMUNICACAO'), scaleVersionId: proficiency, level: 2 }] });
    await expect(recordAssessments(t.ctx, { ...base, source: { ...base.source, version: 2 }, relationshipId: manager.relationshipId, levels: [] }))
      .rejects.toMatchObject({ details: { rule: 'source_of_another_relationship' } });
    await expect(resolveProfile(t.ctx, { relationshipId: newId(), date: day('2026-11-14') })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('never shows one Organization\'s library to another', async () => {
    const { t } = await assessed();
    const other = await t.otherOrganization();
    expect((await library(other.ctx, {})).competencies).toEqual([]);
  });

  it('writes an audit event for each command of the area', async () => {
    const { t } = await assessed();
    const actions = new Set((await auditEventsOf(t)).map(event => event.action));
    for (const action of ['competencies.scale.published', 'competencies.competency.created', 'competencies.profile.created']) expect(actions).toContain(action);
  });
});

/**
 * Who sees what of a report's standing, as data: the class `performance` is released to the person
 * and their reporting line.
 */
type Viewer = 'hr' | 'hr_without_performance' | 'manager' | 'self' | 'colleague';

const CASES: Readonly<Record<Viewer, { readonly expected: boolean; readonly assessed: 'shown' | 'hidden' | 'none' }>> = {
  hr: { expected: true, assessed: 'shown' },
  hr_without_performance: { expected: true, assessed: 'hidden' },
  manager: { expected: true, assessed: 'shown' },
  self: { expected: true, assessed: 'shown' },
  colleague: { expected: true, assessed: 'none' },
};

describe('access to assessed levels', () => {
  const viewers = new Map<Viewer, TestContext>();
  let relationshipId: Id;

  beforeAll(async () => {
    const a = await architecture();
    const { t, ids } = a;
    await saveProfileRows(t.ctx, { scope: { kind: 'organization' }, rows: [{ competencyId: ids.COMUNICACAO, expectedLevel: 3 }], validFrom: SINCE });
    const manager = t.people.addRelationship({ name: 'Gestora Teste', legalEntityId: a.legalEntityId, start: SINCE });
    const person = t.people.addRelationship({ name: 'Pessoa Avaliada', legalEntityId: a.legalEntityId, start: SINCE, managerId: manager.relationshipId });
    const colleague = t.people.addRelationship({ name: 'Colega Teste', legalEntityId: a.legalEntityId, start: SINCE, managerId: manager.relationshipId });
    relationshipId = person.relationshipId;
    const versionId = (await catalogue(t.ctx, {})).find(entry => entry.code === 'COMUNICACAO')!.versionId;
    await recordAssessments(t.ctx, {
      source: { kind: 'review_result', id: newId(), version: 1 },
      relationshipId,
      assessedOn: day('2026-03-01'),
      levels: [{ competencyVersionId: versionId, scaleVersionId: a.proficiency, level: 4 }],
    });
    viewers.set('hr', t);
    const without = await t.asUser({ id: 'hr-without-performance' }, { permissions: [VIEW] });
    await grantFor(t, without, { capabilities: [VIEW], dataClasses: ['directory', 'employment'] });
    viewers.set('hr_without_performance', without);
    for (const [key, personId] of [['manager', manager.personId], ['self', person.personId], ['colleague', colleague.personId]] as const) {
      const viewer = await t.asUser({ id: `viewer-${key}` }, { permissions: [VIEW] });
      await linkFor(t, viewer, personId);
      viewers.set(key, viewer);
    }
  });

  it.each(Object.entries(CASES) as [Viewer, (typeof CASES)[Viewer]][])('%s', async (key, expected) => {
    const view = await standing(viewers.get(key)!.ctx, { relationshipId, date: day('2026-11-14') });
    const entry = view.entries.find(item => item.code === 'COMUNICACAO');
    expect(entry?.expected?.level ?? null).toBe(expected.expected ? 3 : null);
    expect(entry?.assessed?.level ?? null).toBe(expected.assessed === 'shown' ? 4 : null);
    expect(view.assessedHidden).toBe(expected.assessed === 'hidden');
  });
});

/** A competency with an assessed level of `relationshipId`, for the routes' shared access cases. */
async function assessedSubject(t: TestContext, relationshipId: Id): Promise<{ competencyId: Id }> {
  await ensureDefaults(t.ctx);
  const proficiency = await scale(t);
  const created = await competency(t, 'COMUNICACAO', proficiency.id);
  await recordAssessments(t.ctx, {
    source: { kind: 'review_result', id: newId(), version: 1 },
    relationshipId,
    assessedOn: day('2026-03-01'),
    levels: [{ competencyVersionId: created.current.id, scaleVersionId: proficiency.id, level: 4 }],
  });
  return { competencyId: created.id };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/competencies/[id]',
  route: detailRoute,
  arrange: async (t) => {
    await ensureDefaults(t.ctx);
    const created = await competency(t, 'COMUNICACAO', (await scale(t)).id);
    return { params: { id: created.id } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/competencies/standing-history',
  route: historyRoute,
  arrange: async (t) => {
    const relationship = t.people.addRelationship({ name: 'Pessoa Avaliada', legalEntityId: (await testLegalEntities(t, 1))[0]!, start: SINCE });
    const { competencyId } = await assessedSubject(t, relationship.relationshipId);
    return { query: { relationshipId: relationship.relationshipId, competencyId } };
  },
  anotherOrganization: response => expect(response.body).toEqual([]),
  population: {
    capability: VIEW,
    expect: 'absent',
    arrange: async (t, subject) => {
      const { competencyId } = await assessedSubject(t, subject.relationshipId);
      return { request: { query: { relationshipId: subject.relationshipId, competencyId } }, markers: ['"level":4'] };
    },
  },
  dataClasses: {
    capability: VIEW,
    classes: ['performance'],
    fields: ['level', 'assessedOn', 'source'],
    arrange: async (t, subject) => {
      const { competencyId } = await assessedSubject(t, subject.relationshipId);
      return { request: { query: { relationshipId: subject.relationshipId, competencyId } }, markers: ['"level":4'] };
    },
  },
});
