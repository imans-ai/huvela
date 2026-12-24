/**
 * Area-issued Grants (ADR 0061) through the access module's entry point: Grants issued by an area
 * command over a population kind the area registered, bound to one record of the area. A sample
 * area plays the compensation review: planners get a Grant of its reference profile over
 * `sample.review_assignment(reviewId, plannerId)`, reassignment re-issues it, and closing the
 * review ends every Grant of it. The access cases at the end are a table of who reads which
 * planning row.
 */
import { and, eq, sql } from 'drizzle-orm';
import { text } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PermissionCode } from '@imans/app-kit';
import { classified, idColumn, tenantTable } from '../../../server/db/schema/columns';
import {
  type AreaGrantInput, authorize, defineReferenceProfile, endAreaGrant, endAreaGrants, endGrant, getGrant, grantAccess, issueAreaGrant, listProfiles, openBreakGlass,
  populationKindRegistrations, readWithAccess, registerCapability, registerPopulationKind, reissueAreaGrant, scopesOf, searchGrants,
} from '../../../server/kernel/access';
import { accessGrant } from '../../../server/kernel/access/schema';
import { recordAuditEvent } from '../../../server/kernel/audit';
import { accessLog } from '../../../server/kernel/audit/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { defineDefaults, ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import {
  type TestContext, accessAdministrator, auditEventsOf, createFixtureTables, createTestContext, grantFor, linkFor, testLegalEntities, testSubjectKind,
} from '../../support';

