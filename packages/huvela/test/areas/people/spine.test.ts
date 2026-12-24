/**
 * Operation group `spine` of the `people` area and the `import` kernel's `historyCompleteSince`
 * through their entry points (ADR 0162): the Population Spine follows hires and
 * Movements in their own transaction, as of a period and as known at an instant, with the units
 * above each unit; an exit carries its Separation Class and a group transfer is no exit; a
 * retained-restricted relationship counts only through the open-tier flag, and not at all once the
 * Organization switches workforce statistics off (coverage then says history is truncated); an
 * objection and the personnel record's disposal delete its rows; an Opening State run sets
 * `historyCompleteSince`, which the spine's coverage reads; typed errors and audit events.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { saveUnit } from '../../../server/areas/org';
import { fictionalNif } from '../../../server/demo/domain/numbers';
import {
  HISTORY_TRUNCATED, WORKFORCE_STATISTICS, allocations, confirmRelationship, correctChain, createPerson, draftRelationship, populationSpine, saveSpineSettings, spine,
  spineSettings,
} from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { subjectOf } from '../../../server/areas/people/movements/engine/rows';
import { privacy as peoplePrivacy } from '../../../server/areas/people/privacy';
import { draftTermination } from '../../../server/areas/people/relationships/chains/ending';
import type { MovementType } from '../../../server/areas/people/relationships/core/domain/movement-types';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import { privacy as personnelPrivacy } from '../../../server/areas/people/relationships/core/privacy';
import { findRelationship } from '../../../server/areas/people/relationships/core/rows';
import { peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import { peopleSpine, peopleSpineAllocation } from '../../../server/areas/people/spine/schema';
import {
  ANALYTICS_CAPABILITY, type FactSourceRegistration, type MetricDefinition, type Period, type StandardScope, dataVersion, evaluate, registerFactSource, registerMetric,
} from '../../../server/kernel/analytics';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { underDisposal } from '../../../server/kernel/audit';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { COMMIT_JOB, type RunView, VALIDATE_JOB, commitRun, getRun, historyCompleteSince, registerImportJobs, startRun, validateRun } from '../../../server/kernel/import';
import { drainOutbox } from '../../../server/kernel/outbox';
import { Duration } from '../../../server/kernel/quantities';
import { objectToStatistics, registerProcessingDeclarations, retentionStateOf } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { listLegalEntities } from '../../../server/kernel/structure';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import {
  TEST_NOW, type TestContext, createTestContext, expectAuditEvent, grantFor, recordTestAuditEvent, testLegalEntities,
} from '../../support';
import { OPENED, placementFacts, placementStructure } from './placement';

const day = (text: string) => LocalDate.parse(text);
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage', 'huvela.movements.request'];
const YEARS = { from: day('2023-01-01'), to: day('2026-12-31') };
let names = 0;

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(
    registerDefaults('access', accessDefaults),
    registerDefaults('people', peopleDefaults),
    registerProcessingDeclarations(peoplePrivacy.map(declaration => ({ module: 'people', declaration })) as never),
  );
});
afterAll(() => {
  while (cleanups.length > 0) cleanups.pop()!();
});

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

interface World {
  readonly t: TestContext;
  readonly clock: ReturnType<typeof manualClock>;
  readonly first: Id;
  readonly second: Id;
  readonly root: Id;
  readonly child: Id;
  readonly jobId: Id;
}

async function world(): Promise<World> {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ permissions: 'all', clock });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [first, second] = await testLegalEntities(t, 2);
  const structure = await placementStructure(t);
  const child = await saveUnit(t.ctx, { name: 'Vendas', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: OPENED });
  return { t, clock, first: first!, second: second!, root: structure.unitId, child: child.id, jobId: structure.jobId };
}

async function hire(t: TestContext, input: { legalEntityId: Id; start: string; personId?: Id }): Promise<Hired> {
  names += 1;
  const personId = input.personId ?? (await createPerson(t.ctx, { civilIdentity: { legalName: `Rita Moura ${names}`, givenNames: 'Rita', familyNames: `Moura ${names}`, birthDate: day('1988-03-14') } })).id;
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: input.legalEntityId, kind: 'employee', start: day(input.start), contractTerms: {}, facts: await placementFacts(t, input.legalEntityId) });
  expect(drafted.findings.filter(finding => finding.severity === 'error'), JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId };
}

/** A later Movement through the Movement core, as the placement tests apply one. */
const move = defineCommand('test.spineMove', async (ctx, input: { hired: Hired; type: MovementType; effectiveDate: LocalDate; changes: Record<string, unknown> }) => {
  const subject = { id: input.hired.id, personId: input.hired.personId, legalEntityId: input.hired.legalEntityId, country: 'PT', kind: 'employee' as const };
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: input.effectiveDate, proposed: input.changes });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  const movement = await insertMovement(ctx, { subject, type: input.type, reasonCode: null, effectiveDate: input.effectiveDate, validated });
  return applyMovement(ctx, movement, subject);
});

