/**
 * Job architecture of the `org` area's `structure` group through the area's entry point (ADR 0060):
 * Job Families and family groups, Job Levels on Career Tracks, the family, level and description on
 * a Job version, the architecture of a Job as of a date with its typical next Jobs, the occupation
 * group a pack reads, the ladder generator, the import sheets from validation to revert, the demo
 * share and the access cases of the routes.
 */
import { describe, expect, it } from 'vitest';
import {
  generateLadder, getJob, jobArchitecture, jobArchitectures, listJobFamilies, listJobLevels, listJobs, occupationGroups, registerOrgUsage,
  saveJob, saveJobFamily, saveJobLevel,
} from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import type { Context } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { COMMIT_JOB, type RunView, VALIDATE_JOB, commitRun, getRun, previewRun, registerImportJobs, revertRun, startRun, validateRun } from '../../../server/kernel/import';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import familiesRoute from '../../../server/api/huvela/ui/org/job-families.get';
import createFamilyRoute from '../../../server/api/huvela/ui/org/job-families.post';
import changeFamilyRoute from '../../../server/api/huvela/ui/org/job-families/[id].patch';
import levelsRoute from '../../../server/api/huvela/ui/org/job-levels.get';
import createLevelRoute from '../../../server/api/huvela/ui/org/job-levels.post';
import changeLevelRoute from '../../../server/api/huvela/ui/org/job-levels/[id].patch';
import architectureRoute from '../../../server/api/huvela/ui/org/jobs/[id]/architecture.get';
import ladderRoute from '../../../server/api/huvela/ui/org/jobs/ladder.post';
import { type TestContext, createTestContext, describeAccessCases, expectAuditEvent, grantFor } from '../../support';

registerDefaults('org', orgDefaults);

const day = (text: string) => LocalDate.parse(text);
const OPENED = day('2020-01-01');

interface World {
  readonly t: TestContext;
  readonly brazil: Id;
  readonly portugal: Id;
}

async function world(t?: TestContext): Promise<World> {
  const context = t ?? await createTestContext({ permissions: 'all' });
  await ensureDefaults(context.ctx);
  const brazil = await createLegalEntity(context.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`org-architecture-test:${context.organization.id}`), 1),
    legalName: 'Alfa Teste Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const portugal = await createLegalEntity(context.ctx, {
    country: 'PT', taxId: '500000000', legalName: 'Alfa Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  return { t: context, brazil: brazil.id, portugal: portugal.id };
}

/** Operations › Quality, and Technology alone; P1, P2 and M1 at the comparable rank of P2. */
async function architecture(ctx: Context) {
  const operations = await saveJobFamily(ctx, { code: 'OPS', name: 'Operações', activeFrom: OPENED });
  const quality = await saveJobFamily(ctx, { code: 'OPS-QUA', name: 'Qualidade', parentId: operations.id, activeFrom: OPENED });
  const technology = await saveJobFamily(ctx, { code: 'TEC', name: 'Tecnologia', activeFrom: OPENED });
  const p1 = await saveJobLevel(ctx, { code: 'P1', name: 'Profissional I', track: 'individual_contributor', rankInTrack: 1, comparableRank: 3, activeFrom: OPENED });
  const p2 = await saveJobLevel(ctx, { code: 'P2', name: 'Profissional II', track: 'individual_contributor', rankInTrack: 2, comparableRank: 4, activeFrom: OPENED });
  const m1 = await saveJobLevel(ctx, { code: 'M1', name: 'Coordenação', track: 'management', rankInTrack: 1, comparableRank: 4, activeFrom: OPENED });
  return { operations, quality, technology, p1, p2, m1 };
}

