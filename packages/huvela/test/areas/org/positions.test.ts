/**
 * Positions (ADR 0017) through the entry points of the `org` area (group `positions`) and of the
 * `people` area (group `relationships/positions`): the setting off, the backfill that turns it on,
 * the Assignment that must then reference a Position whose unit and Job it mirrors, capacity, the
 * Movements a filled Position's change writes for its holders, typed refusals, audit events, a
 * version conflict, the Positions import sheet, the access cases as data and the demo.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  enablePositions, getPosition, listPositions, positionChoices, resolvePositions, savePosition, saveJob, saveUnit, vacantPositions,
} from '../../../server/areas/org';
import { confirmRelationship, createPerson, draftRelationship, facts } from '../../../server/areas/people';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { demo as positionsDemo } from '../../../server/areas/people/relationships/positions/demo';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import { peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import { loadDemo } from '../../../server/demo/runner';
import { defineCommand } from '../../../server/kernel/http';
import { COMMIT_JOB, type RunView, VALIDATE_JOB, commitRun, getRun, previewRun, registerImportJobs, startRun, validateRun } from '../../../server/kernel/import';
import { getLegalEntity } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import positionsRoute from '../../../server/api/huvela/ui/org/positions.get';
import createPositionRoute from '../../../server/api/huvela/ui/org/positions.post';
import positionRoute from '../../../server/api/huvela/ui/org/positions/[id].get';
import changePositionRoute from '../../../server/api/huvela/ui/org/positions/[id].patch';
import enableRoute from '../../../server/api/huvela/ui/org/positions/enable.post';
import vacanciesRoute from '../../../server/api/huvela/ui/org/position-vacancies.get';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, testLegalEntities,
} from '../../support';
import { OPENED, placementFacts, placementStructure, testEstablishment } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
/** `TEST_NOW`'s date: the day the backfill switches position management on. */
const TODAY = day('2026-11-14');
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];
let names = 0;

interface World {
  readonly t: TestContext;
  readonly legalEntityId: Id;
  readonly establishmentId: Id;
  readonly unitId: Id;
  readonly jobId: Id;
}

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: PEOPLE });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const structure = await placementStructure(t);
  const establishmentId = await testEstablishment(t, legalEntityId!);
  return { t, legalEntityId: legalEntityId!, establishmentId, unitId: structure.unitId, jobId: structure.jobId };
}

async function person(t: TestContext): Promise<Id> {
  names += 1;
  return (await createPerson(t.ctx, { civilIdentity: { legalName: `Bia Prado ${names}`, givenNames: 'Bia', familyNames: `Prado ${names}`, birthDate: day('1991-03-04') } })).id;
}

/** Drafts a relationship placed by `assignment` (default: the test structure) with a full-time equivalent; returns the draft. */
async function draft(w: World, input: { start: string; assignment?: Record<string, unknown>; fte?: string }) {
  return draftRelationship(w.t.ctx, {
    personId: await person(w.t),
    legalEntityId: w.legalEntityId,
    kind: 'employee',
    start: day(input.start),
    contractTerms: input.fte ? { fullTimeEquivalent: input.fte } : {},
    facts: await placementFacts(w.t, w.legalEntityId, input.assignment ? { assignment: input.assignment } : {}),
  });
}

async function hire(w: World, input: { start: string; assignment?: Record<string, unknown>; fte?: string }): Promise<Id> {
  const drafted = await draft(w, input);
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return drafted.relationship.id;
}

const assignmentOn = async (w: World, relationshipId: Id, date: LocalDate) => {
  const read = (await facts(w.t.ctx, { relationshipId, date })).groups.assignment;
  return read?.state === 'known' ? read.value as { unitId: Id; jobId: Id; positionId: Id | null } : null;
};

