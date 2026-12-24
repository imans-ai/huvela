/**
 * Designated Reviewer Grants and own clinical data through the access module's entry point (ADR
 * 0152): a Grant carrying the constraints gives nothing before its holder accepted the
 * confidentiality policy (read from the documents kernel through the adapter the composition root
 * registers), never covers the holder or the holder's reporting line, gives nothing after its end
 * and cannot run longer than twelve months; its expiry is warned through the scheduler and the
 * warning cancelled when it ends early; a person reads their own `health_clinical` and a manager
 * does not; the opens by non-clinical holders are counted for the privacy officer.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DESIGNATED_REVIEWER, clinicalOpens, createProfile, endGrant, grantAccess, getProfile,
} from '../../../server/kernel/access';
import { accessClinicalOpen } from '../../../server/kernel/access/schema';
import { accessLog } from '../../../server/kernel/audit/schema';
import { acceptDocument, acceptanceToShow, createPolicy, pendingAcceptances } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import type { Id } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import {
  TEST_NOW, type TestContext, accessAdministrator, createFixtureTables, createTestContext, expectImmutable, grantFor, linkFor, seen, testLegalEntities,
} from '../../support';
import { accessSampleRecord, createRecord, listRecords } from './sample';

const cleanups: (() => void)[] = [];
beforeAll(async () => {
  await createFixtureTables({ accessSampleRecord });
  cleanups.push(registerDefaults('documents', documentsDefaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

const day = (text: string) => LocalDate.parse(text);
const START = day('2024-01-02');
const WORK_KIND = 'access.designatedReviewerExpiring';

/**
 * An Organization with Rita, the reviewer to be; Rafael, who reports to her; Wesley, outside her
 * line; a certificate record of each; Rita's Host User linked to her; and the confidentiality
 * policy addressed to her.
 */
async function arrange(options: { clock?: ReturnType<typeof manualClock> } = {}) {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.documents.view', 'huvela.documents.manage'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const entity = legalEntityId!;
  const rita = t.people.addRelationship({ name: 'Rita Revisora', legalEntityId: entity, start: START });
  const rafael = t.people.addRelationship({ name: 'Rafael Subordinado', legalEntityId: entity, start: START, managerId: rita.relationshipId });
  const wesley = t.people.addRelationship({ name: 'Wesley Outro', legalEntityId: entity, start: START });
  const record = async (who: typeof rita, diagnosis: string) =>
    (await createRecord(t.ctx, { personId: who.personId, relationshipId: who.relationshipId, legalEntityId: entity, name: 'Atestado', diagnosis })).id;
  const records = { rita: await record(rita, 'J11'), rafael: await record(rafael, 'M54'), wesley: await record(wesley, 'K29') };
  const ritaUser = await t.asUser({ id: 'rita', name: 'Rita Revisora' }, { permissions: 'all' });
  await linkFor(t, ritaUser, rita.personId);
  const policy = await createPolicy(t.ctx, {
    legalEntityId: entity,
    title: 'Termo de confidencialidade de atestados',
    text: 'Os atestados abertos ficam em sigilo.',
    members: { list: [{ relationshipId: rita.relationshipId }] },
  });
  const admin = await accessAdministrator(t);
  const profile = await createProfile(admin.ctx, {
    name: 'Revisor de atestados',
    capabilities: ['huvela.people.view'],
    dataClasses: ['directory', 'health_clinical'],
    constraints: DESIGNATED_REVIEWER,
  });
  return { t, admin, entity, rita, rafael, wesley, records, ritaUser, policy, profile };
}

type Arranged = Awaited<ReturnType<typeof arrange>>;

const grantReviewer = (a: Arranged, until: LocalDate | null = day('2027-06-30')) => grantAccess(a.admin.ctx, {
  userId: 'rita',
  profileId: a.profile.id,
  kind: until ? 'temporary' : 'standard',
  until,
  reason: 'Revisão de atestados da unidade',
  constraints: { requiresAcceptance: { policy: a.policy.id } },
});

async function accept(user: TestContext): Promise<void> {
  const [request] = await pendingAcceptances(user.ctx, {});
  if (!request) throw new Error('nothing to accept');
  const shown = await acceptanceToShow(user.ctx, { requestId: request.id });
  await acceptDocument(user.ctx, { requestId: request.id, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: request.version });
}

