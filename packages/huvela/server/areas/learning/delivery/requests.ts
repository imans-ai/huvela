import { and, eq, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { defineRequestType, openCase, type Resolution } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { activeOnly } from '../../../kernel/privacy';
import { Money } from '../../../kernel/quantities';
import { absent, itemKind, learningView, refuse } from '../catalogue/access';
import { definitionInput } from '../catalogue/model';
import { learningItem, learningItemVersion } from '../catalogue/schema';
import { activeRelationship, learningRequestPermission, learningSelf, org, publishedItem } from './assignments';
import { createEnrolment } from './enrolments';
import { requestInput, type RequestDetails } from './model';
import { deliveryActivity } from './privacy';
import { learningRequest as r, learningRequestThreshold as t } from './schema';

const key = 'learning.request';
export const requestKind = defineSubjectKind('learning_request');
export const requestThresholdKind = defineSubjectKind('learning_request_threshold');
const resolved = defineEventType('learning.request.resolved.v1', z.object({ requestId: Id.schema }));
const scope = (ctx: OperationContext, id: Id) => and(org(ctx, r), eq(r.id, id));
const fallback = { kind: 'profile_holders', profile: 'learning.administrator', dataClass: 'development' } as const;

async function externalItem(ctx: CommandContext, id: Id, course: Extract<RequestDetails['course'], { kind: 'external' }>) {
  const [item] = await ctx.tx.insert(learningItem).values({ organizationId: ctx.organization.id, code: `external_${id.replaceAll('-', '')}`, state: 'published' }).returning();
  const definition = definitionInput.parse({ title: course.title, programme: course.provider,
    discreet: true, activities: [{ key: 'evidence', kind: 'external_upload', required: true }] });
  const [version] = await ctx.tx.insert(learningItemVersion).values({ organizationId: ctx.organization.id, itemId: item!.id, number: 1, definition }).returning();
  await recordAuditEvent(ctx, { action: 'learning.item.published', subject: { kind: itemKind, id: item!.id }, changes: [
    { table: learningItem, id: item!.id, fields: [learningItem.state] }, { table: learningItemVersion, id: version!.id, fields: [learningItemVersion.number] },
  ] });
  return version!.id;
}

async function onResolved(ctx: CommandContext, result: Resolution) {
  const [row] = await ctx.tx.select().from(r).where(scope(ctx, result.subject.id)).for('update');
  if (!row || row.state !== 'pending') return;
  const course = row.details.course;
  let enrolmentId: Id | null = null;
  if (result.state === 'approved') {
    const anchor = await activeRelationship(ctx, row.relationshipId);
    const version = course.kind === 'external' ? await externalItem(ctx, row.id, course) : row.itemVersionId;
    if (!version) absent('learning_item_version');
    enrolmentId = (await createEnrolment(ctx, anchor, version)).id;
  }
  const state = result.state === 'returned' ? 'draft' : result.state === 'expired' ? 'cancelled' : result.state;
  await ctx.tx.update(r).set({ state, enrolmentId, caseId: result.caseId, version: row.version + 1 }).where(scope(ctx, row.id));
  const subject = { ...row, kind: requestKind };
  await recordAuditEvent(ctx, { action: 'learning.request.resolved', subject, changes: [{ table: r, id: row.id, fields: [r.state, r.enrolmentId] }] });
  await publish(ctx, resolved, { subject, data: { requestId: row.id } });
}

export const learningRequestType = defineRequestType({
  key, subjectKind: requestKind, labelKey: 'huvela.learning.delivery.request', soleAuthority: false,
  facts: { cost_review: 'boolean', working_hours: 'boolean', legal_entity: 'legal_entity' },
  defaultRoute: {
    stages: [
      { key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'any' } },
      { key: 'learning_admin', approvers: [fallback], quorum: { kind: 'any' }, conditions: [{ fact: 'cost_review', operator: 'eq', value: true }] },
    ], fallback,
  },
  link: () => '/huvela/learning/requests', onResolved,
});

