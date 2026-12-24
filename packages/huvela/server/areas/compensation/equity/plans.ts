import { and, eq, lte } from 'drizzle-orm';
import { scopesOf } from '../../../kernel/access';
import { type OriginKind, draftPlan } from '../../../kernel/action-plans';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';
import { equityRunKind, runById } from './analyses';
import { equityReportingPort } from './ports';
import { EQUITY_RUN, equityError, equityReportCycleKind, evidence, evidenceDate, readCycle, reportingCycleStatus } from './reports';
import { compensationEquityPlanFinding as finding } from './schema';

export const equityPlanOrigin: OriginKind = {
  code: 'compensation.equity',
  labelKey: 'huvela.compensation.equity.actionPlan',
  managePermission: EQUITY_RUN,
  dataClass: 'compensation_planning',
  retention: 'compensation.equity',
  href: ({ id }) => `/huvela/compensation/equity/action-plans/${id}`,
  async visible(ctx, columns) {
    if (!ctx.can(EQUITY_RUN)) return false;
    return (await scopesOf(ctx, { capability: EQUITY_RUN })).where({ legalEntity: columns.legalEntityId });
  },
  async activationGuard(ctx, plan) {
    const [row] = await ctx.tx.select({ cycleId: finding.cycleId, union: finding.unionParticipation, employee: finding.employeeParticipation })
      .from(finding).where(and(eq(finding.organizationId, ctx.organization.id), eq(finding.planId, plan.id))).limit(1);
    return row && (!row.cycleId || (row.union && row.employee)) ? null : { i18nKey: 'huvela.compensation.equity.errors.plan_participation_required' };
  },
};

interface StatutoryPlan {
  cycleId: Id; title: string; ownerPersonId: Id; notificationDocumentId: Id; notifiedOn: LocalDate;
  unionParticipation?: string | null; employeeParticipation?: string | null;
}
interface CohortPlan { runId: Id; cohortKey: string; title: string; ownerPersonId: Id }

export const equityCycleFigure = defineQuery('compensation.equityCycleFigure', async (ctx, input: { establishmentId: Id; on: LocalDate }) => {
  const cycle = await reportingCycleStatus(ctx, input);
  if (!cycle.cycleId) return { status: cycle.status };
  const [notice] = await ctx.tx.select({ notifiedOn: finding.notifiedOn }).from(finding).where(and(
    eq(finding.organizationId, ctx.organization.id), eq(finding.cycleId, cycle.cycleId), lte(finding.notifiedOn, input.on),
  )).orderBy(finding.notifiedOn).limit(1);
  let actionPlanDueOn = null;
  if (notice?.notifiedOn) {
    // The same pinned-date pack rule used when the owner opens the statutory plan (§3.9).
    const row = await readCycle(ctx, cycle.cycleId);
    const pack = portFor(await getLegalEntity(ctx, { id: row.legalEntityId }), equityReportingPort, notice.notifiedOn);
    actionPlanDueOn = pack.actionPlanDueOn(notice.notifiedOn);
  }
  return { status: cycle.status, ownerId: cycle.cycleId, facts: { period: cycle.period, eligibility: cycle.eligibility, publication: cycle.publication, actionPlanDueOn } };
});

export const saveActionPlan = defineCommand('compensation.saveEquityActionPlan', async (ctx, input: StatutoryPlan | CohortPlan) => {
  if (!ctx.can('huvela.compensation_planning.read')) throw equityError('plan_class_required');
  if ('runId' in input) {
    const run = await runById(ctx, input.runId);
    if (!run.snapshot.cells.some(cell => cell.group === input.cohortKey && cell.band === null && cell.state === 'shown')) throw equityError('cohort_suppressed');
    const relationships = await people(ctx).relationshipsOf(ctx, { personId: input.ownerPersonId, on: today(ctx.clock, TimeZone.utc) });
    if (!relationships.some(relationship => relationship.legalEntityId === run.legalEntityId)) throw equityError('plan_owner_scope');
    const saved = await draftPlan(ctx, { originKind: equityPlanOrigin.code, originRef: run.id, title: input.title, ownerPersonId: input.ownerPersonId,
      scope: { kind: 'legal_entity', legalEntityId: run.legalEntityId } });
    const [row] = await ctx.tx.insert(finding).values({ organizationId: ctx.organization.id, planId: saved.planId, runId: run.id, cohortKey: input.cohortKey }).returning({ id: finding.id });
    await recordAuditEvent(ctx, { action: 'compensation.equity_cohort.plan_drafted', subject: { kind: equityRunKind, id: run.id, legalEntityId: run.legalEntityId },
      changes: [{ table: finding, id: row!.id, fields: [finding.planId, finding.runId, finding.cohortKey] }] });
    return saved;
  }
  const cycle = await readCycle(ctx, input.cycleId);
  if (!cycle.report) throw equityError('report_required');
  const notifiedOn = evidenceDate(ctx, input.notifiedOn);
  if (notifiedOn < cycle.report.receivedOn) throw equityError('notification_before_receipt');
  const notification = await evidence(ctx, cycle, input.notificationDocumentId);
  if ([cycle.report.documentId, cycle.publication?.documentId].includes(notification.documentId)) throw equityError('report_evidence');
  const relationships = await people(ctx).relationshipsOf(ctx, { personId: input.ownerPersonId, on: today(ctx.clock, TimeZone.utc) });
  if (!relationships.some(relationship => relationship.legalEntityId === cycle.legalEntityId)) throw equityError('plan_owner_scope');
  const pack = portFor(await getLegalEntity(ctx, { id: cycle.legalEntityId }), equityReportingPort, notifiedOn);
  const unionParticipation = input.unionParticipation?.trim() || null;
  const employeeParticipation = input.employeeParticipation?.trim() || null;
  if ((unionParticipation?.length ?? 0) > 500 || (employeeParticipation?.length ?? 0) > 500) throw equityError('plan_participation_length');
  const saved = await draftPlan(ctx, {
    originKind: equityPlanOrigin.code, originRef: cycle.id, title: input.title, ownerPersonId: input.ownerPersonId,
    scope: { kind: 'legal_entity', legalEntityId: cycle.legalEntityId }, startsOn: notifiedOn, dueOn: pack.actionPlanDueOn(notifiedOn),
  });
  const [row] = await ctx.tx.insert(finding).values({
    organizationId: ctx.organization.id, planId: saved.planId, cycleId: cycle.id, notifiedOn,
    notificationVersionId: notification.versionId, unionParticipation, employeeParticipation,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'compensation.equity_report.plan_drafted', subject: { kind: equityReportCycleKind, id: cycle.id, legalEntityId: cycle.legalEntityId },
    changes: [{ table: finding, id: row!.id, fields: [finding.planId, finding.cycleId, finding.notifiedOn] }],
  });
  return saved;
});