/** A later Movement through the Movement core, applied at once (the engine's approval is not what these tests are about). */
const moveLater = defineCommand('test.positionsMove46', async (ctx, input: { relationshipId: Id; legalEntityId: Id; effectiveDate: LocalDate; changes: Record<string, unknown> }) => {
  const [row] = await ctx.tx.select({ personId: peopleRelationship.personId }).from(peopleRelationship).where(eq(peopleRelationship.id, input.relationshipId));
  const subject = { id: input.relationshipId, personId: row!.personId, legalEntityId: input.legalEntityId, country: 'PT', kind: 'employee' as const };
  const validated = await validateMovement(ctx, { subject, type: 'transfer', effectiveDate: input.effectiveDate, proposed: input.changes });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  const movement = await insertMovement(ctx, { subject, type: 'transfer', reasonCode: null, effectiveDate: input.effectiveDate, validated });
  return applyMovement(ctx, movement, subject);
});

let numbers = 0;
const positionInput = (w: World, extra: Record<string, unknown> = {}) => {
  numbers += 1;
  return {
    number: `T-${numbers}`,
    title: 'Analista de Testes',
    unitId: w.unitId,
    jobId: w.jobId,
    establishmentId: w.establishmentId,
    capacity: '1',
    state: 'open' as const,
    validFrom: TODAY,
    ...extra,
  };
};

describe('with position management off (the default)', () => {
  it('an Assignment needs no Position, may not name one, and the Positions page has nothing to offer', async () => {
    const w = await world();
    const relationshipId = await hire(w, { start: '2025-02-03' });
    expect(await assignmentOn(w, relationshipId, TODAY)).toMatchObject({ unitId: w.unitId, jobId: w.jobId, positionId: null });

    const named = await draft(w, { start: '2026-12-01', assignment: { unitId: w.unitId, jobId: w.jobId, positionId: relationshipId } });
    expect(named.findings.map(finding => finding.labelKey)).toContain('huvela.org.positions.errors.positions_off');

    expect(await listPositions(w.t.ctx, {})).toEqual({ on: TODAY, enabled: false, positions: [] });
    expect(await positionChoices(w.t.ctx, {})).toMatchObject({ enabled: false, positions: [] });
    await expect(savePosition(w.t.ctx, positionInput(w))).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'positions_off' } });
  });
});

describe('enabling position management', () => {
  it('backfills one Position per current Assignment and links them; a second call changes nothing', async () => {
    const w = await world();
    const first = await hire(w, { start: '2025-02-03' });
    const second = await hire(w, { start: '2025-06-02', fte: '0.5' });

    const result = await expectAuditEvent(w.t, { action: 'org.positions.backfilled' }, () => enablePositions(w.t.ctx, {}));
    expect(result).toEqual({ enabled: true, on: TODAY, created: 2, linked: 2, skipped: 0 });

    const firstNow = await assignmentOn(w, first, TODAY);
    const secondNow = await assignmentOn(w, second, TODAY);
    expect(firstNow?.positionId).toBeTruthy();
    expect(secondNow?.positionId).toBeTruthy();
    expect(firstNow?.positionId).not.toBe(secondNow?.positionId);
    // The past before the switch day is untouched: no Position is invented for it.
    expect((await assignmentOn(w, first, day('2026-01-01')))?.positionId).toBeNull();

    const list = await listPositions(w.t.ctx, {});
    expect(list.enabled).toBe(true);
    expect(list.positions.map(view => [view.unitId, view.jobId, view.capacity, view.state, view.occupancy, view.holders])).toEqual([
      [w.unitId, w.jobId, '1', 'open', 'filled', 1],
      [w.unitId, w.jobId, '0.5', 'open', 'filled', 1],
    ]);

    expect(await enablePositions(w.t.ctx, {})).toEqual({ enabled: true, on: TODAY, created: 0, linked: 0, skipped: 0 });
    expect((await listPositions(w.t.ctx, {})).positions).toHaveLength(2);
  });

  it('gives an Assignment already scheduled elsewhere its own Position from the day it starts, keeping both rows\' dates', async () => {
    const w = await world();
    const relationshipId = await hire(w, { start: '2025-02-03' });
    const quality = await saveUnit(w.t.ctx, { name: `Qualidade ${numbers}`, parentId: w.unitId, typeCode: 'department', validFrom: OPENED });
    await moveLater(w.t.ctx, { relationshipId, legalEntityId: w.legalEntityId, effectiveDate: day('2026-12-05'), changes: { assignment: { unitId: quality.id, jobId: w.jobId } } });

    expect(await enablePositions(w.t.ctx, {})).toMatchObject({ created: 2, linked: 2 });
    const now = await assignmentOn(w, relationshipId, day('2026-12-04'));
    const later = await assignmentOn(w, relationshipId, day('2026-12-05'));
    expect(now).toMatchObject({ unitId: w.unitId });
    expect(later).toMatchObject({ unitId: quality.id });
    expect(now?.positionId).toBeTruthy();
    expect(later?.positionId).toBeTruthy();
    expect(later?.positionId).not.toBe(now?.positionId);
    expect((await getPosition(w.t.ctx, { id: later!.positionId!, on: day('2026-12-05') })).current).toMatchObject({ unitId: quality.id, occupancy: 'filled' });
  });
});

