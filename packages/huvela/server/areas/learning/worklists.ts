import { and, count, eq } from 'drizzle-orm';
import { population } from '../../kernel/access';
import { defineQuery } from '../../kernel/http';
import { activeOnly } from '../../kernel/privacy';
import { Instant } from '../../kernel/time';
import { learningView, requireLearning } from './catalogue/access';
import { administratorSessions } from './catalogue/sessions';
import { enrolmentKind } from './delivery';
import { deliveryActivity } from './delivery/privacy';
import { learningEnrolment } from './delivery/schema';
import { pendingCertificateSignatures } from './records';

export const learningWorklists = defineQuery('learning.worklists', async (ctx, _input: Record<string, never>) => {
  requireLearning(ctx, learningView);
  const e = learningEnrolment;
  const scope = await population(ctx, { capability: learningView, subjectKind: enrolmentKind,
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId },
  });
  const [sessionRows, waiting, signatures] = await Promise.all([
    administratorSessions(ctx),
    ctx.tx.select({ id: e.sessionId, total: count() }).from(e)
      .where(and(eq(e.organizationId, ctx.organization.id), eq(e.state, 'waitlisted'), scope,
        activeOnly(ctx, { activity: deliveryActivity, person: e.personId, legalEntity: e.legalEntityId })))
      .groupBy(e.sessionId),
    pendingCertificateSignatures(ctx),
  ]);
  const totals = new Map(waiting.map(row => [row.id, row.total]));
  const now = ctx.clock.now();
  const rows = sessionRows.filter(row => row.title !== null).map(row => ({
    id: row.id, title: row.title!, state: row.state,
    endsAt: row.plan.dates.at(-1)!.to, zone: row.plan.dates.at(-1)!.zone,
    total: totals.get(row.id) ?? 0,
  })).sort((a, b) => a.endsAt.localeCompare(b.endsAt) || a.id.localeCompare(b.id));
  return {
    toSeal: rows.filter(row => row.state === 'held' && !Instant.isAfter(row.endsAt, now)),
    waiting: rows.filter(row => row.total > 0 && (row.state === 'open' || row.state === 'closed')),
    signatures,
  };
});
