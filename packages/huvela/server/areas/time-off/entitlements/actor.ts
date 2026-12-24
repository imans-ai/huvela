/** Who acted, for the `recorded_by` and `created_by` columns: the Host User, or the machine principal and the user it acts for. */
import type { Context } from '../../../kernel/http';

export const actorName = (ctx: Context): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);
