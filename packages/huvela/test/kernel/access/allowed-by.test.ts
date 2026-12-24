/**
 * Through the access module's entry point: every row `readWithAccess` returns says
 * which rule or Grant allowed it (`allowedBy`), a break-glass Grant is reported as `break_glass`
 * and only when no other rule gives as much, break-glass never carries `talent` nor its codes and
 * says so in an audit event, and `huvela.talent.manage` opens nothing without a Grant naming it.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PermissionCode } from '@imans/app-kit';
import { type WriteRequest, authorize, createProfile, openBreakGlass, readWithAccess } from '../../../server/kernel/access';
import { defaults } from '../../../server/kernel/access/defaults';
import { accessLog } from '../../../server/kernel/audit/schema';
import { defineQuery } from '../../../server/kernel/http';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import {
  type TestContext, accessAdministrator, auditEventsOf, createFixtureTables, createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities, testSubjectKind,
} from '../../support';
import { PARTICIPANTS_RULE, PARTICIPANT_VIEW, accessSampleReview, accessSampleReviewMember, addMember, createReview, listReviews, registerSample } from './involvement-sample';
import { accessSampleRecord, createRecord, listRecords } from './sample';

let unregister: () => void = () => {};

beforeAll(async () => {
  await createFixtureTables({ accessSampleRecord, accessSampleReview, accessSampleReviewMember });
  registerDefaults('access', defaults);
  unregister = registerSample();
});

afterAll(() => unregister());

const START = LocalDate.parse('2024-01-02');
const READ = ['huvela.people.view'];
const TALENT = { name: 'Record', potential: 'high', deduction: 'Pensão alimentícia, 30% do líquido' };

/** Maria manages João; the arranging user holds a Grant over everyone. */
async function organization() {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage'] });
  const [paulista] = await testLegalEntities(t, 1);
  const legalEntityId = paulista!;
  const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId, start: START });
  const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId, start: START, managerId: maria.relationshipId });
  const user = (id: string) => t.asUser({ id, name: id }, { permissions: 'all' });
  return { t, legalEntityId, maria, joao, user };
}

const rows = async (user: TestContext) => (await listRecords(user.ctx, {})).items;

/** A read under a talent class code, as succession's would ask it. */
const readUnder = defineQuery('access-test.readUnder', async (ctx, input: { capability: PermissionCode }) => readWithAccess(ctx, {
  capability: input.capability,
  subjectKind: testSubjectKind,
  subject: { person: accessSampleRecord.personId, relationship: accessSampleRecord.relationshipId, legalEntity: accessSampleRecord.legalEntityId },
  tables: accessSampleRecord,
  query: ({ where, select }) => ctx.tx.select({ id: accessSampleRecord.id, name: accessSampleRecord.name, potential: accessSampleRecord.potential, ...select })
    .from(accessSampleRecord).where(and(eq(accessSampleRecord.organizationId, ctx.organization.id), where)),
}));

const ask = defineQuery('access-test.allowedByAuthorize', async (ctx, input: WriteRequest) => authorize(ctx, input));

describe('what allowed each row', () => {
  it('the self and reporting-line rules report themselves on the rows they allowed', async () => {
    const { t, maria, joao, user } = await organization();
    const mine = await createRecord(t.ctx, { ...maria, name: 'Mine' });
    const report = await createRecord(t.ctx, { ...joao, name: 'Report' });
    const viewer = await user('maria');
    await linkFor(t, viewer, maria.personId);
    const read = await rows(viewer);
    expect(read.find(row => row.id === mine.id)!.allowedBy).toEqual({ rule: 'self' });
    expect(read.find(row => row.id === report.id)!.allowedBy).toEqual({ rule: 'reporting_line' });
  });

  it('a Grant reports itself by id, and the property stays out of a view built by spreading the row', async () => {
    const { t, joao, user } = await organization();
    await createRecord(t.ctx, { ...joao, name: 'Record' });
    const viewer = await user('hr');
    const grant = await grantFor(t, viewer, { capabilities: READ, dataClasses: ['directory'] });
    const [row] = await rows(viewer);
    expect(row!.allowedBy).toEqual({ rule: 'grant', id: grant.id });
    expect({ ...row }).not.toHaveProperty('allowedBy');
    expect(JSON.parse(JSON.stringify(row))).not.toHaveProperty('allowedBy');
  });

  it('an Involvement Rule reports itself by its id', async () => {
    const { t, legalEntityId, maria, joao, user } = await organization();
    const review = await createReview(t.ctx, { personId: joao.personId, relationshipId: joao.relationshipId, legalEntityId, title: 'Revisão 2026', rating: 'exceeds' });
    await addMember(t.ctx, { reviewId: review.id, personId: maria.personId, role: 'reviewer', from: LocalDate.parse('2026-01-01'), until: null });
    const viewer = await user('maria');
    await linkFor(t, viewer, maria.personId);
    const [row] = await listReviews(viewer.ctx, { capability: PARTICIPANT_VIEW });
    expect(row!.allowedBy).toEqual({ rule: 'involvement', id: PARTICIPANTS_RULE });
    expect(row!.accessInvolvement).toEqual({ rule: PARTICIPANTS_RULE, role: 'reviewer' });
  });

  it('a break-glass read reports break_glass, unless a standard Grant gives as much', async () => {
    const { t, joao, user } = await organization();
    await createRecord(t.ctx, { ...joao, name: 'Record', salary: '5000.00' });
    const admin = await accessAdministrator(t);
    const profile = await createProfile(admin.ctx, { name: 'On call', capabilities: READ, dataClasses: ['directory', 'compensation'] });
    const viewer = await user('on-call');
    const glass = await openBreakGlass(viewer.ctx, { reason: 'Payroll incident INC-2231', profileId: profile.id });
    const [alone] = await rows(viewer);
    expect(alone).toMatchObject({ salary: '5000.00' });
    expect(alone!.allowedBy).toEqual({ rule: 'break_glass', id: glass.id });
    const logged = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'on-call')));
    expect(logged).toEqual([expect.objectContaining({ dataClass: 'compensation', grantId: glass.id })]);

    const standard = await grantFor(t, viewer, { capabilities: READ, dataClasses: ['directory', 'compensation'] });
    const [both] = await rows(viewer);
    expect(both!.allowedBy).toEqual({ rule: 'grant', id: standard.id });
  });
});

