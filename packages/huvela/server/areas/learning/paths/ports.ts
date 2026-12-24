import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

type SharedCareerJobs = (ctx: OperationContext, input: { personId: Id; relationshipId: Id }) => Promise<readonly Id[]>;
let reader: SharedCareerJobs = async () => [];

export function registerSharedCareerJobs(read: SharedCareerJobs): void {
  reader = read;
}

export const sharedCareerJobs: SharedCareerJobs = (ctx, input) => reader(ctx, input);
