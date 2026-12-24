import { and, asc, desc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { recordAuditEvent, writeAccessLog } from '../../kernel/audit';
import { belowMinimum } from '../../kernel/disclosure';
import { getDocument, storeDocument } from '../../kernel/documents';
import { HuvelaError } from '../../kernel/errors';
import { defineCommand, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { report } from './inputs';
import { type Figures, MANAGE, METRICS, REPORTS, programmeKind, refuse, reportKind, requirePermission } from './model';
import { findProgramme } from './programmes';
import { wellbeingProgramme as programmes, wellbeingProviderReport as reports } from './schema';

export const saveProviderReport = defineCommand('wellbeing.saveProviderReport', async (ctx, raw: z.input<typeof report>) => {
  requirePermission(ctx, MANAGE);
  requirePermission(ctx, REPORTS);
  const parsed = report.safeParse(raw);
  if (!parsed.success) throw new HuvelaError('invalid_input');
  const { sourceDocumentId, sourceFile, ...input } = parsed.data;
  await findProgramme(ctx, input.programmeId, true);
  const prior = await ctx.tx.$count(reports, and(eq(reports.organizationId, ctx.organization.id), eq(reports.programmeId, input.programmeId), eq(reports.year, input.year), eq(reports.quarter, input.quarter)));
  if (prior) return refuse('report_exists');
  const doc = sourceDocumentId
    ? await getDocument(ctx, { id: sourceDocumentId })
    : await storeDocument(ctx, {
        type: 'other', legalEntityId: sourceFile!.legalEntityId, dataClass: 'employment',
        subject: { kind: programmeKind, id: input.programmeId }, file: { name: 'provider-report.pdf', content: sourceFile!.content },
      });
  if (doc.personId !== null || doc.relationshipId !== null || doc.subject?.kind !== programmeKind || doc.subject.id !== input.programmeId) refuse('report_source');
  const figures: Figures = {};
  for (const metric of METRICS) {
    const count = input.figures[metric];
    // Disclosure treats structural zero as public; a provider's reported zero is a figure too.
    if (count !== undefined) figures[metric] = count === 0 || belowMinimum(count, 5) ? '<5' : count;
  }
  // No replacement or overlapping period at this fixed grain: it would permit differencing.
  const [saved] = await ctx.tx.insert(reports).values({ ...input, figures, sourceDocumentId: doc.id, organizationId: ctx.organization.id }).onConflictDoNothing().returning();
  if (!saved) return refuse('report_exists');
  await recordAuditEvent(ctx, { action: 'wellbeing.report.saved', subject: { kind: reportKind, id: saved.id } });
  return reportView(saved);
});

function reportView({ id, year, quarter, figures, sourceDocumentId }: typeof reports.$inferSelect) {
  return { id, year, quarter, figures, sourceDocumentId };
}

export const providerReports = defineQuery('wellbeing.providerReports', async (ctx, { programmeId }: { programmeId: Id }) => {
  requirePermission(ctx, REPORTS);
  await findProgramme(ctx, programmeId);
  const rows = await ctx.tx.select().from(reports).where(and(eq(reports.organizationId, ctx.organization.id), eq(reports.programmeId, programmeId)))
    .orderBy(desc(reports.year), desc(reports.quarter));
  if (rows.length) await writeAccessLog(ctx, {
    allowedBy: { rule: 'wellbeing.provider_reports' }, access: 'read', dataClasses: ['directory'], logAllClasses: true,
    subjects: { kind: reportKind, ids: rows.map(({ id }) => id), query: { programmeId } },
  });
  return rows.map(reportView);
});

export const reportedProgrammes = defineQuery('wellbeing.reportedProgrammes', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, REPORTS);
  return ctx.tx.selectDistinct({ id: programmes.id, title: programmes.title }).from(programmes)
    .innerJoin(reports, and(eq(reports.organizationId, programmes.organizationId), eq(reports.programmeId, programmes.id)))
    .where(eq(programmes.organizationId, ctx.organization.id)).orderBy(asc(programmes.title), asc(programmes.id));
});
