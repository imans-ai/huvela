import { expect, it } from 'vitest';
import { board, journey, moveKit, occupationalReturnExpected } from '../../../server/areas/journeys';
import { defaults } from '../../../server/areas/journeys/defaults';
import { registerKitReconciler } from '../../../server/areas/journeys/ports';
import { movementApplied, movementCancelled } from '../../../server/areas/people';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defineCommand } from '../../../server/kernel/http';
import { newId } from '../../../server/kernel/ids';
import { drainOutbox, publish } from '../../../server/kernel/outbox';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor, recordTestAuditEvent, testLegalEntities, testSubjectKind } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('journeys', defaults!);

it('proposes a move with the kit difference, opens a return once per absence, and cancels the move', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.journeys.view'], classes: ['employment'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const worker = t.people.addRelationship({ name: 'Jonas', legalEntityId: legalEntityId!, start: LocalDate.parse('2020-01-01') });
  const effectiveDate = LocalDate.parse('2026-12-14');
  const movementId = newId();
  const absenceId = newId();
  const subject = { kind: testSubjectKind, id: worker.relationshipId };
  const line = { action: 'carry_over' as const, label: 'Notebook', quantity: 1 };
  const unregister = registerKitReconciler(async (_ctx, input) => {
    expect(input).toMatchObject({ relationshipId: worker.relationshipId, date: effectiveDate });
    return [line];
  }, t.organization.id);
  try {
    const emit = defineCommand('journeys.testMoves', async (ctx, _input: object) => {
      await publish(ctx, movementApplied, { subject, data: { ...worker, legalEntityId: legalEntityId!, movementId, type: 'transfer', effectiveDate, batchId: null, correctsMovementId: null, reasonClass: null, factGroups: [] } });
      const payload = { subject, data: { relationshipId: worker.relationshipId, absenceId, effectiveDate } };
      await publish(ctx, occupationalReturnExpected, payload);
      await publish(ctx, occupationalReturnExpected, payload);
      await recordTestAuditEvent(ctx);
    });
    await emit(t.ctx, {});
    await drainOutbox(t.ctx);
    const work = await board(t.ctx, {});
    const move = work.cards.find(row => row.kind === 'move');
    expect(move).toMatchObject({ state: 'proposed' });
    expect(await moveKit(t.ctx, { journeyId: move!.id })).toEqual([line]);
    expect(work.cards.filter(row => row.kind === 'return')).toMatchObject([{ state: 'open' }]);
    const cancel = defineCommand('journeys.testCancelMove', async (ctx, _input: object) => {
      await publish(ctx, movementCancelled, { subject, data: { ...worker, legalEntityId: legalEntityId!, movementId, type: 'transfer', effectiveDate, factGroups: [] } });
      await recordTestAuditEvent(ctx);
    });
    await cancel(t.ctx, {});
    await drainOutbox(t.ctx);
    expect((await journey(t.ctx, { id: move!.id })).state).toBe('cancelled');
  }
  finally {
    unregister();
  }
});