describe('talent under break-glass', () => {
  it('a break-glass session asking for talent gets nothing of it, and the audit event says so', async () => {
    const { t, joao, user } = await organization();
    const record = await createRecord(t.ctx, { ...joao, ...TALENT });
    const admin = await accessAdministrator(t);
    const profile = await createProfile(admin.ctx, {
      name: 'Talent on call',
      capabilities: [...READ, 'huvela.talent.read', 'huvela.talent.manage'],
      dataClasses: ['directory', 'talent', 'payroll_restricted'],
    });
    const viewer = await user('on-call');
    await expectAuditEvent(t, { action: 'access.break_glass.narrowed' }, () => openBreakGlass(viewer.ctx, { reason: 'Payroll incident INC-2231', profileId: profile.id }));
    const [row] = await rows(viewer);
    expect(row).toMatchObject({ id: record.id, deduction: TALENT.deduction });
    expect(row).not.toHaveProperty('potential');
    expect(row!.accessHidden).toContain('potential');
    expect(await readUnder(viewer.ctx, { capability: 'huvela.talent.read' as PermissionCode })).toEqual([]);
    expect(await readUnder(viewer.ctx, { capability: 'huvela.talent.manage' as PermissionCode })).toEqual([]);
    const logged = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'on-call')));
    expect(logged.map(item => item.dataClass)).not.toContain('talent');
  });

  it('a break-glass profile with nothing withheld records no such event', async () => {
    const { t, user } = await organization();
    const admin = await accessAdministrator(t);
    const profile = await createProfile(admin.ctx, { name: 'Directory on call', capabilities: READ, dataClasses: ['directory'] });
    const viewer = await user('on-call');
    await expectAuditEvent(t, { action: 'access.break_glass.opened' }, () => openBreakGlass(viewer.ctx, { reason: 'Payroll incident INC-2231', profileId: profile.id }));
    expect((await auditEventsOf(t)).map(event => event.action)).not.toContain('access.break_glass.narrowed');
  });
});

describe('huvela.talent.manage', () => {
  it('opens nothing without a Grant naming it, and writes talent under one', async () => {
    const { t, maria, joao, user } = await organization();
    await createRecord(t.ctx, { ...joao, ...TALENT });
    const manager = await user('maria');
    await linkFor(t, manager, maria.personId);
    const write: WriteRequest = { capability: 'huvela.talent.manage' as PermissionCode, subject: joao, classes: ['talent'] };
    await expect(ask(manager.ctx, write)).rejects.toMatchObject({ code: 'no_access' });
    await expect(ask(manager.ctx, { ...write, subject: maria })).rejects.toMatchObject({ code: 'no_access' });
    expect(await readUnder(manager.ctx, { capability: 'huvela.talent.manage' as PermissionCode })).toEqual([]);

    const planner = await user('planner');
    const grant = await grantFor(t, planner, { capabilities: ['huvela.talent.manage'], dataClasses: ['directory', 'talent'] });
    await expect(ask(planner.ctx, write)).resolves.toEqual({ allowedBy: { grantId: grant.id } });
  });
});