/** The records a user reads with their diagnosis. */
async function diagnosesOf(user: TestContext): Promise<Record<string, string | null | undefined>> {
  const rows = (await listRecords(user.ctx, {})).items;
  return Object.fromEntries(rows.filter(row => 'diagnosis' in row).map(row => [row.id, row.diagnosis]));
}

/** The records the Grant itself opened, from the access log. */
async function openedUnder(a: Arranged, grantId: Id): Promise<Id[]> {
  const rows = await a.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, a.t.organization.id), eq(accessLog.grantId, grantId)));
  return rows.flatMap(row => [...(row.subjectIds ?? [])]).sort();
}

interface ReviewerCase {
  readonly name: string;
  /** What happens between giving the Grant and Rita's read. */
  readonly before: (a: Arranged, grantId: Id, clock: ReturnType<typeof manualClock>) => Promise<void>;
  /** Which certificates the Grant opens. */
  readonly opens: (a: Arranged) => readonly Id[];
}

/** The access cases of a Designated Reviewer, as data. */
const REVIEWER_CASES: readonly ReviewerCase[] = [
  {
    name: 'nothing before the Acceptance',
    before: async () => {},
    opens: () => [],
  },
  {
    name: 'after the Acceptance, a certificate outside the line; never their own report\'s nor their own',
    before: async a => accept(a.ritaUser),
    opens: a => [a.records.wesley],
  },
  {
    name: 'nothing after expiry',
    before: async (a, _grantId, clock) => {
      await accept(a.ritaUser);
      clock.set(Instant.startOfDay(day('2027-07-01'), TimeZone.utc));
    },
    opens: () => [],
  },
  {
    name: 'nothing once ended early',
    before: async (a, grantId) => {
      await accept(a.ritaUser);
      await endGrant(a.admin.ctx, { id: grantId, reason: 'Saiu da função' });
    },
    opens: () => [],
  },
];

