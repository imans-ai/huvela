/**
 * `withClock`: a copy of a context that reads another clock, sharing the request and the
 * transaction, for the demo story's past; refused in production.
 */
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditEvent } from '../../../server/kernel/audit/schema';
import { defineCommand, withClock } from '../../../server/kernel/http';
import { Instant, fixedClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, createTestContext, recordTestAuditEvent } from '../../support';

const PAST = Instant.parse('2026-05-14T12:00:00.000Z');

const inner = defineCommand('test.inner', async (ctx) => {
  await recordTestAuditEvent(ctx);
  return ctx.clock.now();
});

const eventTimes = async (t: TestContext) => (await t.db.select({ occurredAt: auditEvent.occurredAt }).from(auditEvent)
  .where(eq(auditEvent.organizationId, t.organization.id))).map(event => event.occurredAt);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('withClock', () => {
  it('gives a copy that reads the other clock, and leaves the original as it was', async () => {
    const t = await createTestContext();
    const past = withClock(t.ctx, fixedClock(PAST));
    expect(past.clock.now()).toBe(PAST);
    expect(past.organization).toBe(t.ctx.organization);
    expect(t.ctx.clock.now()).toBe(TEST_NOW);
    expect(await inner(past, {})).toBe(PAST);
    expect(await eventTimes(t)).toEqual([PAST]);
  });

  it('joins the transaction of the command it was made in: its writes commit and roll back with it', async () => {
    const t = await createTestContext();
    // The outer command records nothing itself: the audit event of the inner one, made with the
    // copy, satisfies the outer command's commit check, so both share one transaction.
    const outer = defineCommand('test.outer', async (ctx, input: { fail: boolean }) => {
      const at = await inner(withClock(ctx, fixedClock(PAST)), {});
      if (input.fail) throw new Error('rolled back');
      return at;
    });
    await expect(outer(t.ctx, { fail: true })).rejects.toThrow('rolled back');
    expect(await eventTimes(t)).toEqual([]);
    expect(await outer(t.ctx, { fail: false })).toBe(PAST);
    expect(await eventTimes(t)).toEqual([PAST]);
  });

  it('is refused in production', async () => {
    const t = await createTestContext();
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => withClock(t.ctx, fixedClock(PAST))).toThrow(expect.objectContaining({ code: 'unsupported' }));
  });
});
