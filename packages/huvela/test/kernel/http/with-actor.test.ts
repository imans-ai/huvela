/**
 * `withActor`: a copy of a context acting as another Host User with only the Host Permissions
 * given, sharing the transaction but not the per-request values, for a demo seed that reads as a
 * persona would; refused in production.
 */
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditEvent } from '../../../server/kernel/audit/schema';
import { defineCommand, defineContribution, defineQuery, withActor } from '../../../server/kernel/http';
import { type TestContext, createTestContext, recordTestAuditEvent } from '../../support';

const reader = { kind: 'user' as const, userId: 'demo-persona:hr_generalist', name: 'Bruna Teixeira' };

/** A per-request value naming whoever acted when it was built, as the access context does. */
const builtFor = defineContribution('test.builtFor', ctx => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId));

const whoAmI = defineQuery('test.whoAmI', async ctx => ({
  actor: ctx.actor,
  builtFor: builtFor.of(ctx),
  canSelf: ctx.can('huvela.self.use'),
  canManage: ctx.can('huvela.access.manage'),
}));

const userOf = (t: TestContext) => (t.ctx.actor.kind === 'user' ? t.ctx.actor.userId : null);

const actorsOfEvents = async (t: TestContext) => (await t.db.select({ actorId: auditEvent.actorId }).from(auditEvent)
  .where(eq(auditEvent.organizationId, t.organization.id))).map(event => event.actorId);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('withActor', () => {
  it('gives a copy acting as the user with the Permissions given, and leaves the original as it was', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const as = withActor(t.ctx, reader, ['huvela.self.use']);
    expect(as.organization).toBe(t.ctx.organization);
    expect(await whoAmI(as, {})).toEqual({ actor: reader, builtFor: reader.userId, canSelf: true, canManage: false });
    expect(await whoAmI(t.ctx, {})).toMatchObject({ builtFor: userOf(t), canSelf: true, canManage: true });
  });

  it('joins the transaction of the command it was made in, with per-request values of its own', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const inner = defineCommand('test.innerAsActor', async (ctx) => {
      await recordTestAuditEvent(ctx);
      return whoAmI(ctx, {});
    });
    // The outer command records nothing itself: the audit event of the inner one, run with the
    // copy, satisfies the outer command's commit check, so both share one transaction.
    const outer = defineCommand('test.outerAsActor', async (ctx, input: { fail: boolean }) => {
      const before = builtFor.of(ctx);
      const read = await inner(withActor(ctx, reader, []), {});
      if (input.fail) throw new Error('rolled back');
      return { before, read };
    });
    await expect(outer(t.ctx, { fail: true })).rejects.toThrow('rolled back');
    expect(await actorsOfEvents(t)).toEqual([]);
    expect(await outer(t.ctx, { fail: false })).toEqual({
      before: userOf(t),
      read: { actor: reader, builtFor: reader.userId, canSelf: false, canManage: false },
    });
    expect(await actorsOfEvents(t)).toEqual([reader.userId]);
  });

  it('is refused in production', async () => {
    const t = await createTestContext();
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => withActor(t.ctx, reader, [])).toThrow(expect.objectContaining({ code: 'unsupported' }));
  });

  it('allows a device only inside the demo load and gives it no Host Permissions', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const device = { kind: 'machine', principalId: 'device:fictional', label: 'Fictional kiosk' } as const;
    expect(() => withActor(t.ctx, device, [])).toThrow(expect.objectContaining({ code: 'unsupported' }));
    const demo = defineCommand('demo.load', async (ctx) => {
      const acting = withActor(ctx, device, ['huvela.access.manage']);
      await recordTestAuditEvent(acting);
      return whoAmI(acting, {});
    });
    expect(await demo(t.ctx, {})).toEqual({ actor: device, builtFor: device.principalId, canSelf: false, canManage: false });
    expect(await actorsOfEvents(t)).toEqual([device.principalId]);
  });
});
