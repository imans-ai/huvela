/**
 * Planned Positions from People Budget lines (O3; ADR 0164) through the `org` area's entry point:
 * refused while position management is off, one `planned` Position per line with the budget
 * references kept, idempotent per line, the Establishment chosen from the line's Legal Entity,
 * typed refusals naming the line, audit events and the route's access cases.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createPlannedPositions, enablePositions, getPosition, listPositions } from '../../../server/areas/org';
import { orgPosition } from '../../../server/areas/org/positions/schema';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import plannedRoute from '../../../server/api/huvela/ui/org/positions/planned.post';
import { type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, testLegalEntities } from '../../support';
import { placementStructure, testEstablishment } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
const MONTH = day('2027-02-01');

interface World {
  readonly t: TestContext;
  readonly legalEntityId: Id;
  readonly establishmentId: Id;
  readonly unitId: Id;
  readonly jobId: Id;
}

async function world(options: { enabled?: boolean } = {}): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const structure = await placementStructure(t);
  const establishmentId = await testEstablishment(t, legalEntityId!);
  if (options.enabled ?? true) await enablePositions(t.ctx, {});
  return { t, legalEntityId: legalEntityId!, establishmentId, unitId: structure.unitId, jobId: structure.jobId };
}

const line = (w: World, ref: string, extra: Record<string, unknown> = {}) => ({
  budgetLineRef: ref,
  unitId: w.unitId,
  jobId: w.jobId,
  legalEntityId: w.legalEntityId,
  fte: '1',
  from: MONTH,
  ...extra,
});

const budgetRefs = (t: TestContext, id: Id) => t.db.select({ version: orgPosition.budgetVersionRef, line: orgPosition.budgetLineRef }).from(orgPosition)
  .where(and(eq(orgPosition.organizationId, t.organization.id), eq(orgPosition.id, id)));

describe('createPlannedPositions', () => {
  it('is refused while position management is off', async () => {
    const w = await world({ enabled: false });
    await expect(createPlannedPositions(w.t.ctx, { budgetVersionRef: 'budget-2027-v2', lines: [line(w, 'line-1')] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.org.positions.errors.positions_off', details: { rule: 'positions_off' } });
  });

  it('creates one planned Position per line, from the line\'s month, in the head office, keeping the budget references', async () => {
    const w = await world();
    const result = await expectAuditEvent(w.t, {
      action: 'org.positions.planned',
      changed: [
        { field: 'org_position.budget_version_ref', to: 'budget-2027-v2' },
        { field: 'org_position.budget_line_ref', to: 'line-1' },
        { field: 'org_position.budget_line_ref', to: 'line-2' },
      ],
    }, () => createPlannedPositions(w.t.ctx, { budgetVersionRef: 'budget-2027-v2', lines: [line(w, 'line-1'), line(w, 'line-2', { fte: 2.5 })] }));
    expect(result.created).toBe(2);
    expect(result.positionIds).toHaveLength(2);

    const [first, second] = result.positionIds;
    const detail = await getPosition(w.t.ctx, { id: first!, on: MONTH });
    expect(detail.knownFrom).toBe(MONTH);
    expect(detail.current).toMatchObject({
      state: 'planned', unitId: w.unitId, jobId: w.jobId, establishmentId: w.establishmentId, legalEntityId: w.legalEntityId, capacity: '1', title: 'Analista', occupancy: 'vacant',
    });
    expect(detail.number).toMatch(/^P-\d{5}$/);
    expect((await getPosition(w.t.ctx, { id: second!, on: MONTH })).current).toMatchObject({ capacity: '2.5', state: 'planned' });
    expect(await budgetRefs(w.t, first!)).toEqual([{ version: 'budget-2027-v2', line: 'line-1' }]);

    // Before the month the Position does not exist yet.
    expect((await listPositions(w.t.ctx, { on: day('2027-01-31') })).positions.map(view => view.id)).not.toContain(first);
    const created = (await auditEventsOf(w.t)).filter(event => event.action === 'org.position.created');
    expect(created.map(event => event.subject.id)).toEqual(expect.arrayContaining([first, second]));
  });

  it('is idempotent per budget line: a line already planned returns its Position and writes nothing', async () => {
    const w = await world();
    const once = await createPlannedPositions(w.t.ctx, { budgetVersionRef: 'budget-2027-v1', lines: [line(w, 'line-a')] });
    const again = await expectAuditEvent(
      w.t,
      { action: 'org.positions.planned', changed: [{ field: 'org_position.budget_line_ref', to: 'line-b' }] },
      () => createPlannedPositions(w.t.ctx, { budgetVersionRef: 'budget-2027-v2', lines: [line(w, 'line-a', { fte: '3' }), line(w, 'line-b')] }),
    );
    expect(again.created).toBe(1);
    expect(again.positionIds[0]).toBe(once.positionIds[0]);
    expect(again.positionIds[1]).not.toBe(once.positionIds[0]);
    // The first line keeps what it was planned with.
    expect((await getPosition(w.t.ctx, { id: once.positionIds[0]!, on: MONTH })).current).toMatchObject({ capacity: '1' });
    expect(await budgetRefs(w.t, once.positionIds[0]!)).toEqual([{ version: 'budget-2027-v1', line: 'line-a' }]);

    const third = await createPlannedPositions(w.t.ctx, { budgetVersionRef: 'budget-2027-v2', lines: [line(w, 'line-b'), line(w, 'line-a')] });
    expect(third).toEqual({ positionIds: [again.positionIds[1], once.positionIds[0]], created: 0 });
    const planned = (await listPositions(w.t.ctx, { on: MONTH })).positions.filter(view => view.state === 'planned');
    expect(planned).toHaveLength(2);
  });

  it('places a line in the Establishment it names, of its own Legal Entity', async () => {
    const w = await world();
    const [other] = await testLegalEntities(w.t, 1);
    const elsewhere = await testEstablishment(w.t, other!);
    const named = await createPlannedPositions(w.t.ctx, { budgetVersionRef: 'v1', lines: [line(w, 'line-other', { legalEntityId: other, establishmentId: elsewhere })] });
    expect((await getPosition(w.t.ctx, { id: named.positionIds[0]!, on: MONTH })).current).toMatchObject({ establishmentId: elsewhere, legalEntityId: other });
    await expect(createPlannedPositions(w.t.ctx, { budgetVersionRef: 'v1', lines: [line(w, 'line-x', { establishmentId: elsewhere })] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'establishment_of_another_legal_entity', issues: [{ path: ['lines', '0', 'establishmentId'] }] } });
  });

  it('refuses with typed errors that name the line, and saves nothing of a refused call', async () => {
    const w = await world();
    const [bare] = await testLegalEntities(w.t, 1);
    const plan = (lines: Record<string, unknown>[], budgetVersionRef = 'v1') => createPlannedPositions(w.t.ctx, { budgetVersionRef, lines: lines as never });

    await expect(plan([])).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'budget_lines_empty' } });
    await expect(plan([line(w, 'l1')], '  ')).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'budget_ref_invalid', issues: [{ path: ['budgetVersionRef'] }] } });
    await expect(plan([line(w, 'l1'), line(w, '')])).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'budget_ref_invalid', issues: [{ path: ['lines', '1', 'budgetLineRef'] }] } });
    await expect(plan([line(w, 'l1'), line(w, 'l1')])).rejects.toMatchObject({ code: 'invalid_input', params: { line: 'l1' }, details: { rule: 'budget_line_repeated' } });
    await expect(plan([line(w, 'l1', { fte: '0' })])).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'capacity_invalid', issues: [{ path: ['lines', '0', 'fte'] }] } });
    await expect(plan([line(w, 'l1', { fte: -1 })])).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'capacity_invalid' } });
    await expect(plan([line(w, 'l1', { legalEntityId: bare })])).rejects.toMatchObject({
      code: 'domain_rule_violated', params: { count: '0' }, details: { rule: 'establishment_unresolved', issues: [{ path: ['lines', '0', 'establishmentId'] }] },
    });
    // A rule of a new Position, re-addressed to the line: the first line was valid, and is not saved either.
    await expect(plan([line(w, 'l1'), line(w, 'l2', { jobId: w.unitId })])).rejects.toMatchObject({
      code: 'invalid_input', i18nKey: 'huvela.org.positions.errors.job_unknown', params: { line: 'l2' }, details: { rule: 'job_unknown', issues: [{ path: ['lines', '1', 'jobId'] }] },
    });
    expect((await listPositions(w.t.ctx, { on: MONTH })).positions.filter(view => view.state === 'planned')).toEqual([]);
  });
});

describeAccessCases({
  name: 'POST /api/huvela/ui/org/positions/planned',
  route: plannedRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const structure = await placementStructure(t);
    await testEstablishment(t, legalEntityId!);
    await enablePositions(t.ctx, {});
    return {
      method: 'POST',
      body: { budgetVersionRef: 'v1', lines: [{ budgetLineRef: 'line-1', unitId: structure.unitId, jobId: structure.jobId, legalEntityId, fte: '1', from: '2027-02-01' }] },
    };
  },
  // Another Organization has position management off.
  anotherOrganization: response => expect(response).toMatchObject({ status: 422 }),
});
