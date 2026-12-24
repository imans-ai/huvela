/**
 * The authority kind `people.movement_case` (ADR 0082, ADR 0175): a Movement's own Approval Case.
 * A termination decided once is submitted asking its case for the authority
 * (`submitMovement` with `authorizeOnApproval`); when the case is approved the Movement becomes
 * `authorized`, and it is applied when the Communication is recorded (`applyAuthorized`).
 *
 * The verifier reads the case through the approvals module and the Movement it decides: resolved
 * when the case is approved; the revision is the case at its round (a closed case changes no more);
 * the payload is the one the Movement was submitted with, which nothing changes while its case is
 * open.
 */
import { and, eq } from 'drizzle-orm';
import { caseState } from '../../../../kernel/approvals';
import { Id } from '../../../../kernel/ids';
import { peopleMovement } from '../../relationships/core/schema';
import type { AuthorityKind } from './authority-kinds';
import { MOVEMENT_CASE_KIND, MOVEMENT_CASE_TYPES, authorityPayloadHash, findAuthority, noticeRegimeOf, payloadOf } from './authority-store';

export const movementCaseAuthority: AuthorityKind = {
  kind: MOVEMENT_CASE_KIND,
  validForDays: 30,
  async verify(ctx, { ref }) {
    const parsed = Id.schema.safeParse(ref);
    if (!parsed.success) return null;
    const caseId = parsed.data;
    const status = await caseState(ctx, { caseId });
    if (!status) return null;
    const [movement] = await ctx.tx.select().from(peopleMovement)
      .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.approvalCaseId, caseId)))
      .limit(1);
    if (!movement) return null;
    const requested = await findAuthority(ctx, movement.id);
    return {
      resolved: status.state === 'approved',
      revision: `${caseId}@${status.round}`,
      relationshipId: movement.relationshipId,
      types: MOVEMENT_CASE_TYPES,
      payloadHash: requested?.payloadHash ?? authorityPayloadHash(payloadOf(movement, requested ? noticeRegimeOf(requested) : null)),
    };
  },
};
