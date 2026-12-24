import { z } from 'zod';
import { Id } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';

export const id = z.string().uuid().transform(value => Id.parse(value));
export const day = z.iso.date().transform(value => LocalDate.parse(value));
export const note = z.string().trim().min(1).max(2000);
export const code = z.string().trim().min(1).max(80);
export const levels = ['low', 'medium', 'high'] as const;
export const postInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('position'), positionId: id }),
  z.object({ kind: z.literal('job_in_unit'), jobId: id, unitId: id }),
]);
export const planInput = z.object({ post: postInput, criteria: z.array(code).min(1).max(20), rationale: note,
  successorsWanted: z.number().int().min(1).max(50).default(1), reviewBy: day.optional(), proposalId: id.optional() });
export const nominationInput = z.object({ planId: id, relationshipId: id, readiness: code, justification: note,
  emergencyCover: z.boolean().default(false), reviewBy: day.optional(), reviewId: id.optional(), proposalId: id.optional(),
  actions: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('learning_assignment'), id }),
    z.object({ kind: z.literal('development_action'), id }),
    z.object({ kind: z.literal('text'), text: note, ownerRelationshipId: id, dueOn: day }),
  ])).max(20).default([]),
});
export const riskInput = z.object({ relationshipId: id, level: z.enum(levels), impact: z.enum(levels),
  reasons: z.array(code).min(1).max(20), note, reviewBy: day.optional(), reviewId: id.optional(), proposalId: id.optional() });
export const poolInput = z.object({ id: id.optional(), unitId: id, name: note, purpose: note, ownerRelationshipId: id, reviewBy: day });
export const membershipInput = z.object({ poolId: id, relationshipId: id, justification: note, reviewId: id.optional() });
export const reviewInput = z.object({ unitIds: z.array(id).min(1).max(50), date: day, participantRelationshipIds: z.array(id).max(50).default([]) });
export type Post = z.output<typeof postInput>;
export type Action = z.output<typeof nominationInput>['actions'][number];
export type Proposal
  = | { kind: 'plan'; input: z.output<typeof planInput> }
    | { kind: 'successor'; input: Omit<z.output<typeof nominationInput>, 'planId'> & { post: Post } }
    | { kind: 'exit_risk'; input: z.output<typeof riskInput> }
    | { kind: 'membership'; input: Omit<z.output<typeof membershipInput>, 'poolId'> & { poolName: string; unitId: Id } };