describe('Job Families', () => {
  it('keep family groups and their families, two tiers at most, with an audit event', async () => {
    const { t } = await world();
    const operations = await expectAuditEvent(t, { action: 'org.job_family.created', subject: { kind: 'org_job_family' } }, () =>
      saveJobFamily(t.ctx, { code: 'ops', name: 'Operações', activeFrom: OPENED }));
    expect(operations).toMatchObject({ code: 'OPS', parentId: null, isGroup: false, active: true, version: 1 });
    const quality = await saveJobFamily(t.ctx, { code: 'OPS-QUA', name: 'Qualidade', parentId: operations.id, activeFrom: OPENED });
    expect(quality).toMatchObject({ parentId: operations.id, parentName: 'Operações' });
    expect((await listJobFamilies(t.ctx, {})).map(family => [family.code, family.isGroup])).toEqual([['OPS', true], ['OPS-QUA', false]]);
    await expect(saveJobFamily(t.ctx, { code: 'OPS-QUA-IN', name: 'Inspeção', parentId: quality.id }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.org.structure.errors.job_family_two_tiers', details: { issues: [{ path: ['parentId'] }] } });
    const technology = await saveJobFamily(t.ctx, { code: 'TEC', name: 'Tecnologia' });
    await expect(saveJobFamily(t.ctx, { id: operations.id, code: 'OPS', name: 'Operações', parentId: technology.id }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.job_family_two_tiers' });
    await expect(saveJobFamily(t.ctx, { code: 'tec', name: 'Outra' })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.duplicate_job_family_code' });
  });

  it('change with the version last read, and refuse a stale one', async () => {
    const { t } = await world();
    const family = await saveJobFamily(t.ctx, { code: 'TEC', name: 'Tecnologia', activeFrom: OPENED });
    const renamed = await expectAuditEvent(t, { action: 'org.job_family.changed', subject: { kind: 'org_job_family', id: family.id } }, () =>
      saveJobFamily(t.ctx, { id: family.id, code: 'TEC', name: 'Tecnologia da Informação' }, { expectedVersion: 1 }));
    expect(renamed).toMatchObject({ name: 'Tecnologia da Informação', version: 2, activeFrom: '2020-01-01' });
    await expect(saveJobFamily(t.ctx, { id: family.id, code: 'TEC', name: 'Atrasado' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('cannot be retired while a Job version in force on or after that day uses it, nor while active families belong to the group', async () => {
    const { t } = await world();
    const { operations, quality, technology, p1 } = await architecture(t.ctx);
    const job = await saveJob(t.ctx, { code: 'ANA-QUA', title: 'Analista de Qualidade', familyId: quality.id, levelId: p1.id, validFrom: OPENED });
    await expect(saveJobFamily(t.ctx, { id: quality.id, code: 'OPS-QUA', name: 'Qualidade', activeUntil: day('2026-12-01') }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.org.structure.errors.job_family_in_use', params: { count: '1' } });
    await expect(saveJobFamily(t.ctx, { id: operations.id, code: 'OPS', name: 'Operações', activeUntil: day('2026-12-01') }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.job_family_group_in_use' });
    // From November the Job belongs to Technology: Quality can be retired from December.
    await saveJob(t.ctx, { id: job.id, code: 'ANA-QUA', title: 'Analista de Qualidade', familyId: technology.id, validFrom: day('2026-11-01') }, { expectedVersion: job.version });
    const retired = await expectAuditEvent(t, { action: 'org.job_family.retired', subject: { kind: 'org_job_family', id: quality.id } }, () =>
      saveJobFamily(t.ctx, { id: quality.id, code: 'OPS-QUA', name: 'Qualidade', activeUntil: day('2026-12-01') }, { expectedVersion: 1 }));
    expect(retired).toMatchObject({ activeUntil: '2026-12-01', active: true });
    expect((await listJobFamilies(t.ctx, { on: day('2026-12-01') })).map(family => family.code)).not.toContain('OPS-QUA');
    expect((await listJobFamilies(t.ctx, { on: day('2026-12-01'), includeInactive: true })).map(family => family.code)).toContain('OPS-QUA');
    await expect(saveJob(t.ctx, { code: 'INS-QUA', title: 'Inspetor', familyId: quality.id, validFrom: day('2026-12-01') }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.job_family_inactive' });
  });
});

describe('Job Levels', () => {
  it('hold a rank unique in their Career Track, the same rank allowed on another track', async () => {
    const { t } = await world();
    const p1 = await expectAuditEvent(t, { action: 'org.job_level.created', subject: { kind: 'org_job_level' } }, () =>
      saveJobLevel(t.ctx, { code: 'P1', name: 'Profissional I', track: 'individual_contributor', rankInTrack: 1 }));
    expect(p1).toMatchObject({ track: 'individual_contributor', rankInTrack: 1, comparableRank: null, rankLocked: false, jobCount: 0 });
    await expect(saveJobLevel(t.ctx, { code: 'P1B', name: 'Outro', track: 'individual_contributor', rankInTrack: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.duplicate_job_level_rank', params: { rank: '1' }, details: { issues: [{ path: ['rankInTrack'] }] } });
    await saveJobLevel(t.ctx, { code: 'M1', name: 'Coordenação', track: 'management', rankInTrack: 1 });
    await expect(saveJobLevel(t.ctx, { code: 'X', name: 'Fora', track: 'individual_contributor', rankInTrack: 0 })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.rank_format' });
    expect((await listJobLevels(t.ctx, {})).map(level => [level.track, level.code])).toEqual([['individual_contributor', 'P1'], ['management', 'M1']]);
  });

  it('lock the track and rank once a Job version references them, while the name stays editable', async () => {
    const { t } = await world();
    const { p1 } = await architecture(t.ctx);
    await saveJob(t.ctx, { code: 'ANA', title: 'Analista', levelId: p1.id, validFrom: OPENED });
    const [locked] = (await listJobLevels(t.ctx, {})).filter(level => level.id === p1.id);
    expect(locked).toMatchObject({ rankLocked: true, jobCount: 1 });
    await expect(saveJobLevel(t.ctx, { id: p1.id, code: 'P1', name: 'Profissional I', track: 'individual_contributor', rankInTrack: 5 }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.job_level_rank_locked' });
    await expect(saveJobLevel(t.ctx, { id: p1.id, code: 'P1', name: 'Profissional I', track: 'management', rankInTrack: 9 }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.job_level_rank_locked', details: { issues: [{ path: ['track'] }] } });
    const renamed = await saveJobLevel(t.ctx, { id: p1.id, code: 'P1', name: 'Analista I', track: 'individual_contributor', rankInTrack: 1, comparableRank: 2 }, { expectedVersion: 1 });
    expect(renamed).toMatchObject({ name: 'Analista I', comparableRank: 2, version: 2 });
    await expect(saveJobLevel(t.ctx, { id: p1.id, code: 'P1', name: 'Analista I', track: 'individual_contributor', rankInTrack: 1, activeUntil: day('2027-01-01') }, { expectedVersion: 2 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.job_level_in_use' });
  });
});

describe('the Job version', () => {
  it('carries the family, the level and the structured description, each kept when a later version leaves it out', async () => {
    const { t } = await world();
    const { quality, p1 } = await architecture(t.ctx);
    const created = await saveJob(t.ctx, {
      code: 'ANA-QUA',
      title: 'Analista de Qualidade',
      familyId: quality.id,
      levelId: p1.id,
      summary: ' Garante a qualidade dos produtos. ',
      responsibilities: ['Inspecionar lotes.', '  ', 'Tratar não conformidades.'],
      requirements: {
        education: { code: 'bachelor', strength: 'required' },
        experienceMonths: { months: 24, strength: 'preferred' },
        certifications: [{ name: 'Auditor interno', level: null, strength: 'preferred' }],
        licences: [],
        languages: [{ name: 'Inglês', level: 'B1', strength: 'preferred' }],
      },
      workingConditions: 'Chão de fábrica, com EPI.',
      validFrom: OPENED,
    });
    expect(created.current).toMatchObject({
      familyId: quality.id,
      levelId: p1.id,
      summary: 'Garante a qualidade dos produtos.',
      responsibilities: ['Inspecionar lotes.', 'Tratar não conformidades.'],
      requirements: { education: { code: 'bachelor', strength: 'required' }, languages: [{ name: 'Inglês', level: 'B1' }] },
    });
    const retitled = await saveJob(t.ctx, { id: created.id, code: 'ANA-QUA', title: 'Analista da Qualidade', validFrom: day('2025-01-01') }, { expectedVersion: created.version });
    expect(retitled.history.at(-1)).toMatchObject({ title: 'Analista da Qualidade', familyId: quality.id, levelId: p1.id, summary: 'Garante a qualidade dos produtos.' });
    await expect(saveJob(t.ctx, {
      id: created.id, code: 'ANA-QUA', title: 'Analista', validFrom: day('2025-06-01'),
      requirements: { education: { code: 'astronaut', strength: 'required' }, experienceMonths: null, certifications: [], licences: [], languages: [] },
    }, { expectedVersion: retitled.version })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.education_level_unknown' });
  });

  it('needs a reason to change the level of a Job that has holders, and none while it has none', async () => {
    const { t } = await world();
    const { p1, p2 } = await architecture(t.ctx);
    const job = await saveJob(t.ctx, { code: 'ANA', title: 'Analista', levelId: p1.id, validFrom: OPENED });
    const undo = registerOrgUsage('test', async (_ctx, question) => question.subject === 'job' ? question.ids.map(id => ({ id, labelKey: 'huvela.test.assignments', count: 3 })) : []);
    try {
      await expect(saveJob(t.ctx, { id: job.id, code: 'ANA', title: 'Analista', levelId: p2.id, validFrom: day('2026-01-01') }, { expectedVersion: job.version }))
        .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.org.structure.errors.job_level_change_needs_reason', params: { count: '3' }, details: { issues: [{ path: ['reason'] }] } });
      const changed = await saveJob(t.ctx, { id: job.id, code: 'ANA', title: 'Analista', levelId: p2.id, validFrom: day('2026-01-01'), reason: 'Revisão do plano de cargos' }, { expectedVersion: job.version });
      expect(changed.history.map(row => [row.from, row.reason])).toEqual([['2020-01-01', null], ['2026-01-01', 'Revisão do plano de cargos']]);
    }
    finally {
      undo();
    }
    const after = await getJob(t.ctx, { id: job.id });
    await saveJob(t.ctx, { id: job.id, code: 'ANA', title: 'Analista', levelId: p1.id, validFrom: day('2026-06-01') }, { expectedVersion: after.version });
  });
});

describe('the architecture of a Job', () => {
  it('reads family, group, level and typical next Jobs as of a date, unknown before the Job', async () => {
    const { t } = await world();
    const { quality, technology, p1, p2, m1 } = await architecture(t.ctx);
    const junior = await saveJob(t.ctx, { code: 'ANA-QUA-1', title: 'Analista de Qualidade I', familyId: quality.id, levelId: p1.id, validFrom: OPENED });
    await saveJob(t.ctx, { code: 'ANA-QUA-2', title: 'Analista de Qualidade II', familyId: quality.id, levelId: p2.id, validFrom: OPENED });
    await saveJob(t.ctx, { code: 'COORD', title: 'Coordenador(a)', levelId: m1.id, validFrom: OPENED });
    await saveJob(t.ctx, { id: junior.id, code: 'ANA-QUA-1', title: 'Analista de Qualidade I', familyId: technology.id, validFrom: day('2026-01-01') }, { expectedVersion: junior.version });

    const before = await jobArchitecture(t.ctx, { id: junior.id, on: day('2025-12-31') });
    expect(before).toMatchObject({
      state: 'known',
      family: { code: 'OPS-QUA', name: 'Qualidade', group: { code: 'OPS', name: 'Operações' } },
      level: { code: 'P1', track: 'individual_contributor', rankInTrack: 1, comparableRank: 3 },
    });
    expect(before.typicalNext.map(next => [next.title, next.kind])).toEqual([['Analista de Qualidade II', 'next_rank']]);
    const after = await jobArchitecture(t.ctx, { id: junior.id, on: day('2026-01-01') });
    expect(after).toMatchObject({ family: { code: 'TEC', group: null }, typicalNext: [] });
    expect(await jobArchitecture(t.ctx, { id: junior.id, on: day('2019-12-31') })).toMatchObject({ state: 'unknown', family: null, level: null });

    const senior = (await listJobs(t.ctx, {})).find(job => job.code === 'ANA-QUA-2')!;
    const batch = await jobArchitectures(t.ctx, { jobIds: [senior.id, junior.id], date: day('2026-11-14') });
    expect(batch.get(senior.id)?.typicalNext.map(next => [next.title, next.levelName, next.kind])).toEqual([['Coordenador(a)', 'Coordenação', 'management']]);
    expect(batch.size).toBe(2);
    await expect(jobArchitecture(t.ctx, { id: technology.id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('puts a Job in its pack\'s occupation group: the CBO family in Brazil, the Job itself elsewhere', async () => {
    const { t, brazil, portugal } = await world();
    const job = await saveJob(t.ctx, { code: 'ANA-RH', title: 'Analista de RH', packData: { br: { cbo: '252405' } }, validFrom: OPENED });
    const loose = await saveJob(t.ctx, { code: 'AUX', title: 'Auxiliar', validFrom: OPENED });
    const on = day('2026-11-14');
    const inBrazil = await occupationGroups(t.ctx, { jobIds: [job.id, loose.id], date: on, legalEntityId: brazil });
    expect(inBrazil.get(job.id)).toEqual({ basis: 'pack', code: '2524' });
    expect(inBrazil.get(loose.id)).toEqual({ basis: 'job', code: 'AUX' });
    expect((await occupationGroups(t.ctx, { jobIds: [job.id], date: on, legalEntityId: portugal })).get(job.id)).toEqual({ basis: 'job', code: 'ANA-RH' });
  });
});

describe('the ladder generator', () => {
  it('drafts one Job per level with the family, the level and the title written for it', async () => {
    const { t } = await world();
    const { quality, p1, p2 } = await architecture(t.ctx);
    const result = await generateLadder(t.ctx, {
      familyId: quality.id,
      baseTitle: 'Analista de Qualidade',
      codePrefix: 'ana-qua',
      levels: [{ levelId: p1.id, title: 'Analista de Qualidade Júnior' }, { levelId: p2.id, title: 'Analista de Qualidade Pleno' }],
      validFrom: day('2026-11-01'),
    });
    expect(result.jobIds).toHaveLength(2);
    const jobs = await listJobs(t.ctx, {});
    expect(jobs.map(job => [job.code, job.title, job.familyId, job.levelId])).toEqual([
      ['ANA-QUA-P1', 'Analista de Qualidade Júnior', quality.id, p1.id],
      ['ANA-QUA-P2', 'Analista de Qualidade Pleno', quality.id, p2.id],
    ]);
  });

  it('is all or none', async () => {
    const { t } = await world();
    const { quality, p1, p2 } = await architecture(t.ctx);
    await saveJob(t.ctx, { code: 'ANA-P2', title: 'Já existe', validFrom: OPENED });
    await expect(generateLadder(t.ctx, {
      familyId: quality.id, baseTitle: 'Analista', codePrefix: 'ANA', validFrom: OPENED,
      levels: [{ levelId: p1.id, title: 'Analista I' }, { levelId: p2.id, title: 'Analista II' }],
    })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.duplicate_job_code' });
    expect((await listJobs(t.ctx, {})).map(job => job.code)).toEqual(['ANA-P2']);
    await expect(generateLadder(t.ctx, {
      familyId: quality.id, baseTitle: 'Analista', codePrefix: 'X', validFrom: OPENED,
      levels: [{ levelId: p1.id, title: 'Analista I' }, { levelId: p1.id, title: 'Analista I bis' }],
    })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.ladder_duplicate_level', details: { issues: [{ path: ['levels', '1', 'levelId'] }] } });
  });
});

// ---------------------------------------------------------------------------------------------
// The import sheets

const CUTOVER = day('2026-11-01');
const file = (sheet: string, lines: readonly string[]) => ({ name: `${sheet}.csv`, content: Buffer.from(lines.join('\n'), 'utf8').toString('base64') });
const FAMILIES_HEADER = 'Code [code],Name [name],Group [group_code]';
const LEVELS_HEADER = 'Code [code],Name [name],Track [track],Rank [rank],Comparable [comparable_rank]';
const ARCHITECTURE_HEADER = 'Job [job_code],Family [family_code],Level [level_code],Summary [summary],Responsibilities [responsibilities],Education [education_code],Reason [reason]';

async function importer(): Promise<World> {
  const w = await world(await createTestContext({ permissions: 'all' }));
  await grantFor(w.t, w.t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit'] });
  registerImportJobs({ clock: w.t.clock });
  return w;
}

async function validated(t: TestContext, files: readonly { name: string; content: string }[]): Promise<RunView> {
  const run = await startRun(t.ctx, { files: [...files], mode: 'initial_load', cutoverDate: CUTOVER });
  await validateRun(t.ctx, { runId: run.id }, { expectedVersion: run.version });
  await t.jobs.run({ name: VALIDATE_JOB });
  return getRun(t.ctx, { runId: run.id });
}

async function committed(t: TestContext, run: RunView): Promise<RunView> {
  await commitRun(t.ctx, { runId: run.id }, { expectedVersion: run.version });
  await t.jobs.run({ name: COMMIT_JOB });
  return getRun(t.ctx, { runId: run.id });
}

describe('the import sheets', () => {
  it('validate families and levels, preview them, commit them in order, and revert them', async () => {
    const { t } = await importer();
    const run = await validated(t, [
      file('org.job_families', [FAMILIES_HEADER, 'OPS,Operações,', 'OPS-QUA,Qualidade,ops', 'TEC,Tecnologia,']),
      file('org.job_levels', [LEVELS_HEADER, 'P1,Profissional I,individual_contributor,1,3', 'M1,Coordenação,management,1,4']),
    ]);
    expect(run).toMatchObject({ state: 'validated', counts: { rows: 5, create: 5, errors: 0 } });
    const preview = await previewRun(t.ctx, { runId: run.id, sheet: 'org.job_families' });
    expect(preview.rows.map(row => [row.values.code, row.action])).toEqual([['OPS', 'create'], ['OPS-QUA', 'create'], ['TEC', 'create']]);
    const done = await committed(t, run);
    expect(done).toMatchObject({ state: 'committed', createdRecords: 5 });
    expect((await listJobFamilies(t.ctx, {})).map(family => [family.code, family.parentId !== null, family.activeFrom])).toEqual([
      ['OPS', false, '2026-11-01'], ['OPS-QUA', true, '2026-11-01'], ['TEC', false, '2026-11-01'],
    ]);
    expect((await listJobLevels(t.ctx, {})).map(level => level.code)).toEqual(['P1', 'M1']);
    const again = await validated(t, [file('org.job_families', [FAMILIES_HEADER, 'OPS,Operações,', 'TEC,Tecnologia da Informação,'])]);
    expect(again.counts).toMatchObject({ unchanged: 1, update: 1, create: 0 });
    await revertRun(t.ctx, { runId: done.id }, { expectedVersion: done.version });
    expect(await listJobFamilies(t.ctx, { includeInactive: true })).toEqual([]);
    expect(await listJobLevels(t.ctx, { includeInactive: true })).toEqual([]);
  });

  it('stage the rules the commands keep: two tiers, a group listed first, a rank unique in its track', async () => {
    const { t } = await importer();
    await saveJobLevel(t.ctx, { code: 'P1', name: 'Profissional I', track: 'individual_contributor', rankInTrack: 1 });
    const run = await validated(t, [
      file('org.job_families', [FAMILIES_HEADER, 'OPS-QUA,Qualidade,OPS', 'OPS,Operações,', 'OPS-QUA-IN,Inspeção,OPS-QUA', 'ADM,Administração,NONE']),
      file('org.job_levels', [LEVELS_HEADER, 'P1B,Outro,individual_contributor,1,', 'M1,Coordenação,management,1,']),
    ]);
    const issuesOf = async (sheet: string) => (await previewRun(t.ctx, { runId: run.id, sheet, filter: 'issues' })).rows
      .map(row => [row.values.code, row.issues.map(issue => issue.code)]);
    expect(await issuesOf('org.job_families')).toEqual([
      ['OPS-QUA', ['huvela.org.structure.import.issues.group_later']],
      ['OPS-QUA-IN', ['huvela.org.structure.errors.job_family_two_tiers']],
      ['ADM', ['huvela.org.structure.errors.job_family_unknown']],
    ]);
    expect(await issuesOf('org.job_levels')).toEqual([['P1B', ['huvela.org.structure.errors.duplicate_job_level_rank']]]);
  });

  it('set the family, level and description of existing Jobs from the cutover date, with the families and levels of the same run', async () => {
    const { t } = await importer();
    const job = await saveJob(t.ctx, { code: 'ANA-QUA', title: 'Analista de Qualidade', description: 'Qualidade de produto.', validFrom: OPENED });
    const run = await validated(t, [
      file('org.job_families', [FAMILIES_HEADER, 'OPS-QUA,Qualidade,']),
      file('org.job_levels', [LEVELS_HEADER, 'P1,Profissional I,individual_contributor,1,']),
      file('org.job_architecture', [
        ARCHITECTURE_HEADER,
        'ana-qua,OPS-QUA,P1,Garante a qualidade.,Inspecionar lotes. | Tratar não conformidades.,bachelor,',
        'NOPE,OPS-QUA,,,,,',
        'ANA-QUA2,,,,,astronaut,',
      ]),
    ]);
    const issues = await previewRun(t.ctx, { runId: run.id, sheet: 'org.job_architecture', filter: 'issues' });
    expect(issues.rows.map(row => row.issues.map(issue => issue.code))).toEqual([['huvela.org.structure.import.issues.job_unknown'], ['huvela.org.structure.import.issues.job_unknown']]);

    const clean = await validated(t, [
      file('org.job_families', [FAMILIES_HEADER, 'OPS-QUA,Qualidade,']),
      file('org.job_levels', [LEVELS_HEADER, 'P1,Profissional I,individual_contributor,1,']),
      file('org.job_architecture', [ARCHITECTURE_HEADER, 'ana-qua,OPS-QUA,P1,Garante a qualidade.,Inspecionar lotes. | Tratar não conformidades.,bachelor,']),
    ]);
    expect(clean.counts).toMatchObject({ create: 2, update: 1, errors: 0 });
    const done = await committed(t, clean);
    expect(done.state).toBe('committed');
    const detail = await getJob(t.ctx, { id: job.id, on: CUTOVER });
    expect(detail.current).toMatchObject({
      title: 'Analista de Qualidade',
      description: 'Qualidade de produto.',
      summary: 'Garante a qualidade.',
      responsibilities: ['Inspecionar lotes.', 'Tratar não conformidades.'],
      requirements: { education: { code: 'bachelor', strength: 'required' } },
    });
    expect(detail.history.map(row => row.from)).toEqual(['2020-01-01', '2026-11-01']);
    expect((await jobArchitecture(t.ctx, { id: job.id, on: CUTOVER })).family?.code).toBe('OPS-QUA');
    expect(done.can.revert).toBe(false);
    const repeat = await validated(t, [file('org.job_architecture', [ARCHITECTURE_HEADER, 'ANA-QUA,OPS-QUA,P1,,,,'])]);
    expect(repeat.counts).toMatchObject({ unchanged: 1 });
  });

  it('ask for a reason before changing the level of a Job with holders', async () => {
    const { t } = await importer();
    const { p1 } = await architecture(t.ctx);
    await saveJob(t.ctx, { code: 'ANA', title: 'Analista', levelId: p1.id, validFrom: OPENED });
    const undo = registerOrgUsage('test', async (_ctx, question) => question.subject === 'job' ? question.ids.map(id => ({ id, labelKey: 'huvela.test.assignments', count: 2 })) : []);
    try {
      const refused = await validated(t, [file('org.job_architecture', [ARCHITECTURE_HEADER, 'ANA,,P2,,,,'])]);
      const issues = await previewRun(t.ctx, { runId: refused.id, filter: 'issues' });
      expect(issues.rows[0]?.issues).toEqual([expect.objectContaining({ column: 'reason', code: 'huvela.org.structure.errors.job_level_change_needs_reason', params: { count: 2 } })]);
      const given = await validated(t, [file('org.job_architecture', [ARCHITECTURE_HEADER, 'ANA,,P2,,,,Revisão do plano'])]);
      expect(given.counts).toMatchObject({ update: 1, errors: 0 });
    }
    finally {
      undo();
    }
  });
});

describe('the demo story', () => {
  it('seeds the demo job families, groups and levels, a family and level on the sixteen Jobs, and one full description', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'country', demo: null }, { module: 'org', demo: orgDemo }] });
    const anchor = day('2026-11-14');
    const families = await listJobFamilies(t.ctx, { on: anchor });
    expect(families.filter(family => family.isGroup).map(family => family.code).sort()).toEqual(['COM', 'CORP', 'OPS']);
    expect(families).toHaveLength(14);
    const levels = await listJobLevels(t.ctx, { on: anchor });
    expect(levels.map(level => level.code)).toEqual(['O1', 'O2', 'P1', 'P2', 'M1', 'M2', 'M3', 'E1']);
    const jobs = await listJobs(t.ctx, { on: anchor });
    const architected = jobs.filter(job => job.familyId !== null && job.levelId !== null);
    expect(architected).toHaveLength(16);
    expect(jobs.find(job => job.usableAsFunction)).toMatchObject({ familyId: null, levelId: null });
    const quality = jobs.find(job => job.title === 'Analista de Qualidade')!;
    expect(quality.summary).not.toBeNull();
    expect(quality.responsibilities.length).toBeGreaterThan(0);
    expect(quality.requirements?.education?.code).toBe('bachelor');
    const accountant = jobs.find(job => job.title === 'Contador(a)')!;
    expect((await jobArchitecture(t.ctx, { id: accountant.id, on: anchor })).typicalNext.map(next => next.kind)).toContain('management');
  });
});

// ---------------------------------------------------------------------------------------------
// Access cases of the routes

describeAccessCases({
  name: 'GET /api/huvela/ui/org/job-families',
  route: familiesRoute,
  arrange: async (t) => {
    await saveJobFamily(t.ctx, { code: 'TEC', name: 'Tecnologia' });
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/org/job-families',
  route: createFamilyRoute,
  arrange: async () => ({ method: 'POST', body: { code: 'TEC', name: 'Tecnologia' } }),
  anotherOrganization: response => expect(response.status).toBe(201),
});

describeAccessCases({
  name: 'PATCH /api/huvela/ui/org/job-families/[id]',
  route: changeFamilyRoute,
  arrange: async (t) => {
    const family = await saveJobFamily(t.ctx, { code: 'TEC', name: 'Tecnologia' });
    return { method: 'PATCH', params: { id: family.id }, body: { code: 'TEC', name: 'Tecnologia da Informação' } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/org/job-levels',
  route: levelsRoute,
  arrange: async (t) => {
    await saveJobLevel(t.ctx, { code: 'P1', name: 'Profissional I', track: 'individual_contributor', rankInTrack: 1 });
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/org/job-levels',
  route: createLevelRoute,
  arrange: async () => ({ method: 'POST', body: { code: 'P1', name: 'Profissional I', track: 'individual_contributor', rankInTrack: 1 } }),
  anotherOrganization: response => expect(response.status).toBe(201),
});

describeAccessCases({
  name: 'PATCH /api/huvela/ui/org/job-levels/[id]',
  route: changeLevelRoute,
  arrange: async (t) => {
    const level = await saveJobLevel(t.ctx, { code: 'P1', name: 'Profissional I', track: 'individual_contributor', rankInTrack: 1 });
    return { method: 'PATCH', params: { id: level.id }, body: { code: 'P1', name: 'Analista I', track: 'individual_contributor', rankInTrack: 1 } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/org/jobs/[id]/architecture',
  route: architectureRoute,
  arrange: async (t) => {
    const job = await saveJob(t.ctx, { code: 'ANA', title: 'Analista', validFrom: OPENED });
    return { params: { id: job.id } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/org/jobs/ladder',
  route: ladderRoute,
  arrange: async (t) => {
    const family = await saveJobFamily(t.ctx, { code: 'TEC', name: 'Tecnologia', activeFrom: OPENED });
    const level = await saveJobLevel(t.ctx, { code: 'P1', name: 'Profissional I', track: 'individual_contributor', rankInTrack: 1, activeFrom: OPENED });
    return { method: 'POST', body: { familyId: family.id, baseTitle: 'Desenvolvedor', codePrefix: 'DEV', levels: [{ levelId: level.id, title: 'Desenvolvedor I' }], validFrom: '2026-11-01' } };
  },
});