/** A termination applied at once, as the chains group's demo applies one. */
const terminate = defineCommand('test.spineTerminate', async (ctx, input: { relationshipId: Id; lastDay: LocalDate; reasonCode: string }) => {
  const { movement } = await draftTermination(ctx, await findRelationship(ctx, input.relationshipId, { lock: true }), { lastDay: input.lastDay, reasonCode: input.reasonCode });
  const { subject } = await subjectOf(ctx, input.relationshipId, { lock: true });
  return applyMovement(ctx, movement, subject);
});

/** The personnel record's disposal, as the privacy module's execution runs its erase handler. */
const dispose = defineCommand('test.spineDispose', async (ctx, input: { personId: Id; legalEntityId: Id }) => {
  await underDisposal(ctx, () => personnelPrivacy[0].erase(ctx, input.personId, { legalEntityId: input.legalEntityId }));
  await recordTestAuditEvent(ctx);
  return {};
});

/** The spine registration's own reads, inside a query as the engine calls them. */
const coverage = defineQuery('test.spineCoverage', async (ctx, input: { scope: StandardScope; period: Period }) => populationSpine.coverage(ctx, input.scope, input.period));
const closedThrough = defineQuery('test.spineClosedThrough', async ctx => populationSpine.closedThrough(ctx, { kind: 'organization' }));
const versionOf = defineQuery('test.spineRelationshipVersion', async (ctx, input: { id: Id }) => (await findRelationship(ctx, input.id)).version);

const rowsOf = (t: TestContext, ids: readonly Id[], extra: Partial<Parameters<typeof spine>[1]> = {}) => spine(t.ctx, { period: YEARS, relationshipIds: ids, ...extra });
const stored = (t: TestContext, id: Id) => t.db.select().from(peopleSpine).where(and(eq(peopleSpine.organizationId, t.organization.id), eq(peopleSpine.relationshipId, id)));

