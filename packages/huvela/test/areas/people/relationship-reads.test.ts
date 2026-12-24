/**
 * The reads of relationships nobody named yet, through the people area's entry point:
 * `relationshipsIn` (the relationships of Legal Entities in force on a date) and
 * `relationshipByNumber`, each applying the reader's population or reading the Organization for
 * background work; and `people.movement.cancelled.v1` for a cancelled termination, which carries
 * references and no values.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  cancelMovement, cancelRelationship, confirmRelationship, createPerson, draftRelationship, relationshipByNumber, relationshipsIn,
} from '../../../server/areas/people';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import type { MovementType } from '../../../server/areas/people/relationships/core/ports';
import { peopleMovement } from '../../../server/areas/people/relationships/core/schema';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor, recordTestAuditEvent, testLegalEntities } from '../../support';
import { placementFacts } from './placement';

const day = (text: string) => LocalDate.parse(text);
const CAPABILITIES = ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage'];
const VIEW = { capability: 'huvela.people.view' } as const;
let names = 0;

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/** The test user, with an Organization-wide Grant and every class, and two Legal Entities. */
async function specialist(): Promise<{ t: TestContext; first: Id; second: Id }> {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: CAPABILITIES });
  const [first, second] = await testLegalEntities(t, 2);
  return { t, first: first!, second: second! };
}

async function person(t: TestContext): Promise<Id> {
  names += 1;
  return (await createPerson(t.ctx, { civilIdentity: { legalName: `Clara Mota ${names}`, givenNames: 'Clara', familyNames: `Mota ${names}`, birthDate: day('1991-07-12') } })).id;
}

/** Drafts and, unless `draft`, confirms an employee relationship. */
async function hire(t: TestContext, input: { legalEntityId: Id; start: string; personId?: Id; registrationNumber?: string; draft?: boolean }): Promise<Hired> {
  const personId = input.personId ?? await person(t);
  const drafted = await draftRelationship(t.ctx, {
    personId, legalEntityId: input.legalEntityId, kind: 'employee', start: day(input.start), contractTerms: { contractType: 'indefinite', weeklyHours: 40 },
    facts: await placementFacts(t, input.legalEntityId),
  });
  if (!input.draft) {
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id, registrationNumber: input.registrationNumber ?? null }, { expectedVersion: drafted.relationship.version });
  }
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId };
}

/** Applies a Movement through the Movement core directly, without the engine's proposal. */
const move = defineCommand('test.relationshipReadsMove70', async (ctx, input: { relationship: Hired; type: MovementType; effectiveDate: LocalDate; changes: Record<string, unknown> }) => {
  const subject = { id: input.relationship.id, personId: input.relationship.personId, legalEntityId: input.relationship.legalEntityId, country: 'PT', kind: 'employee' as const };
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: input.effectiveDate, proposed: input.changes });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) {
    await recordTestAuditEvent(ctx);
    return { id: null, errors };
  }
  const movement = await insertMovement(ctx, { subject, type: input.type, reasonCode: null, effectiveDate: input.effectiveDate, validated });
  await applyMovement(ctx, movement, subject);
  return { id: movement.id, errors: [] };
});

/** Ends a relationship: `lastDay` is its last day, the termination takes effect the day after. */
async function terminate(t: TestContext, relationship: Hired, lastDay: string): Promise<Id> {
  const ended = await move(t.ctx, { relationship, type: 'termination', effectiveDate: LocalDate.addDays(day(lastDay), 1), changes: { status: {} } });
  expect(ended.errors).toEqual([]);
  return ended.id!;
}

const idsOf = (rows: readonly { id: Id }[]) => rows.map(row => row.id);