describe('with position management on', () => {
  async function enabled(): Promise<World> {
    const w = await world();
    await enablePositions(w.t.ctx, {});
    return w;
  }

  it('refuses an Assignment without a Position, and fills the unit and Job from the Position it names', async () => {
    const w = await enabled();
    const without = await draft(w, { start: '2026-12-01' });
    expect(without.findings.map(finding => finding.labelKey)).toContain('huvela.org.positions.errors.position_required');

    const position = await expectAuditEvent(w.t, { action: 'org.position.created' }, () => savePosition(w.t.ctx, positionInput(w)));
    const relationshipId = await hire(w, { start: '2026-12-01', assignment: { positionId: position.id } });
    expect(await assignmentOn(w, relationshipId, day('2026-12-01'))).toMatchObject({ unitId: w.unitId, jobId: w.jobId, positionId: position.id });
    expect((await getPosition(w.t.ctx, { id: position.id, on: day('2026-12-01') })).current).toMatchObject({ occupancy: 'filled', holders: 1, used: '1', free: '0' });
  });

  it('refuses an Assignment whose unit or Job differs from its Position\'s', async () => {
    const w = await enabled();
    const other = await saveJob(w.t.ctx, { code: `OUT-${numbers}`, title: 'Outro', validFrom: OPENED });
    const position = await savePosition(w.t.ctx, positionInput(w));
    const mismatched = await draft(w, { start: '2026-12-01', assignment: { positionId: position.id, unitId: w.unitId, jobId: other.id } });
    expect(mismatched.findings.map(finding => [finding.field, finding.labelKey])).toContainEqual([['jobId'], 'huvela.org.positions.errors.position_mismatch']);
  });

  it('allows several holders while their full-time equivalents fit, and refuses one over capacity', async () => {
    const w = await enabled();
    const position = await savePosition(w.t.ctx, positionInput(w, { capacity: '1' }));
    await hire(w, { start: '2026-12-01', assignment: { positionId: position.id }, fte: '0.5' });
    await hire(w, { start: '2026-12-01', assignment: { positionId: position.id }, fte: '0.5' });
    const over = await draft(w, { start: '2026-12-15', assignment: { positionId: position.id }, fte: '0.5' });
    expect(over.findings.map(finding => finding.labelKey)).toContain('huvela.org.positions.errors.position_over_capacity');
  });

  it('lets a successor start before the holder leaves, until the handover overlap date', async () => {
    const w = await enabled();
    const position = await savePosition(w.t.ctx, positionInput(w, { overlapUntil: day('2027-01-31') }));
    await hire(w, { start: '2026-12-01', assignment: { positionId: position.id } });
    const successor = await draft(w, { start: '2027-01-04', assignment: { positionId: position.id } });
    // The holder does not leave, so the overlap ends and the slot is over capacity from 1 February.
    expect(successor.findings.map(finding => [finding.labelKey, finding.params])).toContainEqual([
      'huvela.org.positions.errors.position_over_capacity', { on: '2027-02-01', used: '2', limit: '1' },
    ]);
  });

  it('refuses a Position that is not open for a new holder', async () => {
    const w = await enabled();
    const planned = await savePosition(w.t.ctx, positionInput(w, { state: 'planned' }));
    const refused = await draft(w, { start: '2026-12-01', assignment: { positionId: planned.id } });
    expect(refused.findings.map(finding => finding.labelKey)).toContain('huvela.org.positions.errors.position_not_open');
  });

  it('changing the Job of a filled Position writes a Movement per holder in the same transaction', async () => {
    const w = await enabled();
    const position = await savePosition(w.t.ctx, positionInput(w, { capacity: '2' }));
    const ana = await hire(w, { start: '2026-12-01', assignment: { positionId: position.id } });
    const bruno = await hire(w, { start: '2026-12-01', assignment: { positionId: position.id } });
    const senior = await saveJob(w.t.ctx, { code: `SEN-${numbers}`, title: 'Analista Sênior', validFrom: OPENED });

    const changed = await savePosition(w.t.ctx, { ...positionInput(w, { capacity: '2', jobId: senior.id, validFrom: day('2027-03-01') }), number: position.number, id: position.id }, { expectedVersion: position.version });
    expect(changed.movements).toHaveLength(2);
    for (const relationshipId of [ana, bruno]) {
      expect(await assignmentOn(w, relationshipId, day('2027-03-01'))).toMatchObject({ unitId: w.unitId, jobId: senior.id, positionId: position.id });
      expect(await assignmentOn(w, relationshipId, day('2027-02-28'))).toMatchObject({ jobId: w.jobId });
    }
    const applied = (await auditEventsOf(w.t)).filter(event => event.action === 'people.movement.applied');
    expect(applied.map(event => event.subject.id)).toEqual(expect.arrayContaining([...changed.movements]));
    expect(await resolvePositions(w.t.ctx, { on: day('2027-03-01'), positionIds: [position.id] })).toMatchObject({ [position.id]: { jobId: senior.id, standing: 'valid' } });
  });

  it('refuses to close a Position in use, to lower its capacity under its holders, and to correct the Job of a filled one', async () => {
    const w = await enabled();
    const position = await savePosition(w.t.ctx, positionInput(w));
    await hire(w, { start: '2026-12-01', assignment: { positionId: position.id } });
    const base = { ...positionInput(w), number: position.number, id: position.id };
    await expect(savePosition(w.t.ctx, { ...base, state: 'closed', validFrom: day('2027-01-01') }, { expectedVersion: position.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'position_in_use' } });
    await expect(savePosition(w.t.ctx, { ...base, capacity: '0.5', validFrom: day('2027-01-01') }, { expectedVersion: position.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'capacity_below_holders' } });
    const other = await saveJob(w.t.ctx, { code: `COR-${numbers}`, title: 'Outro', validFrom: OPENED });
    await expect(savePosition(w.t.ctx, { ...base, jobId: other.id, validFrom: day('2026-12-15'), kind: 'correction', reason: 'Cargo errado' }, { expectedVersion: position.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'correction_moves_holders' } });
    // A Position nobody holds closes.
    const empty = await savePosition(w.t.ctx, positionInput(w));
    const closed = await savePosition(w.t.ctx, { ...positionInput(w), number: empty.number, id: empty.id, state: 'closed', validFrom: day('2027-01-01') }, { expectedVersion: empty.version });
    expect(closed.history.map(row => row.state)).toEqual(['open', 'closed']);
  });

  it('refuses invalid input with typed errors naming the field', async () => {
    const w = await enabled();
    await expect(savePosition(w.t.ctx, positionInput(w, { capacity: '0' }))).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'capacity_invalid', issues: [{ path: ['capacity'] }] } });
    const taken = await savePosition(w.t.ctx, positionInput(w));
    await expect(savePosition(w.t.ctx, { ...positionInput(w), number: taken.number })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'duplicate_number' } });
    await expect(savePosition(w.t.ctx, positionInput(w, { state: 'closed' }))).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'closed_at_creation' } });
    const closedUnit = await saveUnit(w.t.ctx, { name: `Fechada ${numbers}`, parentId: w.unitId, typeCode: 'department', validFrom: day('2027-06-01') });
    await expect(savePosition(w.t.ctx, positionInput(w, { unitId: closedUnit.id }))).rejects.toMatchObject({ details: { rule: 'unit_not_open' } });
  });

  it('refuses a save from a stale version', async () => {
    const w = await enabled();
    const position = await savePosition(w.t.ctx, positionInput(w));
    const body = { ...positionInput(w), number: position.number, title: 'Novo título', validFrom: '2027-01-01' };
    const saved = await w.t.request(changePositionRoute, { method: 'PATCH', params: { id: position.id }, body, headers: { 'if-match': `"${position.version}"` } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const stale = await w.t.request(changePositionRoute, { method: 'PATCH', params: { id: position.id }, body: { ...body, title: 'Outro' }, headers: { 'if-match': `"${position.version}"` } });
    expect(stale).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
  });

  it('shows vacant Positions only to HR and managers', async () => {
    const w = await enabled();
    const vacant = await savePosition(w.t.ctx, positionInput(w));
    expect((await vacantPositions(w.t.ctx, {})).map(item => item.id)).toContain(vacant.id);
    const colleague = await w.t.asUser({ id: 'colleague' }, { permissions: ['huvela.self.use'] });
    expect(await vacantPositions(colleague.ctx, {})).toEqual([]);
    expect((await colleague.request(vacanciesRoute, {})).body).toEqual([]);
  });
});