describe('the spine of a relationship', () => {
  it('follows a hire and a Movement in their own transaction, as of a period and as known at an instant', async () => {
    const { t, clock, first, root, child, jobId } = await world();
    const ana = await hire(t, { legalEntityId: first, start: '2024-01-02' });
    const beforeMove = clock.now();
    clock.advance(Duration.hours(24));
    const version = (await dataVersion(t.ctx, { sources: ['people.spine'] }))['people.spine']!;
    await move(t.ctx, { hired: ana, type: 'transfer', effectiveDate: day('2025-03-01'), changes: { assignment: { unitId: child, jobId } } });
    expect((await dataVersion(t.ctx, { sources: ['people.spine'] }))['people.spine']).toBeGreaterThan(version);

    const now = await rowsOf(t, [ana.id]);
    expect(now.map(row => [row.from, row.to, row.units])).toEqual([['2024-01-02', '2025-02-28', [root]], ['2025-03-01', null, [root, child]]]);
    expect(now[0]).toMatchObject({
      personId: ana.personId,
      legalEntityId: first,
      restricted: false,
      unitId: root,
      jobId,
      relationshipStart: '2024-01-02',
      ending: null,
      values: { kind: 'employee', counts_as_headcount: 'true', tracks_time: 'true', contract_type: 'indefinite', succession_kind: null },
    });
    expect((await rowsOf(t, [ana.id], { asOf: day('2025-06-01'), period: undefined })).map(row => row.from)).toEqual(['2025-03-01']);
    expect((await rowsOf(t, [ana.id], { scope: { kind: 'unit', id: child } })).map(row => row.from)).toEqual(['2025-03-01']);
    expect(await rowsOf(t, [ana.id], { scope: { kind: 'legal_entity', id: 'other' } })).toEqual([]);

    const known = await rowsOf(t, [ana.id], { asKnownAt: beforeMove });
    expect(known.map(row => [row.from, row.to, row.units])).toEqual([['2024-01-02', null, [root]]]);
    expect(await rowsOf(t, [ana.id], { asKnownAt: Instant.parse('2020-01-01T00:00:00.000Z') })).toEqual([]);

    const shares = await allocations(t.ctx, { period: YEARS, relationshipIds: [ana.id] });
    expect(shares).toEqual([expect.objectContaining({ relationshipId: ana.id, from: '2024-01-02', to: null, share: '1', restricted: false })]);
  });

  it('ends an exit with its Separation Class, and a group transfer is no exit', async () => {
    const { t, first, second } = await world();
    const leaver = await hire(t, { legalEntityId: first, start: '2024-01-02' });
    await terminate(t.ctx, { relationshipId: leaver.id, lastDay: day('2026-06-30'), reasonCode: 'resignation' });
    const [last] = (await rowsOf(t, [leaver.id])).slice(-1);
    expect(last).toMatchObject({ to: '2026-06-30', ending: { lastDay: '2026-06-30', chained: false, separationClass: 'voluntary' } });

    const before = await hire(t, { legalEntityId: first, start: '2023-02-01' });
    await terminate(t.ctx, { relationshipId: before.id, lastDay: day('2025-06-30'), reasonCode: 'group_transfer' });
    const after = await hire(t, { legalEntityId: second, start: '2025-07-01', personId: before.personId });
    await correctChain(t.ctx, {
      relationshipId: after.id,
      predecessorRelationshipId: before.id,
      successionKind: 'group_transfer',
      recognisedServiceFrom: day('2023-02-01'),
      reason: 'Transferência entre empresas do grupo',
    }, { expectedVersion: await versionOf(t.ctx, { id: after.id }) });
    const rows = await rowsOf(t, [before.id, after.id]);
    expect(rows.find(item => item.relationshipId === before.id)).toMatchObject({ to: '2025-06-30', ending: { chained: true, separationClass: null } });
    expect(rows.find(item => item.relationshipId === after.id)).toMatchObject({ from: '2025-07-01', values: { succession_kind: 'group_transfer' }, ending: null });
  });
});

