/**
 * The migration of a company into Huvela through the real `import` kernel (ADR 0018): the sheets of
 * the employer structure (operation group `import-sheets` of `org`), of the organisation and of the
 * people (operation group `import-sheets` of `people`), and the Opening State. A small company is
 * loaded from one set of files: its structure, organisation, Persons and relationships are created
 * in order; facts read `unknown` before the cutover and the imported values from it; the status is
 * active from the real admission; nothing else happens (no Movement, Approval Case, Document,
 * Notification or statutory event); every Timeline row of a relationship carries the Import Run; a
 * second run of the same files changes nothing; an invalid Identifier or an unknown official code
 * blocks the commit; a revert undoes what the run created while it is untouched. Also: an ended
 * relationship and rehire detection, the preview's access cases, and the Processing Registry.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listCostCentres, listJobs, unitTree } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { chainOf, facts, formerWorkers, managerOf, personHistory, relationshipsOf, status } from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as importSheetsDemo } from '../../../server/areas/people/import-sheets/demo';
import { demo as managementDemo } from '../../../server/areas/people/management/demo';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { peopleMovement, peopleRelationship, peopleRelationshipStatus } from '../../../server/areas/people/relationships/core/schema';
import { peopleAssignment } from '../../../server/areas/people/relationships/placement/schema';
import { fictionalNif } from '../../../server/demo/domain/numbers';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { approvalCase } from '../../../server/kernel/approvals/schema';
import { document } from '../../../server/kernel/documents/schema';
import {
  COMMIT_JOB, type RunView, VALIDATE_JOB, commitRun, getRun, listRuns, listSheets, previewRun, registerImportJobs, revertRun, startRun, validateRun,
} from '../../../server/kernel/import';
import { privacy as importPrivacy } from '../../../server/kernel/import/privacy';
import { notification } from '../../../server/kernel/notifications/schema';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { listEstablishments, listLegalEntities } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const CUTOVER = day('2026-10-01');
const OPENED = '2000-01-01';
const NIF = fictionalNif('test:import-sheets:company', 'company');
const ENTITY = { legal_entity_country: 'PT', legal_entity_tax_id: NIF };

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerDefaults('org', orgDefaults), registerDefaults('people', peopleDefaults));
});
afterAll(() => {
  for (const cleanup of cleanups) cleanup();
});

/** One CSV file of a sheet, the stable column codes as headers. */
function file(sheet: string, rows: readonly Readonly<Record<string, string>>[]): { name: string; content: string } {
  if (rows.length === 0) throw new TypeError(`No rows for ${sheet}`);
  const columns = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = [columns.join(','), ...rows.map(row => columns.map(code => quote(row[code] ?? '')).join(','))];
  return { name: `${sheet}.csv`, content: Buffer.from(lines.join('\r\n'), 'utf8').toString('base64') };
}

interface PersonRow {
  readonly nif: string;
  readonly legal: string;
  readonly given: string;
  readonly family: string;
  readonly birth: string;
  readonly number: string;
  readonly admission: string;
  readonly lastDay?: string;
  readonly endReason?: string;
  readonly job: string;
  readonly email?: string;
}

const ANA: PersonRow = { nif: '211111111', legal: 'Ana Ribeiro Costa', given: 'Ana', family: 'Ribeiro Costa', birth: '1990-05-02', number: '1001', admission: '2019-03-11', job: 'ANA-01', email: 'ana.costa@example.test' };
const BRUNO: PersonRow = { nif: '222222222', legal: 'Bruno Teixeira Lopes', given: 'Bruno', family: 'Teixeira Lopes', birth: '1982-11-20', number: '1002', admission: '2015-06-01', job: 'GER-01' };
const CARLA: PersonRow = { nif: '233333333', legal: 'Carla Nunes Prado', given: 'Carla', family: 'Nunes Prado', birth: '1979-01-15', number: '0950', admission: '2012-02-01', lastDay: '2025-12-19', endReason: 'resignation', job: 'ANA-01' };
const PEOPLE = [ANA, BRUNO, CARLA];