describe('access cases: a Designated Reviewer', () => {
  for (const item of REVIEWER_CASES) {
    it(item.name, async () => {
      const clock = manualClock(TEST_NOW);
      const a = await arrange({ clock });
      const grant = await grantReviewer(a);
      await item.before(a, grant.id, clock);
      await diagnosesOf(a.ritaUser);
      expect(await openedUnder(a, grant.id)).toEqual([...item.opens(a)].sort());
    });
  }

  it('the person still reads their own certificate under the self rule, which is not counted as an open', async () => {
    const a = await arrange();
    const grant = await grantReviewer(a);
    await accept(a.ritaUser);
    const read = await diagnosesOf(a.ritaUser);
    expect(read).toMatchObject({ [a.records.rita]: 'J11', [a.records.wesley]: 'K29' });
    expect(read).not.toHaveProperty(a.records.rafael);
    const opens = await clinicalOpens(a.admin.ctx, {});
    expect(opens).toMatchObject({ opens: 1, files: 1, holders: [{ userId: 'rita', userName: 'Rita Revisora', grantId: grant.id, opens: 1, files: 1 }] });
  });

  it('a Grant longer than twelve months is refused, and one without an end', async () => {
    const a = await arrange();
    await expect(grantReviewer(a, day('2027-11-14'))).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.access.errors.grant_too_long', params: { months: '12' } });
    await expect(grantReviewer(a, null)).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.access.errors.max_duration_until_required' });
    await expect(grantReviewer(a, day('2027-11-13'))).resolves.toMatchObject({ constraints: { maxDuration: { months: 12 }, excludeOwnLine: true } });
  });

  it('a profile asking an Acceptance needs each Grant to name the policy; the profile keeps its constraints in its version', async () => {
    const a = await arrange();
    await expect(grantAccess(a.admin.ctx, { userId: 'rita', profileId: a.profile.id, kind: 'temporary', until: day('2027-06-30'), reason: 'Sem termo' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.access.errors.acceptance_policy_required' });
    expect((await getProfile(a.admin.ctx, { id: a.profile.id })).current.constraints).toEqual({ maxDuration: { months: 12 }, excludeOwnLine: true, requiresAcceptance: { policy: null } });
    await expect(createProfile(a.admin.ctx, { name: 'Longo demais', capabilities: ['huvela.people.view'], dataClasses: ['directory'], constraints: { maxDuration: { months: 13 } } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.access.errors.max_duration_months' });
  });
});

describe('the expiry warning of a Designated Reviewer\'s Grant', () => {
  const workOf = async (t: TestContext, grantId: Id) => t.db.select().from(dueWork)
    .where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, WORK_KIND), eq(dueWork.subjectId, grantId)));

  it('is scheduled at grant, thirty days before the end, and publishes the warning when due', async () => {
    const clock = manualClock(TEST_NOW);
    const a = await arrange({ clock });
    const grant = await grantReviewer(a);
    const [work] = await workOf(a.t, grant.id);
    expect(work).toMatchObject({ status: 'scheduled', dueAt: Instant.parse('2027-06-01T00:00:00.000Z') });
    clock.advance(Duration.hours(24 * 200));
    await runDue(a.t.ctx);
    const events = await a.t.db.select().from(outboxEvent)
      .where(and(eq(outboxEvent.organizationId, a.t.organization.id), eq(outboxEvent.type, 'access.grant.expiryWarned.v1')));
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toMatchObject({ grantId: grant.id, hostUserId: 'rita' });
  });

  it('is cancelled when the Grant ends early', async () => {
    const a = await arrange();
    const grant = await grantReviewer(a);
    await endGrant(a.admin.ctx, { id: grant.id, reason: 'Saiu da função' });
    const [work] = await workOf(a.t, grant.id);
    expect(work).toMatchObject({ status: 'cancelled' });
  });

  it('is not scheduled for a Grant without a maximum duration', async () => {
    const a = await arrange();
    const plain = await grantFor(a.t, a.ritaUser, { capabilities: ['huvela.people.view'], until: day('2027-06-30') });
    expect(await workOf(a.t, plain.id)).toEqual([]);
  });
});

describe('own clinical health', () => {
  it('the person reads their own health_clinical field; their manager does not', async () => {
    const a = await arrange();
    const rafaelUser = await a.t.asUser({ id: 'rafael', name: 'Rafael Subordinado' }, { permissions: 'all' });
    await linkFor(a.t, rafaelUser, a.rafael.personId);
    expect(await diagnosesOf(rafaelUser)).toEqual({ [a.records.rafael]: 'M54' });
    // Rita, without a Grant, reads Rafael's record as his manager: the diagnosis is removed.
    const rows = (await listRecords(a.ritaUser.ctx, {})).items;
    const report = rows.find(row => row.id === a.records.rafael);
    expect(report).toBeDefined();
    expect(report).not.toHaveProperty('diagnosis');
    expect(report!.accessHidden).toContain('diagnosis');
    expect((await clinicalOpens(a.admin.ctx, {})).opens).toBe(0);
  });
});

describe('the count of clinical opens', () => {
  it('names the holder and the Grant, never the Person whose file was opened, and is immutable', async () => {
    const a = await arrange();
    const grant = await grantReviewer(a);
    await accept(a.ritaUser);
    await seen(a.ritaUser);
    await diagnosesOf(a.ritaUser);
    await diagnosesOf(a.ritaUser);
    const opens = await clinicalOpens(a.admin.ctx, { from: day('2026-11-01'), until: day('2026-11-30') });
    expect(opens).toMatchObject({ from: '2026-11-01', until: '2026-11-30', opens: 2, files: 2, holders: [{ userId: 'rita', grantId: grant.id }] });
    expect((await clinicalOpens(a.admin.ctx, { from: day('2026-10-01'), until: day('2026-10-31') })).opens).toBe(0);
    const [row] = await a.t.db.select().from(accessClinicalOpen).where(eq(accessClinicalOpen.organizationId, a.t.organization.id));
    expect(Object.values(row!)).not.toContain(a.wesley.personId);
    await expectImmutable(a.t, accessClinicalOpen);
    const unprivileged = await a.t.asUser({ id: 'nobody' }, { permissions: ['huvela.people.view'] });
    await expect(clinicalOpens(unprivileged.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });
});