/** A planning row of the sample review: a directory title and an unapplied proposal. */
const accessSamplePlanningRow = tenantTable('access_sample_planning_row', {
  reviewId: idColumn('review_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  title: classified(text('title').notNull(), 'directory'),
  proposal: classified(text('proposal'), 'compensation_planning'),
});

/** Which planner plans whom in which review: the area's own table, behind its population kind. */
const accessSampleAssignment = tenantTable('access_sample_assignment', {
  reviewId: idColumn('review_id').notNull(),
  plannerId: idColumn('planner_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id'),
});

const PLAN = 'huvela.sample_plan.view' as PermissionCode;
const PLAN_WRITE = 'huvela.sample_plan.write' as PermissionCode;
const KIND = 'sample.review_assignment';
const PROFILE = 'sample.planner';
const REVIEW_KIND = 'sample_review';

let undo: (() => void)[] = [];

beforeAll(async () => {
  await createFixtureTables({ accessSamplePlanningRow, accessSampleAssignment });
  undo = [
    registerCapability(PLAN, { owner: 'sample', self: 'none', manager: 'none' }),
    registerCapability(PLAN_WRITE, { owner: 'sample', self: 'none', manager: 'none' }),
    registerPopulationKind({
      code: KIND,
      members: (ctx, ref) => sql`select ${accessSampleAssignment.personId}, ${accessSampleAssignment.relationshipId}
        from ${accessSampleAssignment}
        where ${accessSampleAssignment.organizationId} = ${ctx.organization.id}
          and ${accessSampleAssignment.reviewId} = ${ref.reviewId ?? null}
          and ${accessSampleAssignment.plannerId} = ${ref.plannerId ?? null}`,
    }),
    registerDefaults('sample', defineDefaults([
      defineReferenceProfile({ key: PROFILE, labelKey: 'huvela.sample.profiles.planner', version: 1, capabilities: [PLAN, PLAN_WRITE], dataClasses: ['directory', 'compensation_planning'] }),
    ])),
  ];
});

afterAll(() => {
  for (const item of undo.reverse()) item();
});

const day = (value: string) => LocalDate.parse(value);
const START = day('2024-01-02');

/** Runs a step of the sample area inside one of its commands, which records its own audit event. */
const inCommand = defineCommand('sample.planningStep', async (ctx: CommandContext, input: { reviewId: Id; step: (ctx: CommandContext) => Promise<unknown>; fail?: boolean }): Promise<unknown> => {
  const result = await input.step(ctx);
  await recordAuditEvent(ctx, { action: 'sample.planning.changed', subject: { kind: testSubjectKind, id: input.reviewId } });
  if (input.fail) throw new HuvelaError('domain_rule_violated', { message: 'the sample command fails after its step' });
  return result;
});

const addRow = defineCommand('sample.addPlanningRow', async (ctx, input: { reviewId: Id; personId: Id; relationshipId: Id; legalEntityId: Id; title: string; proposal: string }) => {
  const id = newId();
  await ctx.tx.insert(accessSamplePlanningRow).values({ id, organizationId: ctx.organization.id, ...input });
  await recordAuditEvent(ctx, { action: 'sample.planning_row.added', subject: { kind: testSubjectKind, id } });
  return id;
});

const assign = defineCommand('sample.assign', async (ctx, input: { reviewId: Id; plannerId: Id; personId: Id; relationshipId: Id }) => {
  const id = newId();
  await ctx.tx.insert(accessSampleAssignment).values({ id, organizationId: ctx.organization.id, ...input });
  await recordAuditEvent(ctx, { action: 'sample.assignment.added', subject: { kind: testSubjectKind, id } });
  return id;
});

const unassign = defineCommand('sample.unassign', async (ctx, input: { reviewId: Id; plannerId: Id }) => {
  await ctx.tx.delete(accessSampleAssignment).where(and(eq(accessSampleAssignment.reviewId, input.reviewId), eq(accessSampleAssignment.plannerId, input.plannerId)));
  await recordAuditEvent(ctx, { action: 'sample.assignment.removed', subject: { kind: testSubjectKind, id: input.reviewId } });
});

/** The planning rows the actor reads, each with the review it belongs to named as its resource. */
const planning = defineQuery('sample.planning', async (ctx, input: { capability?: PermissionCode }) => readWithAccess(ctx, {
  capability: input.capability ?? PLAN,
  subjectKind: testSubjectKind,
  subject: {
    person: accessSamplePlanningRow.personId,
    relationship: accessSamplePlanningRow.relationshipId,
    legalEntity: accessSamplePlanningRow.legalEntityId,
    resource: { kind: REVIEW_KIND, column: accessSamplePlanningRow.reviewId },
  },
  tables: accessSamplePlanningRow,
  query: ({ where, select }) => ctx.tx.select({
    id: accessSamplePlanningRow.id,
    title: accessSamplePlanningRow.title,
    proposal: accessSamplePlanningRow.proposal,
    ...select,
  }).from(accessSamplePlanningRow).where(and(eq(accessSamplePlanningRow.organizationId, ctx.organization.id), where)).orderBy(accessSamplePlanningRow.title),
}));

/**
 * Maria, a compensation specialist, launches review A. Ana plans João and her own row, Bia plans
 * Caio. Review B has its own row about João, assigned to Bia. Nobody holds a standing Grant.
 */
async function organization() {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.people.manage'] });
  const [legalEntityId, otherLegalEntityId] = await testLegalEntities(t, 2);
  const le = legalEntityId!;
  const person = (name: string) => t.people.addRelationship({ name, legalEntityId: le, start: START });
  const maria = person('Maria Souza');
  const ana = person('Ana Prado');
  const bia = person('Bia Rocha');
  const joao = person('João Lima');
  const caio = person('Caio Reis');
  const reviewA = newId();
  const reviewB = newId();
  const row = (reviewId: Id, who: typeof joao, title: string, proposal: string) =>
    addRow(t.ctx, { reviewId, personId: who.personId, relationshipId: who.relationshipId, legalEntityId: le, title, proposal });
  const rows = {
    joaoA: await row(reviewA, joao, 'A João', '7%'),
    anaA: await row(reviewA, ana, 'A Ana', '5%'),
    caioA: await row(reviewA, caio, 'A Caio', '4%'),
    joaoB: await row(reviewB, joao, 'B João', '9%'),
  };
  const plan = (reviewId: Id, planner: typeof ana, who: typeof joao) =>
    assign(t.ctx, { reviewId, plannerId: planner.personId, personId: who.personId, relationshipId: who.relationshipId });
  await plan(reviewA, ana, joao);
  await plan(reviewA, ana, ana);
  await plan(reviewA, bia, caio);
  await plan(reviewB, bia, joao);
  await ensureDefaults(t.ctx);
  const userOf = async (id: string, personId: Id) => {
    const user = await t.asUser({ id }, { permissions: 'all' });
    await linkFor(t, user, personId);
    return user;
  };
  const launcher = await userOf('maria', maria.personId);
  const anaUser = await userOf('ana', ana.personId);
  const biaUser = await userOf('bia', bia.personId);
  const grantInput = (reviewId: Id, planner: typeof ana, extra: Partial<AreaGrantInput> = {}): AreaGrantInput => ({
    holder: { personId: planner.personId },
    profile: PROFILE,
    population: { kind: KIND, ref: { reviewId, plannerId: planner.personId } },
    resource: { kind: REVIEW_KIND, id: reviewId },
    legalEntityId: le,
    validFrom: day('2026-11-01'),
    validTo: day('2027-02-01'),
    reason: 'Revisão salarial 2026: planejamento',
    ...extra,
  });
  const step = <T>(user: TestContext, reviewId: Id, run: (ctx: CommandContext) => Promise<T>, fail = false) =>
    inCommand(user.ctx, { reviewId, step: run, fail }) as Promise<T>;
  const launch = (reviewId: Id, planners: (typeof ana)[]) => step(launcher, reviewId, async (ctx) => {
    const ids: Id[] = [];
    for (const planner of planners) ids.push((await issueAreaGrant(ctx, grantInput(reviewId, planner))).grantId);
    return ids;
  });
  const titles = async (user: TestContext, capability?: PermissionCode) => (await planning(user.ctx, { capability })).map(item => item.title);
  return { t, le, otherLegalEntityId: otherLegalEntityId!, maria, ana, bia, joao, caio, reviewA, reviewB, rows, launcher, anaUser, biaUser, grantInput, step, launch, titles };
}

/** Runs a read of the access module inside a query, as an area's entry point would. */
const inQuery = defineQuery('sample.planningRead', async (ctx, input: { read: (ctx: OperationContext) => Promise<unknown> }) => input.read(ctx));

const grantRows = (t: TestContext) => t.db.select().from(accessGrant).where(eq(accessGrant.organizationId, t.organization.id));

async function refusal(promise: Promise<unknown>): Promise<{ code: string; rule: string | undefined }> {
  try {
    await promise;
  }
  catch (error) {
    if (!(error instanceof HuvelaError)) throw error;
    const details = (error.details ?? {}) as { rule?: string; issues?: { code: string }[] };
    return { code: error.code, rule: details.rule ?? details.issues?.[0]?.code };
  }
  throw new Error('expected a refusal');
}

describe('a population kind registered by an area', () => {
  it('is listed under its owner, and a second registration of the code is refused at boot', () => {
    expect(populationKindRegistrations()).toContainEqual({ code: KIND, owner: 'sample' });
    expect(() => registerPopulationKind({ code: KIND, members: () => sql`select null::uuid, null::uuid` })).toThrow(/already registered/);
    expect(() => registerPopulationKind({ code: 'reviewAssignment', members: () => sql`select null::uuid, null::uuid` })).toThrow(/<module folder>\.<snake_case>/);
    expect(() => registerPopulationKind({ code: 'access.everyone', members: () => sql`select null::uuid, null::uuid` })).toThrow(/built in/);
  });

  it('resolves its members: a planner reads the rows assigned to them in the review, and nobody else\'s', async () => {
    const o = await organization();
    await o.launch(o.reviewA, [o.ana, o.bia]);
    expect(await o.titles(o.anaUser)).toEqual(['A Ana', 'A João']);
    expect(await o.titles(o.biaUser)).toEqual(['A Caio']);
  });
});

describe('a Grant issued by an area command', () => {
  it('opens the covered rows for its capability and classes, bound to its review only', async () => {
    const o = await organization();
    await o.launch(o.reviewA, [o.ana]);
    const rows = await planning(o.anaUser.ctx, {});
    const joao = rows.find(row => row.title === 'A João');
    expect(joao).toMatchObject({ proposal: '7%', accessHidden: [] });
    // João is also in review B, under another planner: Ana's Grant names review A only.
    expect(rows.map(row => row.title)).not.toContain('B João');
    // Another capability of the same area is not opened by the profile's capabilities alone.
    expect(await o.titles(o.anaUser, 'huvela.people.manage' as PermissionCode)).toEqual([]);
  });

  it('never reaches the holder\'s own planning rows (ADR 0061), nor writes about the holder', async () => {
    const o = await organization();
    await o.launch(o.reviewA, [o.ana]);
    const own = (await planning(o.anaUser.ctx, {})).find(row => row.title === 'A Ana');
    expect(own).toBeDefined();
    expect(own).not.toHaveProperty('proposal');
    expect(own!.accessHidden).toEqual(['proposal']);
    const write = (who: typeof o.ana, reviewId = o.reviewA) => inQuery(o.anaUser.ctx, {
      read: ctx => authorize(ctx, {
        capability: PLAN_WRITE,
        subject: { personId: who.personId, relationshipId: who.relationshipId, legalEntityId: o.le, resource: { kind: REVIEW_KIND, id: reviewId } },
        classes: ['compensation_planning'],
      }),
    });
    await expect(write(o.joao)).resolves.toMatchObject({ allowedBy: { grantId: expect.any(String) } });
    expect(await refusal(write(o.ana))).toEqual({ code: 'no_access', rule: 'access.no_self_write' });
    expect(await refusal(write(o.caio))).toEqual({ code: 'no_access', rule: 'access.outside_population' });
    // The same person in another review: the Grant is bound to review A.
    expect(await refusal(write(o.joao, o.reviewB))).toEqual({ code: 'no_access', rule: 'access.outside_population' });
  });

  it('follows the area\'s assignment as of the read, within its Legal Entity', async () => {
    const o = await organization();
    await o.launch(o.reviewA, [o.ana]);
    await unassign(o.t.ctx, { reviewId: o.reviewA, plannerId: o.ana.personId });
    expect(await o.titles(o.anaUser)).toEqual([]);
    const other = await organization();
    await other.step(other.launcher, other.reviewA, ctx => issueAreaGrant(ctx, other.grantInput(other.reviewA, other.ana, { legalEntityId: other.otherLegalEntityId })));
    expect(await other.titles(other.anaUser)).toEqual([]);
  });

  it('is temporary with an end and standard without, given by the launcher, and issuing it again changes nothing', async () => {
    const o = await organization();
    const [first] = await o.launch(o.reviewA, [o.ana]);
    const [again] = await o.launch(o.reviewA, [o.ana]);
    expect(again).toBe(first);
    const open = await o.step(o.launcher, o.reviewB, ctx => issueAreaGrant(ctx, o.grantInput(o.reviewB, o.bia, { validTo: null })));
    const rows = await grantRows(o.t);
    const issued = rows.filter(row => row.issuedBy === 'sample');
    expect(issued.map(row => [row.id, row.kind, row.grantedBy]).sort()).toEqual([[first, 'temporary', 'maria'], [open.grantId, 'standard', 'maria']].sort());
  });

  it('records audit events naming the issuing area, its record and the launching actor', async () => {
    const o = await organization();
    const [grantId] = await o.launch(o.reviewA, [o.ana]);
    const events = await auditEventsOf(o.t);
    expect(events).toContainEqual(expect.objectContaining({
      action: 'access.grant.issued',
      subject: expect.objectContaining({ kind: 'access_grant', id: grantId }),
      actor: expect.objectContaining({ id: 'maria' }),
      operation: 'sample.planningStep',
      changed: expect.arrayContaining([
        { field: 'access_grant.issued_by', to: 'sample' },
        { field: 'access_grant.resource_kind', to: REVIEW_KIND },
        { field: 'access_grant.resource_id', to: o.reviewA },
        { field: 'access_grant.population_kind', to: KIND },
      ]),
    }));
  });

  it('shows on the Grants page with its area, record and population kind, and in the access log as its Grant', async () => {
    const o = await organization();
    const [grantId] = await o.launch(o.reviewA, [o.ana]);
    const admin = await accessAdministrator(o.t);
    const page = await searchGrants(admin.ctx, { userId: 'ana' });
    expect(page.items).toEqual([expect.objectContaining({
      id: grantId,
      kind: 'temporary',
      grantedBy: 'maria',
      legalEntityIds: [o.le],
      issuedBy: { area: 'sample', resource: { kind: REVIEW_KIND, id: o.reviewA } },
      populationKind: KIND,
    })]);
    expect(await getGrant(admin.ctx, { id: grantId! })).toMatchObject({ grantedByName: 'maria', issuedBy: { area: 'sample' } });
    await planning(o.anaUser.ctx, {});
    const logged = await o.t.db.select({ grantId: accessLog.grantId, dataClass: accessLog.dataClass }).from(accessLog)
      .where(eq(accessLog.organizationId, o.t.organization.id));
    expect(logged).toContainEqual({ grantId, dataClass: 'compensation_planning' });
  });

  it('may be ended by an administrator in Settings, and the area is told by the event', async () => {
    const o = await organization();
    const [grantId] = await o.launch(o.reviewA, [o.ana]);
    const admin = await accessAdministrator(o.t);
    await endGrant(admin.ctx, { id: grantId!, reason: 'Planejadora afastada' });
    expect(await o.titles(o.anaUser)).toEqual([]);
    const events = await o.t.db.select({ data: outboxEvent.data }).from(outboxEvent)
      .where(and(eq(outboxEvent.organizationId, o.t.organization.id), eq(outboxEvent.type, 'access.grant.ended.v1')));
    expect(events.map(event => event.data)).toContainEqual({ grantId, hostUserId: 'ana', issuedBy: { area: 'sample', resourceKind: REVIEW_KIND, resourceId: o.reviewA } });
    expect(await o.step(o.launcher, o.reviewA, ctx => endAreaGrant(ctx, { grantId: grantId!, reason: 'Revisão encerrada' }))).toEqual({ ended: false });
  });

  it('gives no scope of records by Legal Entity or unit, and covers no Standard Scope', async () => {
    const o = await organization();
    await o.launch(o.reviewA, [o.ana]);
    expect(await inQuery(o.anaUser.ctx, { read: async ctx => (await scopesOf(ctx, { capability: PLAN })).scopes })).toEqual([]);
  });
});

describe('re-issue on reassignment', () => {
  it('ends the Grant and gives its replacement to the new planner, with the same profile and review', async () => {
    const o = await organization();
    const [grantId] = await o.launch(o.reviewA, [o.ana]);
    await o.step(o.t, o.reviewA, async (ctx) => {
      await ctx.tx.update(accessSampleAssignment).set({ plannerId: o.bia.personId })
        .where(and(eq(accessSampleAssignment.reviewId, o.reviewA), eq(accessSampleAssignment.plannerId, o.ana.personId)));
    });
    const replaced = await o.step(o.launcher, o.reviewA, ctx => reissueAreaGrant(ctx, {
      grantId: grantId!,
      holder: { personId: o.bia.personId },
      population: { kind: KIND, ref: { reviewId: o.reviewA, plannerId: o.bia.personId } },
      reason: 'Planejamento transferido para Bia',
    }));
    expect(replaced.grantId).not.toBe(grantId);
    expect(await o.titles(o.anaUser)).toEqual([]);
    expect(await o.titles(o.biaUser)).toEqual(['A Ana', 'A Caio', 'A João']);
    const rows = await grantRows(o.t);
    expect(rows.find(row => row.id === grantId)).toMatchObject({ endedBy: 'maria', endReason: 'Planejamento transferido para Bia' });
    expect(rows.find(row => row.id === replaced.grantId)).toMatchObject({ hostUserId: 'bia', resourceId: o.reviewA, issuedBy: 'sample', endsAt: rows.find(row => row.id === grantId)!.endsAt });
    expect(await o.step(o.launcher, o.reviewA, ctx => reissueAreaGrant(ctx, { grantId: replaced.grantId, reason: 'Nada mudou' }))).toEqual({ grantId: replaced.grantId });
    expect(await refusal(o.step(o.launcher, o.reviewA, ctx => reissueAreaGrant(ctx, { grantId: grantId!, reason: 'De novo' })))).toEqual({ code: 'domain_rule_violated', rule: 'already_ended' });
  });
});

describe('ending by resource', () => {
  it('ends every Grant of the review in the caller\'s transaction, and again ends nothing', async () => {
    const o = await organization();
    await o.launch(o.reviewA, [o.ana, o.bia]);
    const [other] = await o.launch(o.reviewB, [o.bia]);
    const close = (fail = false) => o.step(o.launcher, o.reviewA, ctx => endAreaGrants(ctx, { resource: { kind: REVIEW_KIND, id: o.reviewA }, reason: 'Revisão encerrada' }), fail);
    expect(await refusal(close(true))).toMatchObject({ code: 'domain_rule_violated' });
    expect(await o.titles(o.anaUser)).toEqual(['A Ana', 'A João']);
    const { ended } = await close();
    expect(ended).toHaveLength(2);
    expect(await o.titles(o.anaUser)).toEqual([]);
    expect(await o.titles(o.biaUser)).toEqual(['B João']);
    expect(await close()).toEqual({ ended: [] });
    const rows = await grantRows(o.t);
    expect(rows.find(row => row.id === other)).toMatchObject({ endedAt: null });
  });
});

describe('typed errors', () => {
  it('refuses what an area may not issue, naming the rule', async () => {
    const o = await organization();
    const issue = (extra: Partial<AreaGrantInput>, user: TestContext = o.launcher) => o.step(user, o.reviewA, ctx => issueAreaGrant(ctx, o.grantInput(o.reviewA, o.ana, extra)));
    expect(await refusal(issue({ population: { kind: 'sample.unknown_kind', ref: { reviewId: o.reviewA } } }))).toEqual({ code: 'invalid_input', rule: 'unknown_population_kind' });
    expect(await refusal(issue({ population: { kind: KIND, ref: { reviewId: 7 } as unknown as Record<string, string> } }))).toEqual({ code: 'invalid_input', rule: 'population_ref' });
    expect(await refusal(issue({ profile: 'administrator' }))).toEqual({ code: 'invalid_input', rule: 'area_profile' });
    expect(await refusal(issue({ profile: 'sample.nonexistent' }))).toEqual({ code: 'invalid_input', rule: 'unknown_profile' });
    expect(await refusal(issue({ resource: { kind: 'Sample Review', id: o.reviewA } }))).toEqual({ code: 'invalid_input', rule: 'unknown_resource' });
    expect(await refusal(issue({ holder: { personId: o.joao.personId } }))).toEqual({ code: 'domain_rule_violated', rule: 'holder_not_linked' });
    expect(await refusal(issue({ holder: { userId: 'maria' } }))).toEqual({ code: 'domain_rule_violated', rule: 'self_grant' });
    expect(await refusal(issue({ validTo: day('2026-11-01') }))).toEqual({ code: 'invalid_input', rule: 'until_before_from' });
    expect(await refusal(issue({ reason: '  ' }))).toEqual({ code: 'invalid_input', rule: 'required' });
    const admin = await accessAdministrator(o.t);
    const [profile] = (await listProfiles(admin.ctx, {})).filter(item => item.key === PROFILE);
    const settings = await grantAccess(admin.ctx, { userId: 'ana', profileId: profile!.id, legalEntityIds: [o.le], reason: 'Acesso dado à mão' });
    expect(await refusal(o.step(o.launcher, o.reviewA, ctx => endAreaGrant(ctx, { grantId: settings.id, reason: 'Fim' })))).toEqual({ code: 'domain_rule_violated', rule: 'not_area_grant' });
    expect(await grantRows(o.t).then(rows => rows.filter(row => row.issuedBy !== null))).toEqual([]);
  });
});

/**
 * The access cases as data: after review A launches with Ana planning João and herself, who reads
 * which planning row and whether its proposal (`compensation_planning`) comes with it. Break-glass
 * keeps its rules: it reads another person's planning and never the holder's own.
 */
const CASES: readonly { readonly who: 'ana' | 'bia' | 'maria' | 'maria_break_glass'; readonly row: 'joaoA' | 'anaA' | 'caioA' | 'joaoB'; readonly reads: 'proposal' | 'title' | 'nothing' }[] = [
  { who: 'ana', row: 'joaoA', reads: 'proposal' },
  { who: 'ana', row: 'anaA', reads: 'title' },
  { who: 'ana', row: 'caioA', reads: 'nothing' },
  { who: 'ana', row: 'joaoB', reads: 'nothing' },
  { who: 'bia', row: 'caioA', reads: 'nothing' },
  { who: 'maria', row: 'joaoA', reads: 'nothing' },
  { who: 'maria_break_glass', row: 'joaoA', reads: 'proposal' },
  { who: 'maria_break_glass', row: 'anaA', reads: 'proposal' },
];

describe('access cases', () => {
  it.each(CASES)('$who reads $row: $reads', async ({ who, row, reads }) => {
    const o = await organization();
    await o.launch(o.reviewA, [o.ana]);
    let user = who === 'ana' ? o.anaUser : who === 'bia' ? o.biaUser : o.launcher;
    if (who === 'maria_break_glass') {
      const admin = await accessAdministrator(o.t);
      const [profile] = (await listProfiles(admin.ctx, {})).filter(item => item.key === PROFILE);
      await openBreakGlass(o.launcher.ctx, { reason: 'Correção urgente da folha de março', profileId: profile!.id });
      user = o.launcher;
    }
    const found = (await planning(user.ctx, {})).find(item => item.id === o.rows[row]);
    if (reads === 'nothing') expect(found).toBeUndefined();
    if (reads === 'title') expect(found).toMatchObject({ title: expect.any(String), accessHidden: ['proposal'] });
    if (reads === 'proposal') expect(found).toMatchObject({ proposal: expect.any(String), accessHidden: [] });
  });

  it('break-glass never reaches the holder\'s own planning rows', async () => {
    const o = await organization();
    const admin = await accessAdministrator(o.t);
    const [profile] = (await listProfiles(admin.ctx, {})).filter(item => item.key === PROFILE);
    await openBreakGlass(o.anaUser.ctx, { reason: 'Correção urgente da folha de março', profileId: profile!.id });
    const own = (await planning(o.anaUser.ctx, {})).find(item => item.id === o.rows.anaA);
    expect(own).toMatchObject({ accessHidden: ['proposal'] });
  });
});