function structureFiles() {
  return [
    file('structure.legal_entities', [{ country: 'PT', tax_id: NIF, legal_name: 'Empresa Teste, Lda.', currency: 'EUR', time_zone: 'Europe/Lisbon' }]),
    file('structure.establishments', [{ ...ENTITY, registration_number: NIF, name: 'Sede', head_office: 'sim', opened_on: OPENED }]),
    file('org.cost_centres', [{ code: 'CC-ADM', name: 'Administração', valid_from: OPENED }]),
    file('org.units', [
      { path: 'Empresa Teste', type_code: 'company', default_cost_centre_code: 'CC-ADM', opened_on: OPENED },
      { path: 'Empresa Teste / Vendas', type_code: 'department', opened_on: OPENED },
    ]),
    file('org.jobs', [{ code: 'ANA-01', title: 'Analista', valid_from: OPENED }, { code: 'GER-01', title: 'Gerente', valid_from: OPENED }]),
  ];
}

function peopleFiles(people: readonly PersonRow[] = PEOPLE, overrides: Readonly<Record<string, Readonly<Record<string, string>>>> = {}) {
  return [
    file('people.persons', people.map(person => ({
      identifier_scheme: 'tax_id',
      identifier_country: 'PT',
      identifier_value: person.nif,
      legal_name: person.legal,
      given_names: person.given,
      family_names: person.family,
      birth_date: person.birth,
      nationalities: 'PT',
      personal_email: person.email ?? '',
      ...overrides[`person:${person.number}`],
    }))),
    file('people.relationships', people.map(person => ({
      person_identifier_scheme: 'tax_id',
      person_identifier_country: 'PT',
      person_identifier_value: person.nif,
      ...ENTITY,
      registration_number: person.number,
      kind: 'employee',
      admission_date: person.admission,
      last_day: person.lastDay ?? '',
      end_reason: person.endReason ?? '',
      contract_type: 'indefinite',
      weekly_hours: '40',
      establishment_registration_number: person.lastDay ? '' : NIF,
      arrangement: person.lastDay ? '' : 'on_site',
      unit_path: person === BRUNO ? 'Empresa Teste' : 'Empresa Teste / Vendas',
      job_code: person.job,
      cost_allocation: person.lastDay ? '' : 'CC-ADM',
      ...overrides[`relationship:${person.number}`],
    }))),
    file('people.managers', people.filter(person => !person.lastDay).map(person => ({
      ...ENTITY,
      registration_number: person.number,
      reporting_mode: person === BRUNO ? 'unit_head' : 'explicit',
      manager_registration_number: person === BRUNO ? '' : BRUNO.number,
    }))),
    ...(people.includes(BRUNO) ? [file('people.unit_heads', [{ unit_path: 'Empresa Teste', ...ENTITY, registration_number: BRUNO.number }])] : []),
  ];
}