describe('restricted records and workforce statistics', () => {
  const employment = (code: string, restricted: FactSourceRegistration['restricted']): FactSourceRegistration => ({
    code,
    version: 1,
    grain: 'interval',
    subject: 'relationship',
    columns: {
      relationship: { role: 'key', type: 'id', dataClass: 'employment' },
      from: { role: 'from', type: 'date', dataClass: 'employment' },
      to: { role: 'to', type: 'date', dataClass: 'employment' },
    },
    closedThrough: async () => null,
    supportsAsKnownAt: true,
    coverage: async () => ({ completeSince: null }),
    excludesKey: null,
    restricted,
    async rows(ctx, input) {
      return (await spine(ctx, { period: input.period, relationshipIds: input.relationshipIds, asKnownAt: input.asKnownAt })).map(row => ({ relationship: row.relationshipId, from: row.from, to: row.to }));
    },
  });
  const headcountOver = (source: string): MetricDefinition => ({
    version: 1,
    change: 'compatible',
    changelogKey: 'huvela.test.changelog',
    aggregation: 'count',
    of: { source, window: 'reference_date', kind: 'rows', where: { counts_as_headcount: ['true'] } },
    unit: 'count',
    additivity: 'semi_additive_time',
    dimensions: [],
    filters: [],
    tier: 'open',
    zeroDenominator: 'not_applicable',
    formulaKey: 'huvela.test.formula',
    fixture: { query: on => ({ period: { from: on, to: on } }), expected: 0 },
  });

  beforeAll(() => {
    cleanups.push(
      registerFactSource(employment('test.spine_employment', 'counts_in_open_tier')),
      registerFactSource(employment('test.spine_employment_strict', 'excluded')),
      registerMetric({ code: 'test.spine_headcount', labelKey: 'huvela.test.headcount', definition: headcountOver('test.spine_employment') }),
      registerMetric({ code: 'test.spine_headcount_strict', labelKey: 'huvela.test.headcount', definition: headcountOver('test.spine_employment_strict') }),
    );
  });

  it('counts a retained-restricted relationship only through the open-tier flag, and not at all once the activity is off', async () => {
    const { t, first } = await world();
    const stays = await hire(t, { legalEntityId: first, start: '2024-01-02' });
    const leaver = await hire(t, { legalEntityId: first, start: '2024-01-02' });
    // Past the operational window at once (180 days by default), so the personnel record is retained-restricted.
    await terminate(t.ctx, { relationshipId: leaver.id, lastDay: day('2026-03-31'), reasonCode: 'resignation' });
    expect(await drainOutbox(t.ctx)).toMatchObject({ gaveUp: 0 });
    const record = defineQuery('test.spineRetention', async ctx => retentionStateOf(ctx, { activity: 'people.personnel_record', legalEntityId: first, personId: leaver.personId }));
    expect((await record(t.ctx, {})).state).toBe('retained_restricted');
    expect((await rowsOf(t, [leaver.id]))[0]).toMatchObject({ restricted: true });
    expect((await rowsOf(t, [stays.id]))[0]).toMatchObject({ restricted: false });

    const viewer = await t.asUser({ id: 'analyst', name: 'Analista de Pessoas' }, { permissions: 'all' });
    await grantFor(t, viewer, { capabilities: [ANALYTICS_CAPABILITY], dataClasses: ['directory', 'employment'] });
    const march = { from: day('2026-03-01'), to: day('2026-03-31') };
    const headcount = (metric: string) => evaluate(viewer.ctx, { metric, period: march, granularity: 'month', scope: { kind: 'organization' } });
    expect((await headcount('test.spine_headcount')).cells[0]).toMatchObject({ state: 'value', value: 2 });
    const strict = await headcount('test.spine_headcount_strict');
    expect(strict.cells[0]).toMatchObject({ state: 'value', value: 1 });
    expect(strict.explanation.exclusions).toEqual([{ code: 'restricted_records', count: 1 }]);

    const settings = await spineSettings(t.ctx, {});
    expect(settings).toEqual({ workforceStatistics: true, graceDays: 5, version: 0 });
    await expectAuditEvent(t, { action: 'people.setting.changed' }, () => saveSpineSettings(t.ctx, { workforceStatistics: false }, { expectedVersion: 0 }));
    expect(await rowsOf(t, [leaver.id])).toEqual([]);
    expect((await headcount('test.spine_headcount')).cells[0]).toMatchObject({ state: 'value', value: 1 });
    expect(await coverage(t.ctx, { scope: { kind: 'organization' }, period: march })).toEqual({ completeSince: null, notes: [HISTORY_TRUNCATED] });
    await saveSpineSettings(t.ctx, { workforceStatistics: true }, { expectedVersion: 1 });
    expect(await rowsOf(t, [leaver.id])).toHaveLength(1);
    expect(await coverage(t.ctx, { scope: { kind: 'organization' }, period: march })).toEqual({ completeSince: null, notes: [] });
  });

  it('deletes a Person\'s rows on an objection and keeps them out of every rebuild', async () => {
    const { t, first, child, jobId } = await world();
    const ana = await hire(t, { legalEntityId: first, start: '2024-01-02' });
    expect(await stored(t, ana.id)).toHaveLength(1);
    await expectAuditEvent(t, { action: 'privacy.statistics_objection.recorded' }, () => objectToStatistics(t.ctx, { activity: WORKFORCE_STATISTICS, personId: ana.personId }));
    expect(await stored(t, ana.id)).toEqual([]);
    await move(t.ctx, { hired: ana, type: 'transfer', effectiveDate: day('2025-03-01'), changes: { assignment: { unitId: child, jobId } } });
    expect(await stored(t, ana.id)).toEqual([]);
    expect(await rowsOf(t, [ana.id])).toEqual([]);
    expect(await rowsOf(t, [ana.id], { asKnownAt: TEST_NOW })).toEqual([]);
  });

  it('deletes the rows with the personnel record at disposal, no token kept', async () => {
    const { t, first } = await world();
    const ana = await hire(t, { legalEntityId: first, start: '2024-01-02' });
    const other = await hire(t, { legalEntityId: first, start: '2024-01-02' });
    await terminate(t.ctx, { relationshipId: ana.id, lastDay: day('2025-06-30'), reasonCode: 'resignation' });
    expect(await stored(t, ana.id)).toHaveLength(1);
    await dispose(t.ctx, { personId: ana.personId, legalEntityId: first });
    expect(await stored(t, ana.id)).toEqual([]);
    expect(await t.db.select().from(peopleSpineAllocation).where(inArray(peopleSpineAllocation.relationshipId, [ana.id]))).toEqual([]);
    expect(await stored(t, other.id)).toHaveLength(1);
  });
});

