/**
 * The Personal Data Change Request as an approvals Request Type
 * Routes"): decided by one holder of an Access Profile whose Grant covers the Person and carries
 * the field group's Data Class, never by the requester, the Person or their line manager, and never
 * under the sole-authority exception. The default route is one HR stage per class (`hr_generalist`
 * holders carrying `personal_identity`, or `directory`); the fallback is the administrator profile.
 * An Organization may publish variants of it in Settings › Approvals.
 *
 * `onResolved` is the request's effect, inside the deciding transaction: an approval applies the
 * change (refused when the field group changed meanwhile, which rolls the decision back), a
 * rejection or a return records the decider's comment, and the person is told.
 */
import { and, eq } from 'drizzle-orm';
import { type Resolution, caseTrail, defineRequestType } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { emit } from '../../../../kernel/notifications';
import { type ChangeRequestRow, applyRequest, requestSubject } from './apply';
import { FIELD_GROUP_RULES } from './domain/policy';
import { type RequestState, isOpen } from './domain/requests';
import { notFound } from './errors';
import { CHANGE_REQUESTS_PAGE, changeRequestKind } from './kinds';
import { changeRequestDecidedType } from './notices';
import { peopleChangeRequest } from './schema';

export const CHANGE_REQUEST_TYPE = 'people.personal_data_change';

/** The typed facts a route may use: the field group, its Data Class and the kind of change. */
export const caseFacts = (row: Pick<ChangeRequestRow, 'fieldGroup' | 'kind'>) => ({
  field_group: row.fieldGroup,
  data_class: FIELD_GROUP_RULES[row.fieldGroup].dataClass,
  kind: row.kind,
});

const holders = (dataClass: 'personal_identity' | 'directory') => ({ kind: 'profile_holders', profile: 'hr_generalist', dataClass }) as const;

export async function lockRequest(ctx: CommandContext, id: Id): Promise<ChangeRequestRow> {
  const [row] = await ctx.tx.select().from(peopleChangeRequest)
    .where(and(eq(peopleChangeRequest.organizationId, ctx.organization.id), eq(peopleChangeRequest.id, id)))
    .limit(1)
    .for('update');
  if (!row) throw notFound('people_change_request');
  return row;
}

/** The comment of the decision that closed or returned the case, when the decider gave one elsewhere than in the queue. */
async function lastComment(ctx: CommandContext, caseId: Id): Promise<string | null> {
  try {
    const trail = await caseTrail(ctx, { caseId });
    return [...trail.decisions].reverse().find(decision => !decision.superseded)?.comment ?? null;
  }
  catch {
    return null;
  }
}

const RESOLVED: Readonly<Record<Resolution['state'], RequestState>> = {
  approved: 'applied',
  rejected: 'rejected',
  returned: 'returned',
  withdrawn: 'withdrawn',
  expired: 'withdrawn',
  cancelled: 'withdrawn',
};

async function onResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await lockRequest(ctx, resolution.subject.id);
  if (!isOpen(row.state) || (resolution.state === 'approved' && row.state !== 'submitted')) return;
  const now = ctx.clock.now();
  if (resolution.state === 'approved') {
    await applyRequest(ctx, row, { reason: row.note ?? `change-request:${row.id}` });
    await ctx.tx.update(peopleChangeRequest).set({ decidedAt: now }).where(eq(peopleChangeRequest.id, row.id));
  }
  else {
    const state = RESOLVED[resolution.state];
    const comment = row.decisionComment ?? (state === 'withdrawn' ? null : await lastComment(ctx, resolution.caseId));
    await ctx.tx.update(peopleChangeRequest)
      .set({ state, decisionComment: comment, decidedAt: state === 'withdrawn' ? row.decidedAt : now, version: row.version + 1 })
      .where(eq(peopleChangeRequest.id, row.id));
    await recordAuditEvent(ctx, {
      action: `people.change_request.${state}`,
      subject: requestSubject(row),
      changes: [{ table: peopleChangeRequest, id: row.id, fields: [{ column: peopleChangeRequest.state, from: row.state, to: state }, peopleChangeRequest.decisionComment] }],
    });
  }
  if (resolution.state === 'approved' || resolution.state === 'rejected' || resolution.state === 'returned') {
    await emit(ctx, {
      type: changeRequestDecidedType,
      recipients: [{ personId: row.personId }],
      subject: { kind: changeRequestKind, id: row.id, personId: row.personId },
      key: `people.change_request_decided:${row.id}:${row.version}`,
    });
  }
}

export const changeRequestType = defineRequestType({
  key: CHANGE_REQUEST_TYPE,
  labelKey: 'huvela.people.identity_personal_data.request_type',
  subjectKind: changeRequestKind,
  facts: { field_group: 'code', data_class: 'code', kind: 'code' },
  excludeLineManager: true,
  soleAuthority: false,
  defaultRoute: {
    stages: [
      {
        key: 'personal_identity',
        label: 'huvela.people.identity_personal_data.stages.personal_identity',
        approvers: [holders('personal_identity')],
        quorum: { kind: 'any' },
        conditions: [{ fact: 'data_class', operator: 'eq', value: 'personal_identity' }],
      },
      {
        key: 'directory',
        label: 'huvela.people.identity_personal_data.stages.directory',
        approvers: [holders('directory')],
        quorum: { kind: 'any' },
        conditions: [{ fact: 'data_class', operator: 'eq', value: 'directory' }],
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
  },
  link: subject => `${CHANGE_REQUESTS_PAGE}?request=${subject.id}`,
  onResolved,
});
