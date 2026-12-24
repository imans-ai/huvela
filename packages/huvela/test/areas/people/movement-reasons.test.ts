/**
 * Movement reasons and the fact-group contract, through the `people` area's
 * entry point: the pay reasons `merit`, `collective_adjustment`, `equity` and `retention` are
 * Catalog items a Movement takes; a fact group's validation sees the Movement's reason and can
 * refuse a base-pay decrease without a reason of class `demotion`, `collective_adjustment` or
 * `adjustment`; a fact group may write several rows for one Movement and the Movement records them
 * all; the Brazil pack marks the reasons compensable at the data-base.
 */
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type MovementReason, confirmRelationship, createPerson, draftRelationship, movementDetail, movementReasonOf, peoplePortAdapter, proposeMovement, submitMovement,
} from '../../../server/areas/people';
import type { FactGroup } from '../../../server/areas/people/ports';
import { peopleMovement } from '../../../server/areas/people/relationships/core/schema';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { type Id, newId } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { TEST_NOW, type TestContext, accessAdministrator, createTestContext, grantFor, linkFor, seen, testLegalEntities } from '../../support';
import { placementFacts, placementStructure, replaceFactGroup } from './placement';

const day = (text: string) => LocalDate.parse(text);
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.movements.request'];
const DECREASE_CLASSES = ['demotion', 'collective_adjustment', 'adjustment'];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
// A Movement's page lists its Documents, which the documents module reads only for declared activities.
registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration })));

const cleanups: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (cleanups.length > 0) cleanups.pop()!();
});

interface Pay {
  readonly amount: string;
  /** Recurring elements, one row each (as `pay.recurring` writes). */
  readonly elements?: readonly string[];
}

interface PayStore {
  readonly group: FactGroup<Pay>;
  /** The reason every validation saw, in order. */
  readonly seen: (MovementReason | null)[];
  /** The ids each `apply` returned, in order. */
  readonly written: Id[][];
}

/**
 * A pay fact group held in memory, as `pay` will register one: it refuses a decrease unless the
 * reason's class allows one, and writes a row for the amount plus one per recurring element.
 */
function payStore(): PayStore {
  const rows: { id: Id; relationshipId: Id; from: LocalDate; value: Pay }[] = [];
  const seenReasons: (MovementReason | null)[] = [];
  const written: Id[][] = [];
  const group: FactGroup<Pay> = {
    id: 'base_pay',
    dataClass: 'compensation',
    labelKey: 'huvela.people.movements_engine.types.pay_change',
    async validate(_ctx, { before, proposed, context }) {
      seenReasons.push(context.reason);
      const value = proposed as Pay;
      const decrease = before !== null && Number(value.amount) < Number(before.amount);
      const allowed = context.reason?.reasonClass ? DECREASE_CLASSES.includes(context.reason.reasonClass) : false;
      return { value, issues: decrease && !allowed ? [{ field: ['amount'], labelKey: 'test.decrease_needs_reason' }] : [] };
    },
    async apply(_ctx, { relationshipId, value, effectiveDate }) {
      const ids = [value.amount, ...(value.elements ?? [])].map(() => newId());
      rows.push({ id: ids[0]!, relationshipId, from: effectiveDate, value });
      written.push(ids);
      return ids.length === 1 ? { rowId: ids[0]! } : { rowIds: ids };
    },
    async read(_ctx, { relationshipIds, date }) {
      const out = new Map();
      for (const relationshipId of relationshipIds) {
        const row = rows.filter(item => item.relationshipId === relationshipId && LocalDate.compare(item.from, date) <= 0).at(-1);
        out.set(relationshipId, row
          ? { state: 'known', id: row.id, from: row.from, to: null, value: row.value, kind: 'change', reason: null, origin: null, recordedAt: TEST_NOW, recordedBy: 'test', timeline: 'test.base_pay', subjectId: relationshipId }
          : { state: 'unknown', timeline: 'test.base_pay', subjectId: relationshipId, knownFrom: null });
      }
      return out;
    },
    preview: (before, after) => [{ field: 'amount', before: before?.amount ?? null, after: after.amount }],
  };
  return { group, seen: seenReasons, written };
}

interface World {
  readonly t: TestContext;
  readonly approver: TestContext;
  readonly relationshipId: Id;
}

/** HR (the test user), an HR approver who is not the preparer, and one hired employee on the generic pack. */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [legalEntityId] = await testLegalEntities(t, 1);
  await placementStructure(t);
  const hire = async (name: string) => {
    names += 1;
    const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `${name} Prado ${names}`, givenNames: name, familyNames: `Prado ${names}`, birthDate: day('1990-05-06') } })).id;
    const drafted = await draftRelationship(t.ctx, {
      personId, legalEntityId: legalEntityId!, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts: await placementFacts(t, legalEntityId!),
    });
    expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
    return { relationshipId: drafted.relationship.id, personId };
  };
  const worker = await hire('Caio');
  const hr = await hire('Helena');
  const approver = await t.asUser({ id: 'hr-approver', name: 'Helena HR' }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view'] });
  await linkFor(t, approver, hr.personId);
  const admin = await accessAdministrator(t);
  await seen(approver);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'hr_generalist')!;
  await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  return { t, approver, relationshipId: worker.relationshipId };
}