describe('typed errors', () => {
  it('refuses settings out of range, without the Permission or on a stale version', async () => {
    const { t } = await world();
    await expect(saveSpineSettings(t.ctx, { graceDays: 40 }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.people.spine.errors.settings' });
    await expect(saveSpineSettings(t.ctx, { graceDays: 3 }, { expectedVersion: 4 })).rejects.toMatchObject({ code: 'version_conflict' });
    const clerk = await t.asUser({ id: 'clerk', name: 'Auxiliar' }, { permissions: ['huvela.people.view'] });
    await expect(saveSpineSettings(clerk.ctx, { graceDays: 3 }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'no_permission' });
    expect(await saveSpineSettings(t.ctx, { graceDays: 3 }, { expectedVersion: 0 })).toEqual({ workforceStatistics: true, graceDays: 3, version: 1 });
    expect(await closedThrough(t.ctx, {})).toBe('2026-10-31');
    await expect(spine(t.ctx, { relationshipIds: [] } as never)).rejects.toThrow(/asOf/);
  });
});

// ---------------------------------------------------------------------------------------------
// The Opening State

const CUTOVER = day('2026-10-01');
const NIF = fictionalNif('test:people-spine:company', 'company');
const ENTITY = { legal_entity_country: 'PT', legal_entity_tax_id: NIF };

function file(sheet: string, rows: readonly Readonly<Record<string, string>>[]): { name: string; content: string } {
  const columns = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = [columns.join(','), ...rows.map(row => columns.map(code => quote(row[code] ?? '')).join(','))];
  return { name: `${sheet}.csv`, content: Buffer.from(lines.join('\r\n'), 'utf8').toString('base64') };
}

const openingFiles = () => [
  file('structure.legal_entities', [{ country: 'PT', tax_id: NIF, legal_name: 'Oficina Teste, Lda.', currency: 'EUR', time_zone: 'Europe/Lisbon' }]),
  file('structure.establishments', [{ ...ENTITY, registration_number: NIF, name: 'Sede', head_office: 'sim', opened_on: '2000-01-01' }]),
  file('org.cost_centres', [{ code: 'CC-ADM', name: 'Administração', valid_from: '2000-01-01' }]),
  file('org.units', [{ path: 'Oficina Teste', type_code: 'company', default_cost_centre_code: 'CC-ADM', opened_on: '2000-01-01' }]),
  file('org.jobs', [{ code: 'GER-01', title: 'Gerente', valid_from: '2000-01-01' }]),
  file('people.persons', [{
    identifier_scheme: 'tax_id', identifier_country: 'PT', identifier_value: '244444444', legal_name: 'Bruno Teixeira Lopes', given_names: 'Bruno', family_names: 'Teixeira Lopes',
    birth_date: '1982-11-20', nationalities: 'PT', personal_email: '',
  }]),
  file('people.relationships', [{
    person_identifier_scheme: 'tax_id', person_identifier_country: 'PT', person_identifier_value: '244444444', ...ENTITY, registration_number: '1002', kind: 'employee',
    admission_date: '2015-06-01', last_day: '', end_reason: '', contract_type: 'indefinite', weekly_hours: '40', establishment_registration_number: NIF, arrangement: 'on_site',
    unit_path: 'Oficina Teste', job_code: 'GER-01', cost_allocation: 'CC-ADM',
  }]),
  file('people.managers', [{ ...ENTITY, registration_number: '1002', reporting_mode: 'unit_head', manager_registration_number: '' }]),
  file('people.unit_heads', [{ unit_path: 'Oficina Teste', ...ENTITY, registration_number: '1002' }]),
];

describe('an Opening State run', () => {
  let t: TestContext;
  let run: RunView;

  beforeAll(async () => {
    t = await createTestContext({ permissions: 'all' });
    await grantFor(t, t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit', 'huvela.people.view', 'huvela.people.manage'] });
    registerImportJobs({ clock: t.clock });
    await ensureDefaults(t.ctx);
    const started = await startRun(t.ctx, { files: openingFiles(), mode: 'initial_load', cutoverDate: CUTOVER });
    expect(started.historyCompleteSince).toBeNull();
    await validateRun(t.ctx, { runId: started.id }, { expectedVersion: started.version });
    await t.jobs.run({ name: VALIDATE_JOB });
    const ready = await getRun(t.ctx, { runId: started.id });
    expect(ready).toMatchObject({ state: 'validated', counts: { errors: 0 } });
    await commitRun(t.ctx, { runId: ready.id }, { expectedVersion: ready.version });
    await t.jobs.run({ name: COMMIT_JOB });
    run = await getRun(t.ctx, { runId: ready.id });
  });

  it('sets historyCompleteSince at the commit, the cutover by default, for the Legal Entities it loaded', async () => {
    expect(run).toMatchObject({ state: 'committed', historyCompleteSince: '2026-10-01' });
    const [entity] = await listLegalEntities(t.ctx, { includeInactive: true });
    expect(await historyCompleteSince(t.ctx, { legalEntityIds: [entity!.id] })).toBe('2026-10-01');
    expect(await historyCompleteSince(t.ctx, { legalEntityIds: [] })).toBeNull();
    expect(await historyCompleteSince(t.ctx, { legalEntityIds: null })).toBe('2026-10-01');
    expect(await coverage(t.ctx, { scope: { kind: 'legal_entity', id: entity!.id }, period: YEARS })).toEqual({ completeSince: '2026-10-01', notes: [] });
  });

  it('builds the imported relationship\'s spine: unknown coordinates before the cutover, the imported ones from it', async () => {
    const [relationship] = await t.db.select().from(peopleRelationship).where(eq(peopleRelationship.organizationId, t.organization.id));
    const rows = await spine(t.ctx, { period: YEARS, relationshipIds: [relationship!.id] });
    expect(rows.map(row => [row.from, row.to, row.unitId === null, row.relationshipStart])).toEqual([['2015-06-01', '2026-09-30', true, '2015-06-01'], ['2026-10-01', null, false, '2015-06-01']]);
  });

  it('refuses a history date after the cutover, or on a run that is not an initial load', async () => {
    await expect(startRun(t.ctx, { files: openingFiles(), mode: 'initial_load', cutoverDate: CUTOVER, historyCompleteSince: day('2026-11-01') }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.import.errors.history_after_cutover' });
    await expect(startRun(t.ctx, { files: openingFiles(), mode: 'changes', cutoverDate: CUTOVER, historyCompleteSince: day('2026-01-01') }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.import.errors.history_not_initial_load' });
  });
});

describe('copy', () => {
  const read = (locale: string, name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../i18n/locales/${locale}/${name}.json`, import.meta.url)), 'utf8')) as { huvela: { people: { spine: Record<string, unknown> } } };

  it('names every spine dimension and the coverage note in the three locales', () => {
    for (const locale of ['pt-br', 'en', 'es']) {
      const copy = read(locale, 'people-spine').huvela.people.spine as { dimensions: Record<string, string>; coverage: Record<string, string> };
      for (const [code, dimension] of Object.entries(populationSpine.dimensions)) {
        expect(dimension.labelKey).toBe(`huvela.people.spine.dimensions.${code}`);
        expect(copy.dimensions[code], `${locale} ${code}`).toBeTruthy();
      }
      expect(copy.coverage.history_truncated).toBeTruthy();
    }
  });
});
