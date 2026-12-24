/**
 * The Actor Stage (ADR 0081) and `endGrantsOf`, through the access module's entry point: access
 * cases as data for pre-hires, former workers and workers with a linked Host User; what the
 * viewer's own summary says; the refusal a screen receives; ending every Grant of one user inside
 * the caller's command.
 */
import { and, eq, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { compose } from '../../../server/composition';
import {
  type ActorStage, type WriteRequest, authorize, endGrantsOf, listGrants, myAccess, population, readWithAccess, registerCapability,
} from '../../../server/kernel/access';
import { recordAuditEvent } from '../../../server/kernel/audit';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import { LocalDate } from '../../../server/kernel/time';
import {
  type TestContext, accessAdministrator, auditEventsOf, createFixtureTables, createTestContext, grantFor, linkFor, recordTestAuditEvent, testLegalEntities, testSubjectKind,
} from '../../support';
import { accessSampleRecord, createRecord, selfRoute } from './sample';

beforeAll(async () => {
  await createFixtureTables({ accessSampleRecord });
  compose();
});

const day = (text: string) => LocalDate.parse(text);
const subjectColumns = { person: accessSampleRecord.personId, relationship: accessSampleRecord.relationshipId, legalEntity: accessSampleRecord.legalEntityId };

const readSample = defineQuery('access-stage-test.read', async (ctx, input: { capability: string }) => readWithAccess(ctx, {
  capability: input.capability,
  subjectKind: testSubjectKind,
  subject: subjectColumns,
  tables: accessSampleRecord,
  query: ({ where, select }) => ctx.tx.select({ id: accessSampleRecord.id, name: accessSampleRecord.name, ...select }).from(accessSampleRecord)
    .where(and(eq(accessSampleRecord.organizationId, ctx.organization.id), where)),
}));

const countSample = defineQuery('access-stage-test.count', async (ctx, input: { capability: string }) => {
  const where = await population(ctx, { capability: input.capability, subject: subjectColumns });
  const [row] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(accessSampleRecord)
    .where(and(eq(accessSampleRecord.organizationId, ctx.organization.id), where));
  return row?.count ?? 0;
});

const ask = defineQuery('access-stage-test.authorize', async (ctx, input: WriteRequest) => authorize(ctx, input));

interface Span {
  readonly start: string;
  readonly end?: string;
}

/**
 * A Person with these relationships (today is 2026-11-14), a record about them, and a Host User
 * holding every Permission and the viewer's Grant over everyone, linked to them.
 */
async function linkedActor(spans: readonly Span[]) {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.people.manage'] });
  const [paulista] = await testLegalEntities(t, 1);
  const legalEntityId = paulista!;
  const personId = t.people.addPerson({ name: 'Isabela Vieira' });
  const relationships = spans.map(span => t.people.addRelationship({ personId, legalEntityId, start: day(span.start), end: span.end ? day(span.end) : null }));
  const current = relationships.at(-1);
  const subject = { personId, relationshipId: current?.relationshipId ?? null, legalEntityId: current ? legalEntityId : null };
  await createRecord(t.ctx, { personId, ...(current ? { relationshipId: current.relationshipId, legalEntityId } : {}), name: 'Own record' });
  const user = await t.asUser({ id: 'isabela', name: 'Isabela Vieira' }, { permissions: 'all' });
  await grantFor(t, user, { capabilities: ['huvela.people.view'] });
  await linkFor(t, user, personId);
  return { t, user, subject };
}

/** Whether the actor reads under `capability`: `read` (rows come back) or the rule that refused it. */
async function reach(user: TestContext, capability: string): Promise<'read' | string> {
  try {
    const rows = await readSample(user.ctx, { capability });
    return rows.length > 0 ? 'read' : 'nothing';
  }
  catch (error) {
    return (error as { details?: { rule?: string } }).details?.rule ?? String(error);
  }
}

const STAGE_REFUSED = 'access.stage';
const SAMPLE_FOR_FORMER = 'huvela.sample.former_view';

const cases: readonly { name: string; spans: readonly Span[]; stage: ActorStage; reads: Readonly<Record<string, 'read' | string>> }[] = [
  {
    name: 'a pre-hire with a linked user',
    spans: [{ start: '2026-12-05' }],
    stage: 'pre_hire',
    reads: {
      'huvela.directory.view': STAGE_REFUSED,
      'huvela.team.use': STAGE_REFUSED,
      'huvela.self.use': STAGE_REFUSED,
      'huvela.people.view': STAGE_REFUSED,
      [SAMPLE_FOR_FORMER]: STAGE_REFUSED,
    },
  },
  {
    name: 'a Person with no relationship yet',
    spans: [],
    stage: 'pre_hire',
    reads: { 'huvela.directory.view': STAGE_REFUSED, 'huvela.team.use': STAGE_REFUSED },
  },
  {
    name: 'a former worker',
    spans: [{ start: '2020-03-02', end: '2025-06-30' }],
    stage: 'former',
    reads: {
      'huvela.directory.view': STAGE_REFUSED,
      'huvela.team.use': STAGE_REFUSED,
      'huvela.people.view': STAGE_REFUSED,
      'huvela.self.use': 'read',
      [SAMPLE_FOR_FORMER]: 'read',
    },
  },
  {
    name: 'a worker',
    spans: [{ start: '2024-01-02' }],
    stage: 'worker',
    reads: { 'huvela.directory.view': 'read', 'huvela.team.use': 'read', 'huvela.self.use': 'read', 'huvela.people.view': 'read', [SAMPLE_FOR_FORMER]: 'read' },
  },
  {
    name: 'a Person with one ended and one current relationship',
    spans: [{ start: '2018-01-02', end: '2020-12-31' }, { start: '2024-01-02' }],
    stage: 'worker',
    reads: { 'huvela.directory.view': 'read', 'huvela.team.use': 'read', 'huvela.self.use': 'read' },
  },
];

describe('access cases: the Actor Stage', () => {
  for (const item of cases) {
    it(`${item.name} is ${item.stage} and reaches only what the stage opens`, async () => {
      const unregister = registerCapability(SAMPLE_FOR_FORMER, { owner: 'sample', self: 'read', manager: 'read', stages: ['worker', 'former'] });
      try {
        const { user } = await linkedActor(item.spans);
        expect((await myAccess(user.ctx, {})).stage).toBe(item.stage);
        const reached: Record<string, string> = {};
        for (const capability of Object.keys(item.reads)) reached[capability] = await reach(user, capability);
        expect(reached).toEqual(item.reads);
      }
      finally {
        unregister();
      }
    });
  }

  it('an actor linked to no Person acts through Grants alone, unconfined', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await grantFor(t, t, { capabilities: ['huvela.people.manage'] });
    const [paulista] = await testLegalEntities(t, 1);
    const worker = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista!, start: day('2024-01-02') });
    await createRecord(t.ctx, { personId: worker.personId, relationshipId: worker.relationshipId, legalEntityId: paulista!, name: 'Record' });
    const processor = await t.asUser({ id: 'processor' }, { permissions: 'all' });
    await grantFor(t, processor, { capabilities: ['huvela.people.view'] });
    expect(await myAccess(processor.ctx, {})).toMatchObject({ stage: null, stageCapabilities: null });
    expect(await reach(processor, 'huvela.people.view')).toBe('read');
    expect(await reach(processor, 'huvela.directory.view')).toBe('nothing');
  });

  it('refuses a write outside the stage, and allows one the stage opens', async () => {
    const preHire = await linkedActor([{ start: '2026-12-05' }]);
    await expect(ask(preHire.user.ctx, { capability: 'huvela.self.use', subject: preHire.subject, classes: ['directory'] }))
      .rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.access.errors.stage', details: { rule: STAGE_REFUSED } });
    const former = await linkedActor([{ start: '2020-03-02', end: '2025-06-30' }]);
    await expect(ask(former.user.ctx, { capability: 'huvela.self.use', subject: former.subject, classes: ['directory'] }))
      .resolves.toEqual({ allowedBy: { rule: 'access.self' } });
    await expect(ask(former.user.ctx, { capability: 'huvela.people.manage', subject: former.subject, classes: ['directory'] }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: STAGE_REFUSED } });
  });

  it('counts nobody outside the stage', async () => {
    const preHire = await linkedActor([{ start: '2026-12-05' }]);
    expect(await countSample(preHire.user.ctx, { capability: 'huvela.team.use' })).toBe(0);
    const worker = await linkedActor([{ start: '2024-01-02' }]);
    expect(await countSample(worker.user.ctx, { capability: 'huvela.team.use' })).toBe(1);
  });

  it('tells the viewer\'s screens the stage and what it opens', async () => {
    const preHire = await linkedActor([{ start: '2026-12-05' }]);
    const summary = await myAccess(preHire.user.ctx, {});
    expect(summary.stage).toBe('pre_hire');
    expect(summary.stageCapabilities).not.toContain('huvela.self.use');
    expect(summary.stageCapabilities).not.toContain('huvela.team.use');
    const former = await linkedActor([{ start: '2020-03-02', end: '2025-06-30' }]);
    expect((await myAccess(former.user.ctx, {})).stageCapabilities).toContain('huvela.self.use');
    const worker = await linkedActor([{ start: '2024-01-02' }]);
    expect(await myAccess(worker.user.ctx, {})).toMatchObject({ stage: 'worker', stageCapabilities: null });
  });

  it('answers a route outside the stage with the typed refusal the screen shows as its no-access state', async () => {
    const { user } = await linkedActor([{ start: '2026-12-05' }]);
    const response = await user.request(selfRoute, { method: 'GET', params: { id: '00000000-0000-4000-8000-000000000000' } });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: 'no_access', i18nKey: 'huvela.access.errors.stage' });
  });
});

