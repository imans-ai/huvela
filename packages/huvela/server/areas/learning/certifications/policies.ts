import { and, desc, eq, lte, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { dataset } from '../../../kernel/country';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { learningManage, refuse, requireLearning } from '../catalogue/access';
import { findVersion } from '../catalogue/items';
import { certificationInput } from './model';
import { STATUTORY_CERTIFICATIONS_DATASET, type StatutoryCertifications } from './ports';
import { learningCertification as t } from './schema';

export const certificationKind = defineSubjectKind('learning_certification');
export const holdingKind = defineSubjectKind('learning_holding');
export const recognitionKind = defineSubjectKind('learning_recognition');
export const retrainingKind = defineSubjectKind('learning_retraining');
export const learningCompliance = 'huvela.learning.compliance';
export const learningRecognise = 'huvela.learning.recognise';
export const learningExempt = 'huvela.learning.exempt';
export const statutoryCode = (code: string) => code.startsWith('nr_') || code.startsWith('br_statutory_');

export async function policiesOn(ctx: OperationContext, date: LocalDate) {
  const rows = await ctx.tx.select().from(t).where(and(eq(t.organizationId, ctx.organization.id), lte(t.effectiveFrom, date))).orderBy(desc(t.effectiveFrom));
  const current = new Map<string, typeof t.$inferSelect>();
  for (const row of rows) if (!current.has(row.code)) current.set(row.code, row);
  return current;
}

export async function statutoryOn(ctx: OperationContext, legalEntityId: Id, date: LocalDate) {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  return dataset<StatutoryCertifications>(entity, STATUTORY_CERTIFICATIONS_DATASET, date);
}

export const certifications = defineQuery('learning.certifications', async (ctx, input: { date: LocalDate }) => {
  if (!ctx.can(learningCompliance)) refuse('learning_compliance_permission', 'no_access');
  return [...(await policiesOn(ctx, input.date)).values()].map(({ id, code, policy }) => ({ id, code, ...policy }));
});

export const saveCertification = defineCommand('learning.saveCertification', async (ctx, input: z.input<typeof certificationInput>) => {
  requireLearning(ctx, learningManage);
  const { code, effectiveFrom, ...policy } = certificationInput.parse(input);
  if (statutoryCode(code)) refuse('statutory_certification_read_only');
  for (const grant of policy.grants) await findVersion(ctx, grant.itemVersionId);
  if (new Set(policy.grants.map(grant => grant.itemVersionId)).size !== policy.grants.length) refuse('duplicate_certification_grant', 'invalid_input');
  // Serialize graph edits and reject cycles at every effective revision, including future revisions.
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`learning.certification:${ctx.organization.id}`}))`);
  const revisions = await ctx.tx.select().from(t).where(eq(t.organizationId, ctx.organization.id)).orderBy(desc(t.effectiveFrom));
  for (const date of new Set([effectiveFrom, ...revisions.filter(row => row.effectiveFrom > effectiveFrom).map(row => row.effectiveFrom)])) {
    const graph = new Map<string, readonly string[]>();
    for (const row of [{ code, effectiveFrom, policy }, ...revisions].sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))) {
      if (row.effectiveFrom <= date && !graph.has(row.code)) graph.set(row.code, row.policy.prerequisites);
    }
    const visited = new Set<string>();
    function walk(key: string, path: ReadonlySet<string>) {
      if (path.has(key)) refuse('certification_prerequisite_cycle', 'invalid_input');
      if (visited.has(key)) return;
      const children = graph.get(key);
      if (!children) refuse('unknown_certification_prerequisite', 'invalid_input');
      for (const child of children) walk(child, new Set([...path, key]));
      visited.add(key);
    }
    for (const key of graph.keys()) walk(key, new Set());
  }
  const [row] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, code, effectiveFrom, policy }).onConflictDoNothing().returning();
  if (!row) refuse('certification_revision_exists', 'invalid_input');
  await recordAuditEvent(ctx, { action: 'learning.certification.saved', subject: { kind: certificationKind, id: row.id } });
  return row;
});