describe('relationshipsIn', () => {
  it('lists the confirmed relationships of the Legal Entities in force on the date: one starting that day in, one ended the day before out', async () => {
    const { t, first, second } = await specialist();
    const long = await hire(t, { legalEntityId: first, start: '2020-03-02' });
    const starting = await hire(t, { legalEntityId: first, start: '2026-06-01' });
    const ended = await hire(t, { legalEntityId: first, start: '2021-01-04' });
    await terminate(t, ended, '2026-05-31');
    const lastDay = await hire(t, { legalEntityId: first, start: '2022-01-03' });
    await terminate(t, lastDay, '2026-06-01');
    await hire(t, { legalEntityId: first, start: '2026-06-02' });
    await hire(t, { legalEntityId: first, start: '2026-01-05', draft: true });
    const cancelled = await hire(t, { legalEntityId: first, start: '2026-12-01' });
    await cancelRelationship(t.ctx, { relationshipId: cancelled.id, reason: 'Não se apresentou' }, { expectedVersion: 2 });
    const elsewhere = await hire(t, { legalEntityId: second, start: '2019-09-02' });

    const listed = await relationshipsIn(t.ctx, { legalEntityIds: [first], on: day('2026-06-01'), reader: 'organization' });
    expect(idsOf(listed)).toEqual([long.id, lastDay.id, starting.id]);
    expect(listed[0]).toEqual({ id: long.id, personId: long.personId, legalEntityId: first, kind: 'employee', registrationNumber: '000001', start: '2020-03-02', end: null });
    expect(listed[1]).toMatchObject({ id: lastDay.id, end: '2026-06-01' });

    const both = await relationshipsIn(t.ctx, { legalEntityIds: [second, first], on: day('2026-06-01'), reader: VIEW });
    expect(new Set(idsOf(both))).toEqual(new Set([long.id, lastDay.id, starting.id, elsewhere.id]));
    expect(await relationshipsIn(t.ctx, { legalEntityIds: [], on: day('2026-06-01'), reader: VIEW })).toEqual([]);
  });

  it('narrows to Persons and kinds', async () => {
    const { t, first, second } = await specialist();
    const personId = await person(t);
    const one = await hire(t, { legalEntityId: first, start: '2024-01-02', personId });
    await hire(t, { legalEntityId: second, start: '2024-01-02', personId });
    await hire(t, { legalEntityId: first, start: '2024-01-02' });
    const on = day('2026-01-15');
    expect(idsOf(await relationshipsIn(t.ctx, { legalEntityIds: [first], on, filters: { personIds: [personId] }, reader: 'organization' }))).toEqual([one.id]);
    expect(await relationshipsIn(t.ctx, { legalEntityIds: [first], on, filters: { kinds: ['intern'] }, reader: 'organization' })).toEqual([]);
    expect(await relationshipsIn(t.ctx, { legalEntityIds: [first], on, filters: { personIds: [] }, reader: 'organization' })).toEqual([]);
    expect(await relationshipsIn(t.ctx, { legalEntityIds: [first], on, filters: { kinds: ['employee'] }, reader: 'organization' })).toHaveLength(2);
  });
});

describe('relationshipByNumber', () => {
  it('finds the confirmed relationship of a Registration Number in its Legal Entity, current or ended, and misses otherwise', async () => {
    const { t, first, second } = await specialist();
    const typed = await hire(t, { legalEntityId: first, start: '2023-04-03', registrationNumber: '004512' });
    await terminate(t, typed, '2026-03-31');
    const allocated = await hire(t, { legalEntityId: second, start: '2025-02-03' });
    expect(await relationshipByNumber(t.ctx, { legalEntityId: first, registrationNumber: ' 004512 ', reader: VIEW }))
      .toEqual({ id: typed.id, personId: typed.personId, start: '2023-04-03', end: '2026-03-31' });
    expect(await relationshipByNumber(t.ctx, { legalEntityId: second, registrationNumber: '000001', reader: 'organization' }))
      .toEqual({ id: allocated.id, personId: allocated.personId, start: '2025-02-03', end: null });
    expect(await relationshipByNumber(t.ctx, { legalEntityId: second, registrationNumber: '004512', reader: VIEW })).toBeNull();
    expect(await relationshipByNumber(t.ctx, { legalEntityId: first, registrationNumber: '999999', reader: VIEW })).toBeNull();
    expect(await relationshipByNumber(t.ctx, { legalEntityId: first, registrationNumber: '  ', reader: VIEW })).toBeNull();
  });

  it('misses a cancelled relationship, whose number stays taken', async () => {
    const { t, first } = await specialist();
    const cancelled = await hire(t, { legalEntityId: first, start: '2026-12-01', registrationNumber: '000777' });
    await cancelRelationship(t.ctx, { relationshipId: cancelled.id, reason: 'Desistiu' }, { expectedVersion: 2 });
    expect(await relationshipByNumber(t.ctx, { legalEntityId: first, registrationNumber: '000777', reader: 'organization' })).toBeNull();
  });
});