/** Proposes, submits and approves a pay change; returns the applied Movement's id. */
async function applied(w: World, input: { effectiveDate: string; reasonCode: string; pay: Pay }): Promise<Id> {
  const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.relationshipId, type: 'pay_change', effectiveDate: day(input.effectiveDate), reasonCode: input.reasonCode, changes: { base_pay: input.pay } });
  expect(proposed.findings, JSON.stringify(proposed.findings)).toEqual([]);
  const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
  const state = await caseState(w.t.ctx, { caseId: pending.approvalCaseId! });
  await decideCase(w.approver.ctx, { caseId: pending.approvalCaseId!, outcome: 'approved' }, { expectedVersion: state!.version });
  expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).state).toBe('applied');
  return proposed.id;
}

async function writtenOf(t: TestContext, movementId: Id) {
  const [row] = await t.db.select({ written: peopleMovement.written }).from(peopleMovement).where(eq(peopleMovement.id, movementId));
  return row!.written;
}

describe('the pay reasons', () => {
  it('takes each new reason on a Movement and hands it, with its class, to the fact group\'s validation', async () => {
    const w = await world();
    const pay = payStore();
    cleanups.push(replaceFactGroup(pay.group));
    for (const reasonCode of ['merit', 'collective_adjustment', 'equity', 'retention']) {
      const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.relationshipId, type: 'pay_change', effectiveDate: day('2026-12-01'), reasonCode, changes: { base_pay: { amount: '5000.00' } } });
      expect(proposed.findings).toEqual([]);
      expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).reasonCode).toBe(reasonCode);
      // The generic pack marks nothing compensable at the data-base.
      expect(pay.seen.at(-1)).toEqual({ code: reasonCode, reasonClass: reasonCode, compensableAtDataBase: false });
    }
  });

  it('lets validation refuse a decrease without a reason that allows one', async () => {
    const w = await world();
    const pay = payStore();
    cleanups.push(replaceFactGroup(pay.group));
    await applied(w, { effectiveDate: '2026-11-01', reasonCode: 'merit', pay: { amount: '5000.00' } });

    const merit = await proposeMovement(w.t.ctx, { relationshipId: w.relationshipId, type: 'pay_change', effectiveDate: day('2026-12-01'), reasonCode: 'merit', changes: { base_pay: { amount: '4500.00' } } });
    expect(merit.findings).toEqual([expect.objectContaining({ severity: 'error', group: 'base_pay', field: ['amount'], labelKey: 'test.decrease_needs_reason' })]);
    await expect(submitMovement(w.t.ctx, { movementId: merit.id }, { expectedVersion: merit.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'movement_has_findings' } });

    const collective = await proposeMovement(w.t.ctx, { relationshipId: w.relationshipId, type: 'pay_change', effectiveDate: day('2026-12-01'), reasonCode: 'collective_adjustment', changes: { base_pay: { amount: '4500.00' } } });
    expect(collective.findings).toEqual([]);
  });
});

describe('a fact group that writes several rows', () => {
  it('is applied, and the Movement records every row it wrote', async () => {
    const w = await world();
    const pay = payStore();
    cleanups.push(replaceFactGroup(pay.group));
    const movementId = await applied(w, { effectiveDate: '2026-11-01', reasonCode: 'retention', pay: { amount: '6200.00', elements: ['meal_allowance'] } });
    expect(pay.written).toHaveLength(1);
    expect(pay.written[0]).toHaveLength(2);
    expect(await writtenOf(w.t, movementId)).toEqual({ base_pay: pay.written[0] });
  });

  it('records the single row of every core group on the hire', async () => {
    const w = await world();
    const [hire] = await w.t.db.select({ written: peopleMovement.written }).from(peopleMovement)
      .where(eq(peopleMovement.relationshipId, w.relationshipId));
    expect(Object.keys(hire!.written)).toEqual(expect.arrayContaining(['status', 'contract_terms', 'assignment']));
    expect(Object.values(hire!.written).every(ids => ids.length === 1)).toBe(true);
  });
});

describe('the reasons compensable at the data-base', () => {
  it('are the Brazil pack\'s marks, read for a Legal Entity on a date', async () => {
    const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
    const brazil = await createLegalEntity(t.ctx, {
      country: 'BR', taxId: cnpjOf(fictionalCnpjRoot('movement-reasons-test:alpha'), 1), legalName: 'Alfa Reajustes Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
    });
    const [portugal] = await testLegalEntities(t, 1);
    const on = day('2026-11-14');
    const reason = (legalEntityId: Id, code: string | null) => movementReasonOf(t.ctx, { legalEntityId, code, on });

    for (const code of ['adjustment', 'collective_adjustment', 'retention']) {
      expect(await reason(brazil.id, code)).toEqual({ code, reasonClass: code, compensableAtDataBase: true });
    }
    for (const code of ['promotion', 'merit', 'equity', 'lateral']) {
      expect((await reason(brazil.id, code))?.compensableAtDataBase).toBe(false);
    }
    expect(await reason(portugal!, 'retention')).toEqual({ code: 'retention', reasonClass: 'retention', compensableAtDataBase: false });
    expect(await reason(brazil.id, 'company_bonus_review')).toEqual({ code: 'company_bonus_review', reasonClass: null, compensableAtDataBase: false });
    expect(await reason(brazil.id, null)).toBeNull();
  });
});