describe('the Positions import sheet', () => {
  const HEADER = 'Number [number],Title [title],Unit [unit],Job [job_code],Establishment [establishment],Capacity [capacity],State [state],Overlap [overlap_until]';
  const file = (lines: readonly string[]) => ({ name: 'org.positions.csv', content: Buffer.from([HEADER, ...lines].join('\n'), 'utf8').toString('base64') });

  async function importer(on: boolean): Promise<World & { readonly registration: string }> {
    const w = await world();
    await grantFor(w.t, w.t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit'] });
    registerImportJobs({ clock: w.t.clock });
    if (on) await enablePositions(w.t.ctx, {});
    return { ...w, registration: (await getLegalEntity(w.t.ctx, { id: w.legalEntityId })).taxId };
  }

  async function validated(t: TestContext, lines: readonly string[]): Promise<RunView> {
    const run = await startRun(t.ctx, { files: [file(lines)], mode: 'initial_load', cutoverDate: TODAY });
    await validateRun(t.ctx, { runId: run.id }, { expectedVersion: run.version });
    await t.jobs.run({ name: VALIDATE_JOB });
    return getRun(t.ctx, { runId: run.id });
  }

  const issuesOf = async (t: TestContext, run: RunView) => (await previewRun(t.ctx, { runId: run.id, sheet: 'org.positions', filter: 'issues' })).rows
    .map(row => [row.values.number, row.issues.map(issue => issue.code)]);

  it('creates Positions through savePosition, matched by number, and refuses an unknown Job or unit', async () => {
    const w = await importer(true);
    const run = await validated(w.t, [
      `IMP-1,Analista de Importação,Grupo Teste,ana-01,${w.registration},1,open,`,
      `IMP-2,Analista,Grupo Teste,NOPE,${w.registration},1,open,`,
      `IMP-3,Analista,Unidade Inexistente,ANA-01,${w.registration},1,open,`,
    ]);
    expect(await issuesOf(w.t, run)).toEqual([
      ['IMP-2', ['huvela.org.positions.errors.job_unknown']],
      ['IMP-3', ['huvela.org.positions.errors.sheet_unit_unknown']],
    ]);
    const clean = await validated(w.t, [`IMP-1,Analista de Importação,Grupo Teste,ana-01,${w.registration},1,open,`]);
    expect(clean.counts).toMatchObject({ create: 1, errors: 0 });
    await commitRun(w.t.ctx, { runId: clean.id }, { expectedVersion: clean.version });
    await w.t.jobs.run({ name: COMMIT_JOB });
    expect((await getRun(w.t.ctx, { runId: clean.id })).state).toBe('committed');
    const imported = (await listPositions(w.t.ctx, {})).positions.find(view => view.number === 'IMP-1');
    expect(imported).toMatchObject({ title: 'Analista de Importação', state: 'open', occupancy: 'vacant' });
    const again = await validated(w.t, [`IMP-1,Analista de Importação,Grupo Teste,ANA-01,${w.registration},1,open,`]);
    expect(again.counts).toMatchObject({ unchanged: 1, create: 0 });
  });

  it('refuses every row while position management is off', async () => {
    const w = await importer(false);
    const run = await validated(w.t, [`IMP-9,Analista,Grupo Teste,ANA-01,${w.registration},1,open,`]);
    expect(await issuesOf(w.t, run)).toEqual([['IMP-9', ['huvela.org.positions.errors.positions_off']]]);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/org/positions',
  route: positionsRoute,
  arrange: async (t) => {
    await enablePositions(t.ctx, {});
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { enabled: false, positions: [] } }),
});

async function arrangePosition(t: TestContext): Promise<Id> {
  const [legalEntityId] = await testLegalEntities(t, 1);
  const structure = await placementStructure(t);
  await enablePositions(t.ctx, {});
  const position = await savePosition(t.ctx, {
    number: 'ACC-1', title: 'Analista', unitId: structure.unitId, jobId: structure.jobId, establishmentId: await testEstablishment(t, legalEntityId!), capacity: '1', state: 'open', validFrom: TODAY,
  });
  return position.id;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/org/positions/[id]',
  route: positionRoute,
  arrange: async t => ({ params: { id: await arrangePosition(t) } }),
});

describeAccessCases({
  name: 'PATCH /api/huvela/ui/org/positions/[id]',
  route: changePositionRoute,
  arrange: async (t) => {
    const id = await arrangePosition(t);
    const detail = await getPosition(t.ctx, { id });
    const value = detail.current!;
    return {
      method: 'PATCH',
      params: { id },
      body: { number: detail.number, title: 'Analista Pleno', unitId: value.unitId, jobId: value.jobId, establishmentId: value.establishmentId, capacity: '1', state: 'open', validFrom: '2027-01-01' },
      headers: { 'if-match': `"${detail.version}"` },
    };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/org/positions',
  route: createPositionRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const structure = await placementStructure(t);
    await enablePositions(t.ctx, {});
    return {
      method: 'POST',
      body: { number: 'NEW-1', title: 'Analista', unitId: structure.unitId, jobId: structure.jobId, establishmentId: await testEstablishment(t, legalEntityId!), capacity: '1', state: 'open', validFrom: '2026-11-14' },
    };
  },
  // Another Organization has position management off and none of the unit, Job or Establishment.
  anotherOrganization: response => expect(response).toMatchObject({ status: 422 }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/org/positions/enable',
  route: enableRoute,
  arrange: async () => ({ method: 'POST', body: {} }),
  // The switch is about the requesting Organization only: another one backfills its own (nothing).
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { created: 0, linked: 0 } }),
});

describe('the demo', () => {
  it('switches position management on by the backfill, with one open and one frozen Position in Production and one planned in Technology', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
        { module: 'people-positions', demo: { dependsOn: ['people-relationships'], seed: positionsDemo.seed } },
      ],
    });
    const today = await listPositions(t.ctx, { includeClosed: true });
    expect(today.enabled).toBe(true);
    const byNumber = new Map(today.positions.map(view => [view.number, view]));
    expect(byNumber.get('PRD-101')).toMatchObject({ state: 'open', occupancy: 'vacant' });
    expect(byNumber.get('PRD-102')).toMatchObject({ state: 'frozen' });
    const backfilled = today.positions.filter(view => view.number.startsWith('P-'));
    expect(backfilled.length).toBeGreaterThan(40);
    expect(backfilled.every(view => view.occupancy !== 'vacant')).toBe(true);
    const later = await listPositions(t.ctx, { on: LocalDate.addDays(TODAY, 70) });
    expect(later.positions.find(view => view.number === 'TEC-101')).toMatchObject({ state: 'planned' });
  }, 300_000);
});