describe('access cases', () => {
  /** Relationships in two Legal Entities, and a viewer whose Grant covers only the first. */
  async function twoEntities() {
    const { t, first, second } = await specialist();
    const personId = await person(t);
    const inside = await hire(t, { legalEntityId: first, start: '2024-01-02', personId, registrationNumber: '000100' });
    const outside = await hire(t, { legalEntityId: second, start: '2024-01-02', personId, registrationNumber: '000200' });
    const viewer = await t.asUser({ id: 'viewer-first-70' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, viewer, { capabilities: ['huvela.people.view'], legalEntityIds: [first] });
    return { t, first, second, inside, outside, viewer };
  }

  it('a Grant over one Legal Entity lists and finds the relationships there, and never one of the other', async () => {
    const { first, second, inside, outside, viewer } = await twoEntities();
    const listed = await relationshipsIn(viewer.ctx, { legalEntityIds: [first, second], on: day('2026-01-15'), reader: VIEW });
    expect(idsOf(listed)).toEqual([inside.id]);
    expect(JSON.stringify(listed)).not.toContain(outside.id);
    expect(await relationshipByNumber(viewer.ctx, { legalEntityId: first, registrationNumber: '000100', reader: VIEW })).toMatchObject({ id: inside.id });
    expect(await relationshipByNumber(viewer.ctx, { legalEntityId: second, registrationNumber: '000200', reader: VIEW })).toBeNull();
  });

  it('a viewer whose Grant covers neither Legal Entity gets nothing; the Organization reader gets both', async () => {
    const { t, first, second, inside, outside } = await twoEntities();
    const [third] = await testLegalEntities(t, 1);
    const stranger = await t.asUser({ id: 'viewer-third-70' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, stranger, { capabilities: ['huvela.people.view'], legalEntityIds: [third!] });
    expect(await relationshipsIn(stranger.ctx, { legalEntityIds: [first, second], on: day('2026-01-15'), reader: VIEW })).toEqual([]);
    expect(await relationshipByNumber(stranger.ctx, { legalEntityId: first, registrationNumber: '000100', reader: VIEW })).toBeNull();
    // Background work (a reaction, a job, an import plan) reads the Organization.
    expect(new Set(idsOf(await relationshipsIn(stranger.ctx, { legalEntityIds: [first, second], on: day('2026-01-15'), reader: 'organization' })))).toEqual(new Set([inside.id, outside.id]));
  });

  it('a viewer without the Host Permission of the capability is refused', async () => {
    const { t, first } = await twoEntities();
    const denied = await t.asUser({ id: 'viewer-denied-70' }, { permissions: [] });
    await expect(relationshipsIn(denied.ctx, { legalEntityIds: [first], on: day('2026-01-15'), reader: VIEW })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(relationshipByNumber(denied.ctx, { legalEntityId: first, registrationNumber: '000100', reader: VIEW })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('another Organization finds nothing', async () => {
    const { first } = await twoEntities();
    const other = await createTestContext({ permissions: 'all' });
    await grantFor(other, other, { capabilities: CAPABILITIES });
    expect(await relationshipsIn(other.ctx, { legalEntityIds: [first], on: day('2026-01-15'), reader: 'organization' })).toEqual([]);
    expect(await relationshipByNumber(other.ctx, { legalEntityId: first, registrationNumber: '000100', reader: 'organization' })).toBeNull();
  });
});

describe('people.movement.cancelled.v1 for a cancelled termination', () => {
  it('carries the references a reacting area needs and no values, and the relationship is in force again past the cancelled end', async () => {
    const { t, first } = await specialist();
    const leaving = await hire(t, { legalEntityId: first, start: '2022-05-02' });
    // The test clock's today is 2026-11-14: a last day of 2026-11-30 is still ahead.
    const movementId = await terminate(t, leaving, '2026-11-30');
    const after = { legalEntityIds: [first], on: day('2026-12-05'), reader: 'organization' } as const;
    expect(await relationshipsIn(t.ctx, after)).toEqual([]);

    const [applied] = await t.db.select({ version: peopleMovement.version }).from(peopleMovement)
      .where(and(eq(peopleMovement.organizationId, t.organization.id), eq(peopleMovement.id, movementId)));
    await cancelMovement(t.ctx, { movementId, reason: 'Ana Mota decidiu ficar' }, { expectedVersion: applied!.version });
    const [event] = await t.db.select().from(outboxEvent)
      .where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'people.movement.cancelled.v1')));
    expect(event!.subjectId).toBe(movementId);
    expect(event!.data).toEqual({
      movementId, relationshipId: leaving.id, personId: leaving.personId, legalEntityId: first, type: 'termination', effectiveDate: '2026-12-01', factGroups: ['status'],
    });
    expect(JSON.stringify(event!.data)).not.toContain('decidiu');
    expect(await relationshipsIn(t.ctx, after)).toEqual([expect.objectContaining({ id: leaving.id, end: null })]);
  });
});
