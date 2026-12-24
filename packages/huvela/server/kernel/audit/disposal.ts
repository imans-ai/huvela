/**
 * The disposal exemption (ADR 0011): the one way past the triggers that make audit, access-log,
 * chain and Evidence rows immutable. It is the privileged path of the privacy kernel's approved
 * disposal and of nothing else; the command that uses it records its audit event as any other.
 */
import { sql } from 'drizzle-orm';
import type { CommandContext, Transaction } from '../http';
import { isCommandContext } from './actor';

const SETTING = 'huvela.disposal_organization';

/**
 * Runs `work` with the exemption on for rows of the context's Organization only, and turns it off
 * afterwards. Inside, an update or delete of an immutable row of that Organization succeeds; a
 * row of another Organization is still refused, and so is moving a row between Organizations.
 */
export async function underDisposal<T>(ctx: CommandContext, work: (tx: Transaction) => Promise<T>): Promise<T> {
  if (!isCommandContext(ctx)) throw new TypeError('Disposal runs inside a command');
  await ctx.tx.execute(sql`select set_config(${SETTING}, ${ctx.organization.id}, true)`);
  let result: T;
  try {
    result = await work(ctx.tx);
  }
  catch (error) {
    // After a database error the transaction is aborted and rolls back with the setting; after
    // any other error it may go on, so the exemption must not outlive the work.
    await ctx.tx.execute(sql`select set_config(${SETTING}, '', true)`).catch(() => undefined);
    throw error;
  }
  await ctx.tx.execute(sql`select set_config(${SETTING}, '', true)`);
  return result;
}