/** A caller's command that ends a user's Grants in its own transaction, then fails when asked to. */
const offboard = defineCommand('access-stage-test.offboard', async (ctx, input: { userId: string; fail?: boolean }) => {
  const ended = await endGrantsOf(ctx, { userId: input.userId, reason: 'Desligamento concluído' });
  await recordAuditEvent(ctx, { action: 'test.offboarding.closed', subject: { kind: testSubjectKind, id: ended[0]?.id ?? '00000000-0000-4000-8000-000000000000' } });
  if (input.fail) throw new Error('the caller failed after ending the Grants');
  return ended.map(grant => grant.id);
});

describe('endGrantsOf', () => {
  async function userWithGrants() {
    const t = await createTestContext({ permissions: 'all' });
    const user = await t.asUser({ id: 'leaver', name: 'Leaver' }, { permissions: ['huvela.self.use'] });
    const standing = await grantFor(t, user, { capabilities: ['huvela.people.view'] });
    const scheduled = await grantFor(t, user, { capabilities: ['huvela.people.view'], from: day('2026-12-01') });
    const other = await t.asUser({ id: 'colleague', name: 'Colleague' }, { permissions: ['huvela.self.use'] });
    const colleagues = await grantFor(t, other, { capabilities: ['huvela.people.view'] });
    return { t, standing, scheduled, colleagues };
  }

  it('ends every Grant of the user in force or scheduled, in the caller\'s transaction, each audited with the reason', async () => {
    const { t, standing, scheduled, colleagues } = await userWithGrants();
    const before = (await auditEventsOf(t)).length;
    const ended = await offboard(t.ctx, { userId: 'leaver' });
    expect([...ended].sort()).toEqual([standing.id, scheduled.id].sort());
    const events = (await auditEventsOf(t)).slice(before);
    for (const id of [standing.id, scheduled.id]) {
      expect(events).toContainEqual(expect.objectContaining({ action: 'access.grant.ended', subject: expect.objectContaining({ id }), reason: 'Desligamento concluído', operation: 'access-stage-test.offboard' }));
    }
    const admin = await accessAdministrator(t);
    const grants = await listGrants(admin.ctx, { state: 'all' });
    expect(grants.filter(grant => grant.userId === 'leaver').map(grant => grant.state)).toEqual(['ended', 'ended']);
    expect(grants.find(grant => grant.id === colleagues.id)?.state).toBe('in_force');
  });

  it('ends nothing when the caller\'s command fails', async () => {
    const { t, standing } = await userWithGrants();
    await expect(offboard(t.ctx, { userId: 'leaver', fail: true })).rejects.toThrow(/caller failed/);
    const admin = await accessAdministrator(t);
    expect((await listGrants(admin.ctx, { state: 'all' })).find(grant => grant.id === standing.id)?.state).toBe('in_force');
  });

  it('leaves ended Grants alone and needs a reason', async () => {
    const { t } = await userWithGrants();
    await offboard(t.ctx, { userId: 'leaver' });
    expect(await offboard(t.ctx, { userId: 'leaver' })).toEqual([]);
    const blank = defineCommand('access-stage-test.blank', async (ctx, _input: Record<string, never>) => {
      await recordTestAuditEvent(ctx);
      return endGrantsOf(ctx, { userId: 'leaver', reason: '  ' });
    });
    await expect(blank(t.ctx, {})).rejects.toMatchObject({ code: 'invalid_input' });
  });
});
