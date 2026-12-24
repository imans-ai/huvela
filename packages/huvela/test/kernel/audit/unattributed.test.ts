/**
 * Unattributed Sources: a command declared as a door records its audit events with no actor, so the
 * record says truthfully that nobody identified wrote it. Through the audit kernel's entry point,
 * on the in-memory database with the real migrations.
 */
import { sql } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  auditTrail, recordAuditEvent, registerUnattributedSource, verifyEvidenceChain, writeAccessLog,
} from '../../../server/kernel/audit';
import { auditEvent } from '../../../server/kernel/audit/schema';
import { type CommandContext, defineCommand, defineQuery } from '../../../server/kernel/http';
import { deterministicId, newId } from '../../../server/kernel/ids';
import {
  type TestContext, auditEventsOf, createFixtureTables, createTestContext, recordTestAuditEvent, testSubjectKind,
} from '../../support';
import { createNote } from '../../support/example';
import { exampleNote } from '../../support/example/schema';

beforeAll(async () => {
  await createFixtureTables({ exampleNote });
});

const subject = { kind: testSubjectKind, id: deterministicId('test', 'hazard') };

const run = <T>(name: string, body: (ctx: CommandContext) => Promise<T>) => defineCommand(`test.${name}`, async ctx => body(ctx));

/** The area's own event of an unattributed report. */
const reportHazard = run('reportHazard', async ctx => recordAuditEvent(ctx, {
  action: 'test.hazard.reported',
  subject,
  actor: null,
}));

const undo: (() => void)[] = [];

function openDoor(command: { readonly operation: string; readonly kind: 'command' }) {
  undo.push(registerUnattributedSource(command));
}

afterEach(() => {
  for (const remove of undo.splice(0)) remove();
});

async function rows(t: TestContext) {
  return t.db.select().from(auditEvent).where(sql`${auditEvent.organizationId} = ${t.organization.id}`);
}

describe('an Unattributed Source', () => {
  it('records the event with no actor, naming the door, and the trail shows it as unattributed', async () => {
    const t = await createTestContext({ user: { id: 'user-reporter' } });
    openDoor(reportHazard);
    await reportHazard(t.ctx, {});
    const [row] = await rows(t);
    expect(row).toMatchObject({
      actorKind: 'unattributed',
      actorId: 'test.reportHazard',
      actsAsUserId: null,
      actorLabel: null,
      action: 'test.hazard.reported',
      operation: 'test.reportHazard',
    });
    const { items } = await defineQuery('test.readTrail', async ctx => auditTrail(ctx, {}, async () => sql`false`))(t.ctx, {});
    expect(items).toEqual([expect.objectContaining({ actorKind: 'unattributed', actorId: 'test.reportHazard', action: 'test.hazard.reported' })]);
    expect(JSON.stringify(await rows(t))).not.toContain('user-reporter');
  });

  it('keeps no actor on any event of its transaction, including those of the commands it calls', async () => {
    const t = await createTestContext({ user: { id: 'user-reporter' } });
    const reportWithPhoto = run('reportWithPhoto', async (ctx) => {
      await createNote(ctx, { title: 'Scene' });
      return recordAuditEvent(ctx, { action: 'test.hazard.reported', subject, actor: null });
    });
    openDoor(reportWithPhoto);
    await reportWithPhoto(t.ctx, {});
    const events = await auditEventsOf(t);
    expect(events.map(event => event.action)).toEqual(['example.note.created', 'test.hazard.reported']);
    expect(events.map(event => event.actor)).toEqual([
      { kind: 'unattributed', id: 'test.reportWithPhoto' },
      { kind: 'unattributed', id: 'test.reportWithPhoto' },
    ]);
  });

  it('keeps nothing of a machine principal or the user it acts for', async () => {
    const t = await createTestContext({ machine: { id: 'key-1', label: 'Kiosk', actsAsUserId: 'user-reporter' } });
    openDoor(reportHazard);
    await reportHazard(t.ctx, {});
    const [row] = await rows(t);
    expect(row).toMatchObject({ actorKind: 'unattributed', actorId: 'test.reportHazard', actsAsUserId: null, actorLabel: null });
  });

  it('is part of the evidence chain, which verifies and detects an actor written in later', async () => {
    const t = await createTestContext();
    openDoor(reportHazard);
    await run('attributed', async ctx => recordTestAuditEvent(ctx))(t.ctx, {});
    await reportHazard(t.ctx, {});
    expect(await verifyEvidenceChain(t.ctx, {})).toMatchObject({ valid: true, checked: 2 });
    await t.db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('huvela.disposal_organization', ${t.organization.id}, true)`);
      await tx.execute(sql`update "huvela"."audit_event" set actor_kind = 'user', actor_id = 'user-reporter' where organization_id = ${t.organization.id} and actor_kind = 'unattributed'`);
    });
    expect(await verifyEvidenceChain(t.ctx, {})).toEqual({ valid: false, sequence: 2, problem: 'content_changed' });
  });

  it('refuses a read of sensitive data, whose reader the access log must name', async () => {
    const t = await createTestContext();
    const read = (dataClasses: Parameters<typeof writeAccessLog>[1]['dataClasses']) => run('reportAndRead', async (ctx) => {
      await recordAuditEvent(ctx, { action: 'test.hazard.reported', subject, actor: null });
      return writeAccessLog(ctx, { allowedBy: { rule: 'access.self' }, access: 'read', dataClasses, subjects: { kind: testSubjectKind, ids: [newId()] } });
    });
    openDoor(read(['directory']));
    expect(await read(['directory'])(t.ctx, {})).toBe(0);
    await expect(read(['health_occupational'])(t.ctx, {})).rejects.toThrow(/cannot read sensitive data/);
    expect((await rows(t)).length).toBe(1);
  });
});

describe('an event with no actor', () => {
  it('is refused outside a registered door, and the command is rolled back', async () => {
    const t = await createTestContext();
    await expect(reportHazard(t.ctx, {})).rejects.toThrow(/test.reportHazard is not a registered Unattributed Source/);
    expect(await rows(t)).toEqual([]);
  });

  it('is refused when the door is called inside another command, whose events name their actor', async () => {
    const t = await createTestContext();
    openDoor(reportHazard);
    const outer = run('outer', async (ctx) => {
      await recordTestAuditEvent(ctx);
      return reportHazard(ctx, {});
    });
    await expect(outer(t.ctx, {})).rejects.toThrow(/test.outer is not a registered Unattributed Source/);
    expect(await rows(t)).toEqual([]);
  });

  it('is refused again once the door is unregistered', async () => {
    const t = await createTestContext();
    const remove = registerUnattributedSource(reportHazard);
    remove();
    await expect(reportHazard(t.ctx, {})).rejects.toThrow(/not a registered Unattributed Source/);
  });
});

describe('registerUnattributedSource', () => {
  it('takes a command, never a query', () => {
    const query = defineQuery('test.readHazards', async () => null);
    expect(() => registerUnattributedSource(query as unknown as { operation: string; kind: 'command' })).toThrow(/is a command/);
  });
});
