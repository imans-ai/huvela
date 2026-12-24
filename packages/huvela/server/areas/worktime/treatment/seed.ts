/**
 * The demo's batched entry into treatment: Treatment Requests written as they stand after their own
 * flows, a Declared Time, Contests and a bulk Justification. Requests and Declared Time left
 * waiting open their Approval Case, so the manager's queue and the Inbox show them; applied ones go
 * through the group's own application (reported to the stream, the day marked dirty, the worker
 * told). Every row is named by an audit event. Refused outside a demo Organization: in production a
 * request is made by the person asking.
 */
import { and, eq } from 'drizzle-orm';
import { openCase } from '../../../kernel/approvals';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { isDemoOrganization } from '../../../kernel/seeding';
import { type Instant, LocalDate, type TimeZone } from '../../../kernel/time';
import { announceJustifications, applyDeclaredTime, applyRequest, auditSubjectOf, basisFingerprint } from './apply';
import { contestKind, declaredTimeKind, justificationKind, treatmentRequestKind } from './kinds';
import { DECLARED_TIME_TYPE, TREATMENT_TYPE, treatmentFacts } from './request-types';
import {
  type ContestState, type Deviation, type Disposition, type TreatmentOrigin, type TreatmentState, worktimeContest, worktimeDeclaredTime,
  worktimeJustification, worktimeTreatmentOperation, worktimeTreatmentRequest,
} from './schema';
import { refusal, relationshipSubject } from './shared';

export interface DemoRequest {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly day: LocalDate;
  readonly state: Exclude<TreatmentState, 'approved'>;
  readonly origin: TreatmentOrigin;
  readonly reason: string | null;
  readonly include?: { readonly id: Id; readonly instant: Instant; readonly timeZone: TimeZone; readonly direction: 'in' | 'out'; readonly reasonCode: string } | null;
  readonly justification?: { readonly id: Id; readonly deviation: Deviation; readonly reasonCode: string; readonly disposition: Disposition } | null;
  readonly decisionComment?: string | null;
  /** The request a `superseded` one was replaced by. */
  readonly supersededBy?: Id | null;
}

export interface DemoDeclared {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly day: LocalDate;
  readonly startsAt: Instant;
  readonly endsAt: Instant;
  readonly timeZone: TimeZone;
  readonly reasonCode: string;
  readonly note: string;
  readonly apply: boolean;
}

export interface DemoContest {
  readonly id: Id;
  readonly requestId: Id;
  readonly text: string;
  readonly answer?: { readonly state: Extract<ContestState, 'upheld' | 'partly_upheld' | 'dismissed'>; readonly text: string } | null;
}

export interface DemoBulk {
  readonly batchId: Id;
  readonly items: readonly { readonly id: Id; readonly relationshipId: Id; readonly day: LocalDate; readonly deviation: Deviation }[];
  readonly reasonCode: string;
  readonly disposition: Disposition;
  readonly note: string;
}

/** The Host Users the demo says acted: the worker, their manager, HR. */
const DEMO_USER: Readonly<Record<TreatmentOrigin, string>> = { worker: 'demo-worker', manager: 'demo-manager', hr: 'demo-hr' };

