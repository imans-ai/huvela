import type { PermissionCode } from '@imans/app-kit';
import { accessContext, accessSignature } from '../../../kernel/access';
import { type CommandContext, withJobAuthority } from '../../../kernel/http';

/** Live Host membership/permission lookup for jobs. No saved permission list confers access. */
type Authority = (organizationId: string, userId: string) => Promise<readonly PermissionCode[] | null>;
let authority: Authority | undefined;
export function registerScheduleAuthority(resolve: Authority): () => void {
  authority = resolve;
  return () => {
    if (authority === resolve) authority = undefined;
  };
}

export async function asScheduleUser(ctx: CommandContext, userId: string) {
  if (ctx.actor.kind === 'user' && ctx.actor.userId === userId) return ctx;
  const permissions = await authority?.(ctx.organization.id, userId);
  if (!permissions) return null;
  return ctx.actor.kind === 'machine' ? withJobAuthority(ctx, { actorUserId: userId, permissions }) : null;
}

export async function signatureOf(ctx: CommandContext): Promise<string | null> {
  const { stage } = await accessContext(ctx);
  if (stage === 'former') return null;
  return accessSignature(ctx);
}
