import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import { defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { quotaEligibilityKind } from './kinds';
import { peopleQuotaEligibility as eligibility } from './schema';

const ASSESS = 'huvela.occupational_health.quota_assess';

export const quotaAssessmentsNeeded = defineQuery('people.quotaAssessmentsNeeded', async (ctx, _input: Record<string, never>) => {
  const rows = await readWithAccess(ctx, {
    capability: ASSESS, tables: eligibility, subjectKind: quotaEligibilityKind,
    subject: { person: eligibility.personId, legalEntity: eligibility.legalEntityId },
    fields: { work: ['protected', 'health_clinical'] },
    query: ({ where, select }) => ctx.tx.select({ id: eligibility.id, personId: eligibility.personId, legalEntityId: eligibility.legalEntityId,
      status: eligibility.status, assessedOn: eligibility.assessedOn, version: eligibility.version, work: sql<boolean>`true`, ...select }).from(eligibility)
      .where(and(where, eq(eligibility.organizationId, ctx.organization.id), isNull(eligibility.supersededAt),
        or(eq(eligibility.status, 'pending'), and(eq(eligibility.status, 'eligible'), eq(eligibility.source, 'transcribed'), isNull(eligibility.verifiedAt))))),
  });
  return rows.flatMap(row => row.work && row.status && row.assessedOn && row.personId && row.legalEntityId
    ? [{ id: row.id, personId: row.personId, legalEntityId: row.legalEntityId,
        status: row.status === 'pending' ? 'pending' as const : 'unverified' as const, assessedOn: row.assessedOn, version: row.version }]
    : []);
});

/** Attests to an existing external conclusion; does not replace its basis or evidence. */
export const verifyQuotaTranscription = defineCommand('people.verifyQuotaTranscription', async (ctx, input: { id: Id }) => {
  if (!ctx.can(ASSESS)) throw new HuvelaError('no_permission');
  const where = and(eq(eligibility.organizationId, ctx.organization.id), eq(eligibility.id, input.id), isNull(eligibility.supersededAt));
  const [row] = await ctx.tx.select().from(eligibility).where(where).for('update');
  if (!row) throw new HuvelaError('not_found');
  const subject = { personId: row.personId, legalEntityId: row.legalEntityId };
  await authorize(ctx, { capability: ASSESS, subject, classes: ['protected', 'health_clinical'] });
  ctx.expectVersion(row.version);
  if (row.status !== 'eligible' || row.source !== 'transcribed' || row.verifiedAt || !row.evidenceDocumentId) throw new HuvelaError('invalid_input');
  await ctx.tx.update(eligibility).set({ verifiedAt: ctx.clock.now(), version: row.version + 1 }).where(where);
  await recordAuditEvent(ctx, { action: 'people.quota_eligibility.verified', subject: { kind: quotaEligibilityKind, id: row.id, ...subject },
    changes: [{ table: eligibility, id: row.id, fields: [eligibility.verifiedAt] }] });
  return { id: row.id, version: row.version + 1 };
});