export const seedDemoTreatment = defineCommand('worktime.seedDemoTreatment', async (ctx, input: {
  requests: readonly DemoRequest[];
  declared: readonly DemoDeclared[];
  contests: readonly DemoContest[];
  bulk: readonly DemoBulk[];
}): Promise<{ written: number }> => {
  if (!(await isDemoOrganization(ctx))) throw refusal('domain_rule_violated', 'demo_only');
  const now = ctx.clock.now();
  let written = 0;
  const byId = new Map<Id, typeof worktimeTreatmentRequest.$inferSelect>();
  for (const item of input.requests) {
    const subject = await relationshipSubject(ctx, item.relationshipId);
    const day = LocalDate.parse(item.day);
    const [row] = await ctx.tx.insert(worktimeTreatmentRequest).values({
      id: item.id,
      organizationId: ctx.organization.id,
      personId: subject.personId,
      relationshipId: subject.relationshipId,
      legalEntityId: subject.legalEntityId,
      operationalDay: day,
      state: item.state === 'applied' ? 'requested' : item.state,
      origin: item.origin,
      requestedBy: DEMO_USER[item.origin],
      requesterPersonId: item.origin === 'worker' ? subject.personId : null,
      requestedAt: item.state === 'draft' ? null : now,
      reason: item.reason,
      // A request that needs revision was made against marks that changed since.
      basisFingerprint: item.state === 'needs_revision' ? 'demo:before-a-later-mark' : await basisFingerprint(ctx, subject.relationshipId, day),
      decidedAt: item.state === 'rejected' || item.state === 'withdrawn' || item.state === 'needs_revision' ? now : null,
      decisionComment: item.decisionComment ?? null,
      supersededBy: item.supersededBy ?? null,
    }).onConflictDoNothing().returning();
    if (!row) continue;
    written += 1;
    const parts: AuditChange[] = [];
    if (item.include) {
      await ctx.tx.insert(worktimeTreatmentOperation).values({
        id: item.include.id,
        organizationId: ctx.organization.id,
        requestId: row.id,
        relationshipId: row.relationshipId,
        operationalDay: day,
        position: 0,
        kind: 'include',
        instant: item.include.instant,
        timeZone: item.include.timeZone,
        direction: item.include.direction,
        reasonCode: item.include.reasonCode,
      });
      parts.push({ table: worktimeTreatmentOperation, id: item.include.id, fields: [worktimeTreatmentOperation.kind] });
    }
    if (item.justification) {
      await ctx.tx.insert(worktimeJustification).values({
        id: item.justification.id,
        organizationId: ctx.organization.id,
        personId: row.personId,
        relationshipId: row.relationshipId,
        legalEntityId: row.legalEntityId,
        requestId: row.id,
        operationalDay: day,
        deviation: item.justification.deviation,
        reasonCode: item.justification.reasonCode,
        disposition: item.justification.disposition,
        createdBy: DEMO_USER[item.origin],
      });
      parts.push({ table: worktimeJustification, id: item.justification.id, fields: [worktimeJustification.deviation] });
    }
    await recordAuditEvent(ctx, {
      action: 'worktime.treatment.demo_seeded',
      subject: auditSubjectOf(treatmentRequestKind, row),
      changes: [
        { table: worktimeTreatmentRequest, id: row.id, fields: [{ column: worktimeTreatmentRequest.state, to: item.state }] },
        ...parts,
      ],
    });
    if (item.state === 'applied') {
      byId.set(row.id, await applyRequest(ctx, row, { action: 'worktime.treatment.applied_directly', reason: item.reason }));
      continue;
    }
    if (item.state === 'requested') {
      const opened = await openCase(ctx, {
        requestType: TREATMENT_TYPE,
        subject: { kind: treatmentRequestKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
        revision: String(row.version),
        facts: treatmentFacts({ origin: row.origin, hasDisregard: false, legalEntityId: row.legalEntityId }),
        requesterPersonId: row.requesterPersonId,
      });
      if (opened.status !== 'not_coverable') {
        await ctx.tx.update(worktimeTreatmentRequest).set({ approvalCaseId: opened.caseId })
          .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, row.id)));
      }
    }
    byId.set(row.id, row);
  }

  for (const item of input.declared) {
    const subject = await relationshipSubject(ctx, item.relationshipId);
    const [row] = await ctx.tx.insert(worktimeDeclaredTime).values({
      id: item.id,
      organizationId: ctx.organization.id,
      personId: subject.personId,
      relationshipId: subject.relationshipId,
      legalEntityId: subject.legalEntityId,
      operationalDay: LocalDate.parse(item.day),
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      timeZone: item.timeZone,
      reasonCode: item.reasonCode,
      note: item.note,
      state: 'requested',
      origin: 'worker',
      requestedBy: DEMO_USER.worker,
      requesterPersonId: subject.personId,
    }).onConflictDoNothing().returning();
    if (!row) continue;
    written += 1;
    await recordAuditEvent(ctx, { action: 'worktime.declared_time.demo_seeded', subject: auditSubjectOf(declaredTimeKind, row) });
    if (item.apply) {
      await applyDeclaredTime(ctx, row, { action: 'worktime.declared_time.approved' });
      continue;
    }
    const opened = await openCase(ctx, {
      requestType: DECLARED_TIME_TYPE,
      subject: { kind: declaredTimeKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      revision: String(row.version),
      facts: { origin: 'worker', legal_entity: row.legalEntityId },
      requesterPersonId: row.requesterPersonId,
    });
    if (opened.status !== 'not_coverable') {
      await ctx.tx.update(worktimeDeclaredTime).set({ approvalCaseId: opened.caseId })
        .where(and(eq(worktimeDeclaredTime.organizationId, ctx.organization.id), eq(worktimeDeclaredTime.id, row.id)));
    }
  }

  for (const item of input.contests) {
    const request = byId.get(item.requestId);
    if (!request) continue;
    const [row] = await ctx.tx.insert(worktimeContest).values({
      id: item.id,
      organizationId: ctx.organization.id,
      personId: request.personId,
      relationshipId: request.relationshipId,
      legalEntityId: request.legalEntityId,
      target: 'treatment',
      targetId: request.id,
      operationalDay: request.operationalDay,
      text: item.text,
      state: item.answer?.state ?? 'open',
      contestedAuthor: request.requestedBy,
      openedAt: now,
      answeredBy: item.answer ? DEMO_USER.hr : null,
      answer: item.answer?.text ?? null,
      answeredAt: item.answer ? now : null,
    }).onConflictDoNothing().returning();
    if (!row) continue;
    written += 1;
    await recordAuditEvent(ctx, { action: 'worktime.contest.demo_seeded', subject: auditSubjectOf(contestKind, row) });
  }

  for (const batch of input.bulk) {
    const rows: { id: Id; relationshipId: Id; legalEntityId: Id; day: LocalDate }[] = [];
    for (const item of batch.items) {
      const subject = await relationshipSubject(ctx, item.relationshipId);
      const [row] = await ctx.tx.insert(worktimeJustification).values({
        id: item.id,
        organizationId: ctx.organization.id,
        personId: subject.personId,
        relationshipId: subject.relationshipId,
        legalEntityId: subject.legalEntityId,
        requestId: null,
        batchId: batch.batchId,
        operationalDay: LocalDate.parse(item.day),
        deviation: item.deviation,
        reasonCode: batch.reasonCode,
        disposition: batch.disposition,
        note: batch.note,
        appliedAt: now,
        createdBy: DEMO_USER.hr,
      }).onConflictDoNothing().returning();
      if (!row) continue;
      written += 1;
      await recordAuditEvent(ctx, {
        action: 'worktime.justification.applied_in_bulk',
        subject: auditSubjectOf(justificationKind, row),
        reason: batch.note,
        changes: [{ table: worktimeJustification, id: row.id, fields: [worktimeJustification.deviation, worktimeJustification.disposition] }],
      });
      rows.push({ id: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day: row.operationalDay });
    }
    await announceJustifications(ctx, rows);
  }
  return { written };
});