function money(amount: string, currency: string) {
  try {
    return Money.parse(amount, currency);
  }
  catch { return refuse('learning_invalid_money', 'invalid_input'); }
}

export const saveRequestCostThreshold = defineCommand('learning.saveRequestCostThreshold', async (ctx, input: { currency: string; amount: string }) => {
  if (!ctx.can('huvela.learning.configure')) refuse('learning_configure', 'no_access');
  const amount = money(input.amount, input.currency);
  if (amount.isNegative()) refuse('learning_invalid_money', 'invalid_input');
  const values = amount.toJSON();
  const filter = and(org(ctx, t), eq(t.currency, values.currency));
  const [prior] = await ctx.tx.select().from(t).where(filter).for('update');
  if (prior) ctx.expectVersion(prior.version);
  const [row] = prior
    ? await ctx.tx.update(t).set({ amount: values.amount, version: prior.version + 1 }).where(filter).returning()
    : await ctx.tx.insert(t).values({ ...values, organizationId: ctx.organization.id }).returning();
  await recordAuditEvent(ctx, { action: 'learning.request_threshold.saved', subject: { kind: requestThresholdKind, id: row!.id }, changes: [{ table: t, id: row!.id, fields: [t.amount] }] });
  return row!;
});

export const request = defineCommand('learning.request', async (ctx, input: z.input<typeof requestInput> & { lens?: 'self' | 'team' }) => {
  const { relationshipId, ...details } = requestInput.parse(input);
  const anchor = await activeRelationship(ctx, relationshipId);
  await authorize(ctx, { capability: learningRequestPermission, subject: anchor, classes: ['development'], selfOnly: input.lens !== 'team' });
  const course = details.course;
  if (course.kind === 'external' && course.to < course.from) refuse('learning_course_dates', 'invalid_input');
  const itemVersionId = course.kind === 'item' ? (await publishedItem(ctx, course.itemId)).id : null;
  const amount = money(details.amount, details.currency);
  const [threshold] = await ctx.tx.select().from(t).where(and(org(ctx, t), eq(t.currency, details.currency)));
  const [row] = await ctx.tx.insert(r).values({ ...anchor, organizationId: ctx.organization.id, state: 'pending', details, itemVersionId }).returning();
  const subject = { ...anchor, kind: requestKind, id: row!.id };
  const approval = await openCase(ctx, { requestType: key, subject, revision: '1', facts: {
    cost_review: !threshold || amount.compare(money(threshold.amount, details.currency)) > 0,
    working_hours: details.workingHours, legal_entity: anchor.legalEntityId,
  } });
  if (approval.status === 'not_coverable') refuse('learning_request_not_coverable');
  const [saved] = await ctx.tx.update(r).set({ caseId: approval.caseId }).where(scope(ctx, row!.id)).returning();
  await recordAuditEvent(ctx, { action: 'learning.request.submitted', subject, changes: [{ table: r, id: row!.id, fields: [r.state, r.caseId] }] });
  return saved!;
});

export const learningRequests = defineQuery('learning.requests', async (ctx, { mine = false }: { mine?: boolean }) => {
  const rows = await readWithAccess(ctx, { capability: mine ? learningSelf : learningView, selfOnly: mine, subjectKind: requestKind, tables: r, logAllClasses: true,
    subject: { person: r.personId, relationship: r.relationshipId, legalEntity: r.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(r), ...select }).from(r).where(and(org(ctx, r), where,
      activeOnly(ctx, { activity: deliveryActivity, person: r.personId, legalEntity: r.legalEntityId }))).orderBy(r.createdAt, r.id),
  });
  return rows.map(({ allowedBy, id, state, caseId, enrolmentId, details }) => ({ id, state, caseId, enrolmentId, details: allowedBy.rule === 'self' ? details : null }));
});