async function administrator(): Promise<TestContext> {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit', 'huvela.people.view', 'huvela.people.manage'] });
  registerImportJobs({ clock: t.clock });
  await ensureDefaults(t.ctx);
  return t;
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

/** The issues of a validated run, by sheet and line, for a readable failure. */
async function issuesOf(t: TestContext, run: RunView) {
  const preview = await previewRun(t.ctx, { runId: run.id, filter: 'issues', limit: 200 });
  const sheets = preview.sheets.map(sheet => sheet.code);
  const out: { sheet: string; line: number; codes: string[] }[] = [];
  for (const sheet of sheets) {
    const rows = (await previewRun(t.ctx, { runId: run.id, sheet, filter: 'issues', limit: 200 })).rows;
    for (const row of rows) out.push({ sheet, line: row.line, codes: row.issues.map(issue => `${issue.severity}:${issue.column}:${issue.code}`) });
  }
  return out;
}

async function relationshipNumbered(t: TestContext, number: string) {
  const [row] = await t.db.select().from(peopleRelationship).where(and(eq(peopleRelationship.organizationId, t.organization.id), eq(peopleRelationship.registrationNumber, number)));
  return row!;
}

describe('a company migrated from one set of files', () => {
  let t: TestContext;
  let run: RunView;

  beforeAll(async () => {
    t = await administrator();
    const ready = await validated(t, [...structureFiles(), ...peopleFiles()]);
    expect(await issuesOf(t, ready)).toEqual([]);
    expect(ready).toMatchObject({ state: 'validated', counts: { errors: 0 } });
    run = await committed(t, ready);
  });

  it('commits the structure, the organisation, the Persons and the relationships, in dependency order', async () => {
    expect(run).toMatchObject({ state: 'committed', failure: null });
    const [entity] = await listLegalEntities(t.ctx, { includeInactive: true });
    expect(entity).toMatchObject({ country: 'PT', legalName: 'Empresa Teste, Lda.' });
    expect(await listEstablishments(t.ctx, { legalEntityId: entity!.id })).toEqual([expect.objectContaining({ registrationNumber: NIF, headOffice: true })]);
    expect((await listCostCentres(t.ctx, { includeInactive: true })).map(centre => centre.code)).toEqual(['CC-ADM']);
    expect((await unitTree(t.ctx, { on: CUTOVER })).units.map(unit => unit.name).sort()).toEqual(['Empresa Teste', 'Vendas']);
    expect((await listJobs(t.ctx, { on: CUTOVER })).map(job => job.code).sort()).toEqual(['ANA-01', 'GER-01']);
    const relationships = await t.db.select().from(peopleRelationship).where(eq(peopleRelationship.organizationId, t.organization.id));
    expect(relationships.map(row => [row.registrationNumber, row.recordState, row.startDate, row.endDate]).sort()).toEqual([
      ['0950', 'confirmed', '2012-02-01', '2025-12-19'],
      ['1001', 'confirmed', '2019-03-11', null],
      ['1002', 'confirmed', '2015-06-01', null],
    ]);
    const sheets = (await listSheets(t.ctx, {})).map(sheet => sheet.code);
    const before = (first: string, then: string) => expect(sheets.indexOf(first), `${first} before ${then}`).toBeLessThan(sheets.indexOf(then));
    expect(sheets).toEqual(expect.arrayContaining(['people.external_parties', 'people.dependants', 'org.units']));
    before('structure.legal_entities', 'structure.establishments');
    before('structure.establishments', 'people.relationships');
    before('org.cost_centres', 'org.units');
    before('org.units', 'people.relationships');
    before('org.jobs', 'people.relationships');
    before('people.external_parties', 'people.relationships');
    before('people.persons', 'people.relationships');
    before('people.relationships', 'people.managers');
    before('people.relationships', 'people.unit_heads');
    before('people.persons', 'people.dependants');
  });

  it('reads every fact as unknown before the cutover and the imported values from it; the status is active from the real admission', async () => {
    const ana = await relationshipNumbered(t, ANA.number);
    const before = await facts(t.ctx, { relationshipId: ana.id, date: day('2026-09-30') });
    for (const group of ['contract_terms', 'work_setting', 'assignment', 'cost_allocation', 'reporting_line']) {
      expect(before.groups[group], group).toMatchObject({ state: 'unknown', knownFrom: '2026-10-01' });
    }
    const from = await facts(t.ctx, { relationshipId: ana.id, date: CUTOVER });
    expect(from.groups.contract_terms).toMatchObject({ state: 'known', from: '2026-10-01', value: { contractType: 'indefinite', weeklyHours: '40' } });
    expect(from.groups.assignment).toMatchObject({ state: 'known', value: { jobId: expect.any(String) } });
    expect((await status(t.ctx, { relationshipId: ana.id, date: day('2019-03-11') })).state).toBe('active');
    expect((await status(t.ctx, { relationshipId: ana.id, date: day('2019-03-10') })).state).toBe('pre_hire');
    expect((await status(t.ctx, { relationshipId: ana.id, date: day('2023-01-01') })).state).toBe('active');
  });

  it('records no Movement, Approval Case, Document, Notification or statutory event', async () => {
    const organization = t.organization.id;
    expect(await t.db.select().from(peopleMovement).where(eq(peopleMovement.organizationId, organization))).toEqual([]);
    expect(await t.db.select().from(approvalCase).where(eq(approvalCase.organizationId, organization))).toEqual([]);
    expect(await t.db.select().from(document).where(eq(document.organizationId, organization))).toEqual([]);
    expect(await t.db.select().from(notification).where(eq(notification.organizationId, organization))).toEqual([]);
    const statutory = await t.db.select().from(outboxEvent).where(and(
      eq(outboxEvent.organizationId, organization),
      inArray(outboxEvent.type, ['people.relationship.confirmed.v1', 'people.movement.applied.v1', 'people.relationship.cancelled.v1']),
    ));
    expect(statutory).toEqual([]);
  });

  it('gives every Timeline row of a relationship the Import Run as origin', async () => {
    const ids = (await t.db.select({ id: peopleRelationship.id }).from(peopleRelationship).where(eq(peopleRelationship.organizationId, t.organization.id))).map(row => row.id);
    const statusRows = await t.db.select().from(peopleRelationshipStatus).where(inArray(peopleRelationshipStatus.subjectId, ids));
    const assignments = await t.db.select().from(peopleAssignment).where(inArray(peopleAssignment.subjectId, ids));
    expect(statusRows.filter(row => row.supersededAt === null).length).toBe(4);
    expect(assignments.filter(row => row.supersededAt === null).length).toBe(3);
    for (const row of [...statusRows, ...assignments]) expect(row).toMatchObject({ importRunId: run.id, movementId: null });
  });

  it('writes the second pass: managers and Unit Heads', async () => {
    const ana = await relationshipNumbered(t, ANA.number);
    const bruno = await relationshipNumbered(t, BRUNO.number);
    expect(await managerOf(t.ctx, { relationshipId: ana.id, date: CUTOVER })).toMatchObject({ relationshipId: bruno.id });
  });

  it('keeps an ended relationship with its dates, reason, last unit and Job, marked ended, and proposes the Person on a rehire', async () => {
    const carla = await relationshipNumbered(t, CARLA.number);
    expect((await status(t.ctx, { relationshipId: carla.id, date: day('2025-12-19') })).state).toBe('active');
    expect((await status(t.ctx, { relationshipId: carla.id, date: day('2025-12-20') })).state).toBe('ended');
    const last = await facts(t.ctx, { relationshipId: carla.id, date: day('2025-12-19') });
    expect(last.groups.assignment).toMatchObject({ state: 'known', from: '2025-12-19' });
    expect(last.groups.work_setting).toMatchObject({ state: 'unknown' });
    const [ended] = await t.db.select().from(peopleRelationshipStatus).where(and(eq(peopleRelationshipStatus.subjectId, carla.id), eq(peopleRelationshipStatus.validFrom, day('2025-12-20'))));
    expect(ended).toMatchObject({ status: 'ended', reason: 'resignation' });
    expect(await formerWorkers(t.ctx, { personIds: [carla.personId] })).toEqual([expect.objectContaining({ personId: carla.personId, relationshipId: carla.id, end: '2025-12-19' })]);
    const chain = await chainOf(t.ctx, { personId: carla.personId });
    expect(chain.chapters).toEqual([expect.objectContaining({ relationshipId: carla.id })]);
  });

  it('finds everything unchanged on a second run of the same files', async () => {
    const again = await validated(t, [...structureFiles(), ...peopleFiles()]);
    expect(await issuesOf(t, again)).toEqual([]);
    const updates = [];
    for (const sheet of (await previewRun(t.ctx, { runId: again.id })).sheets) {
      updates.push(...(await previewRun(t.ctx, { runId: again.id, sheet: sheet.code, filter: 'update' })).rows.map(row => [sheet.code, row.changes]));
    }
    expect(updates).toEqual([]);
    expect(again.counts).toMatchObject({ create: 0, update: 0, errors: 0 });
    expect(again.counts.unchanged).toBe(again.counts.rows);
  });
});

describe('a file the commit refuses', () => {
  it('blocks a row with an invalid Identifier or an unknown official code, with the owner\'s message', async () => {
    const t = await administrator();
    const run = await validated(t, [
      ...structureFiles(),
      ...peopleFiles([ANA, BRUNO], {
        'person:1001': { identifier_scheme: 'cpf', identifier_country: 'BR', identifier_value: '123.456.789-00' },
        'relationship:1001': { person_identifier_scheme: 'cpf', person_identifier_country: 'BR', person_identifier_value: '123.456.789-00' },
        'relationship:1002': { worker_category: 'not_a_category' },
      }),
    ]);
    expect(run.counts.errors).toBeGreaterThan(0);
    const issues = await issuesOf(t, run);
    expect(issues.find(item => item.sheet === 'people.persons')).toEqual({ sheet: 'people.persons', line: 2, codes: ['error:null:huvela.people.identity_persons.errors.identifier_check_digits'] });
    const relationships = issues.filter(item => item.sheet === 'people.relationships');
    expect(relationships.find(item => item.line === 2)?.codes).toEqual(['error:null:huvela.people.identity_persons.errors.identifier_check_digits']);
    expect(relationships.find(item => item.line === 3)?.codes).toEqual(['error:null:huvela.people.relationships_core.errors.unknown_category']);
    expect(run.can.commit).toBe(false);
    await expect(commitRun(t.ctx, { runId: run.id }, { expectedVersion: run.version })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  });
});

describe('a second file before go-live', () => {
  it('updates what changed from its first day, and refuses a change to the admission date', async () => {
    const t = await administrator();
    await committed(t, await validated(t, [...structureFiles(), ...peopleFiles()]));
    const ana = await relationshipNumbered(t, ANA.number);
    const changed = await validated(t, peopleFiles(PEOPLE, { 'relationship:1001': { weekly_hours: '30' }, 'person:1002': { personal_email: 'bruno@example.test' } }));
    expect(await issuesOf(t, changed)).toEqual([]);
    expect(changed.counts.sheets['people.relationships']).toMatchObject({ update: 1, unchanged: 2 });
    expect(changed.counts.sheets['people.persons']).toMatchObject({ update: 1, unchanged: 2 });
    const update = (await previewRun(t.ctx, { runId: changed.id, sheet: 'people.relationships', filter: 'update' })).rows;
    expect(update.map(row => row.values.registration_number)).toEqual([ANA.number]);
    const done = await committed(t, changed);
    expect(done).toMatchObject({ state: 'committed', failure: null });
    expect((await facts(t.ctx, { relationshipId: ana.id, date: CUTOVER })).groups.contract_terms).toMatchObject({ state: 'known', from: '2026-10-01', value: { weeklyHours: '30' } });
    expect((await facts(t.ctx, { relationshipId: ana.id, date: day('2026-09-30') })).groups.contract_terms).toMatchObject({ state: 'unknown' });
    expect(done.can.revert).toBe(false);

    const moved = await validated(t, peopleFiles(PEOPLE, { 'relationship:1001': { admission_date: '2019-04-01' } }));
    expect((await issuesOf(t, moved)).find(item => item.sheet === 'people.relationships')?.codes).toEqual(['error:admission_date:huvela.people.import_sheets.issues.admission_differs']);
  });
});

describe('External Parties and Dependants', () => {
  it('creates a party once and a Person\'s Dependant, and finds them unchanged on a second run', async () => {
    const t = await administrator();
    const party = file('people.external_parties', [{ country: 'PT', tax_id: fictionalNif('test:import-sheets:agency', 'company'), type: 'organization', name: 'Agência Exemplo, Lda.', roles: 'agency' }]);
    const dependants = file('people.dependants', [{ person_identifier_scheme: 'tax_id', person_identifier_country: 'PT', person_identifier_value: ANA.nif, name: 'Rui Costa', birth_date: '2018-07-09', relation: 'child' }]);
    await committed(t, await validated(t, [...structureFiles(), ...peopleFiles()]));
    const first = await validated(t, [party, dependants]);
    expect(await issuesOf(t, first)).toEqual([]);
    expect(first.counts.sheets['people.external_parties']).toMatchObject({ create: 1 });
    expect(first.counts.sheets['people.dependants']).toMatchObject({ create: 1 });
    expect(await committed(t, first)).toMatchObject({ state: 'committed', failure: null });
    const again = await validated(t, [party, dependants]);
    expect(again.counts).toMatchObject({ create: 0, update: 0, errors: 0, unchanged: 2 });
  });
});

describe('reverting a run', () => {
  it('undoes what the run created while nothing touched it since', async () => {
    const t = await administrator();
    const run = await committed(t, await validated(t, [...structureFiles(), ...peopleFiles()]));
    expect(run.state).toBe('committed');
    const reverted = await revertRun(t.ctx, { runId: run.id }, { expectedVersion: run.version });
    expect(reverted.state).toBe('reverted');
    const relationships = await t.db.select().from(peopleRelationship).where(eq(peopleRelationship.organizationId, t.organization.id));
    expect(relationships.map(row => row.recordState)).toEqual(['cancelled', 'cancelled', 'cancelled']);
    expect(await listLegalEntities(t.ctx, {})).toEqual([]);
    const persons = relationships.map(row => row.personId);
    for (const personId of persons) expect((await relationshipsOf(t.ctx, { personId })).every(item => item.recordState === 'cancelled')).toBe(true);
  });
});

describe('the preview of a people file', () => {
  it('shows a viewer without `personal_identity` the rows without identifier values', async () => {
    const t = await administrator();
    const run = await validated(t, [...structureFiles(), ...peopleFiles()]);
    const viewer = await t.asUser({ id: 'import-viewer-no-identity' }, { permissions: 'all' });
    await grantFor(t, viewer, { capabilities: ['huvela.import.prepare'], dataClasses: ['directory', 'employment'] });
    const preview = await previewRun(viewer.ctx, { runId: run.id, sheet: 'people.persons' });
    expect(preview.rows.length).toBe(3);
    for (const row of preview.rows) {
      expect(row.values).not.toHaveProperty('identifier_value');
      expect(row.values).not.toHaveProperty('legal_name');
      expect(row.hidden).toEqual(expect.arrayContaining(['identifier_value', 'legal_name']));
    }
    const full = await previewRun(t.ctx, { runId: run.id, sheet: 'people.persons' });
    expect(full.rows.map(row => row.values.identifier_value)).toEqual(PEOPLE.map(person => person.nif));
  });
});

describe('the Processing Registry', () => {
  it('covers every column class of these sheets with the import kernel\'s declaration of staged rows', async () => {
    const t = await administrator();
    const declared = new Set<string>(importPrivacy.flatMap(entry => [...entry.dataClasses]));
    const sheets = await listSheets(t.ctx, {});
    const ours = sheets.filter(sheet => /^(structure|org|people)\./.test(sheet.code));
    expect(ours.length).toBeGreaterThanOrEqual(11);
    for (const sheet of ours) {
      for (const column of sheet.columns) if (column.dataClass) expect(declared.has(column.dataClass), `${sheet.code}.${column.code}`).toBe(true);
    }
  });
});

describe('the copy', () => {
  it.each(['pt-br', 'en', 'es'])('names every sheet and column of these sheets in %s', async (locale) => {
    const t = await administrator();
    const tree: Record<string, Record<string, unknown>> = {};
    for (const name of ['org-import-sheets', 'people-import-sheets']) {
      const parsed = JSON.parse(readFileSync(fileURLToPath(new URL(`../../../i18n/locales/${locale}/${name}.json`, import.meta.url)), 'utf8')) as { huvela: Record<string, Record<string, unknown>> };
      for (const [area, part] of Object.entries(parsed.huvela)) tree[area] = { ...tree[area], ...part };
    }
    const lookup = (key: string) => key.split('.').slice(1).reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);
    const sheets = (await listSheets(t.ctx, {})).filter(sheet => /^(structure|org|people)\./.test(sheet.code) && sheet.labelKey.includes('import_sheets'));
    expect(sheets.length).toBe(11);
    for (const sheet of sheets) {
      expect(typeof lookup(sheet.labelKey), sheet.labelKey).toBe('string');
      for (const column of sheet.columns) expect(typeof lookup(column.headerKey), column.headerKey).toBe('string');
    }
  });
});

describe('the demo', () => {
  it('holds a committed Import Run for the Lisbon entity with Opening State, and a failed run inside its thirty days', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const loaded = await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'access', demo: accessDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
        { module: 'people-management', demo: { dependsOn: ['people-relationships'], seed: managementDemo.seed } },
        { module: 'people-import-sheets', demo: { dependsOn: ['people-management'], seed: importSheetsDemo.seed } },
      ],
    });
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${loaded.status}`);
    const bound = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    await grantFor(t, t, { capabilities: ['huvela.import.prepare', 'huvela.people.view', 'huvela.people.manage'] });

    const runs = (await listRuns(t.ctx, { pageSize: 100 })).items.filter(run => run.id === bound.id('import-sheets:run:lisboa') || run.id === bound.id('import-sheets:run:lisboa-late'));
    const done = runs.find(run => run.id === bound.id('import-sheets:run:lisboa'));
    const failed = runs.find(run => run.id === bound.id('import-sheets:run:lisboa-late'));
    expect(done).toMatchObject({ state: 'committed', failure: null, disposal: { overdue: false } });
    expect(failed).toMatchObject({ state: 'failed', failure: { stage: 'commit', code: 'plan_changed', sheet: 'people.persons' }, disposal: { overdue: false } });

    const europa = bound.legalEntity('legal-entity:taruvel-europa');
    const imported = await t.db.select().from(peopleRelationship).where(and(eq(peopleRelationship.organizationId, t.organization.id), eq(peopleRelationship.legalEntityId, europa.id)));
    const ines = imported.find(row => row.registrationNumber === 'EU0901');
    expect(ines).toBeDefined();
    const cutover = done!.cutoverDate;
    const before = await facts(t.ctx, { relationshipId: ines!.id, date: LocalDate.addDays(cutover, -1) });
    expect(before.groups.assignment).toMatchObject({ state: 'unknown', knownFrom: cutover });
    expect((await status(t.ctx, { relationshipId: ines!.id, date: LocalDate.addDays(cutover, -1) })).state).toBe('active');
    const manager = bound.relationship('relationship:europe-manager');
    expect(await managerOf(t.ctx, { relationshipId: ines!.id, date: cutover })).toMatchObject({ relationshipId: manager.id });
    const history = await personHistory(t.ctx, { personId: ines!.personId });
    const lanes = history.chapters.find(chapter => chapter.relationshipId === ines!.id)?.lanes ?? [];
    expect(lanes.find(lane => lane.code === 'assignment')?.periods).toEqual([expect.objectContaining({ from: cutover, imported: true, movementId: null })]);
    const left = imported.find(row => row.registrationNumber === 'EU0903');
    expect(left?.endDate).not.toBeNull();
  }, 180_000);
});
