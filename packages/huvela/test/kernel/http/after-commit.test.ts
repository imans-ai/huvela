/**
 * `afterCommit`: work queued inside a command runs once its outermost transaction has committed,
 * never after a rollback, and a failure in it does not fail the committed command.
 */
import { describe, expect, it, vi } from 'vitest';
import { afterCommit, defineCommand, defineQuery } from '../../../server/kernel/http';
import { createTestContext, recordTestAuditEvent } from '../../support';

describe('afterCommit', () => {
  it('runs after the outermost command commits, not when an inner command returns', async () => {
    const t = await createTestContext();
    const log: string[] = [];
    const inner = defineCommand('test.inner', async (ctx) => {
      afterCommit(ctx, () => void log.push('after commit'));
      await recordTestAuditEvent(ctx);
      log.push('inner done');
    });
    const outer = defineCommand('test.outer', async (ctx) => {
      await inner(ctx, {});
      log.push('outer done');
    });
    await outer(t.ctx, {});
    expect(log).toEqual(['inner done', 'outer done', 'after commit']);
  });

  it('never runs when the transaction rolls back', async () => {
    const t = await createTestContext();
    const ran = vi.fn();
    const failing = defineCommand('test.failing', async (ctx) => {
      afterCommit(ctx, ran);
      throw new Error('rolled back');
    });
    await expect(failing(t.ctx, {})).rejects.toThrow('rolled back');
    expect(ran).not.toHaveBeenCalled();
  });

  it('does not fail the committed command when it throws', async () => {
    const t = await createTestContext();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const command = defineCommand('test.committed', async (ctx) => {
      afterCommit(ctx, () => {
        throw new Error('the job runner is down');
      });
      await recordTestAuditEvent(ctx);
      return 'ok';
    });
    await expect(command(t.ctx, {})).resolves.toBe('ok');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('after-commit work of test.committed failed'), expect.any(Error));
    error.mockRestore();
  });

  it('is refused inside a query', async () => {
    const t = await createTestContext();
    const query = defineQuery('test.read', async ctx => afterCommit(ctx as never, () => {}));
    await expect(query(t.ctx, {})).rejects.toThrow(/inside a command/);
  });
});
