/**
 * Reads of Filing Requirements: the filings list is the register's worklist narrowed to filings
 * (closed ones included when asked), and one filing is its Obligation's detail, found by the
 * requirement. Both go through the register's access.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { type DataClass, readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { notFound } from '../register/errors';
import { type ObligationDetail, type ObligationRowView, type WorklistQuery, obligation, worklist } from '../register/reads';
import { OBLIGATIONS_VIEW, filingRequirementKind } from '../register/kinds';
import { obligationsObligation } from '../register/schema';
import { obligationsResponse } from '../responses/schema';
import type { NoticeField } from './domain/filing';
import { obligationsFilingRequirement, obligationsFilingRevision } from './schema';

const summaryColumns = {
  id: obligationsFilingRequirement.id,
  obligationId: obligationsFilingRequirement.obligationId,
  preparation: obligationsFilingRequirement.preparation,
  dispatch: obligationsFilingRequirement.dispatch,
  authority: obligationsFilingRequirement.authority,
  blockedReason: obligationsFilingRequirement.blockedReason,
  mark: obligationsFilingRequirement.mark,
  filer: obligationsFilingRequirement.filer,
  externalPartyId: obligationsFilingRequirement.externalPartyId,
  version: obligationsFilingRequirement.version,
};

type FilingRow = ObligationRowView & { filing: Awaited<ReturnType<typeof summaries>>[number] | null };

async function summaries(ctx: OperationContext, ids: Id[]) {
  if (ids.length === 0) return [];
  return ctx.tx.select(summaryColumns).from(obligationsFilingRequirement)
    .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), inArray(obligationsFilingRequirement.obligationId, ids)));
}

/** Filing Requirements with their three axes, by due date. */
export const filings = defineQuery('obligations.filings', async (ctx, input: Omit<WorklistQuery, 'kind'>): Promise<readonly FilingRow[]> => {
  const rows = await worklist(ctx, { ...input, kind: 'filing' });
  const byObligation = new Map((await summaries(ctx, rows.map(row => row.id))).map(row => [row.obligationId, row]));
  return rows.map(row => ({ ...row, filing: byObligation.get(row.id) ?? null }));
});

async function obligationOfRequirement(ctx: OperationContext, requirementId: Id): Promise<Id> {
  const [row] = await ctx.tx.select({ obligationId: obligationsFilingRequirement.obligationId }).from(obligationsFilingRequirement)
    .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), eq(obligationsFilingRequirement.id, requirementId)));
  if (!row) throw notFound('filing_requirement');
  return row.obligationId;
}

/** One Filing Requirement with its revisions, packages, dispatches and responses. */
export const filing = defineQuery('obligations.filing', async (ctx, input: { id: Id }) => {
  const detail: ObligationDetail = await obligation(ctx, { id: await obligationOfRequirement(ctx, input.id) });
  const [summary] = await summaries(ctx, [detail.id]);
  if (!summary) throw notFound('filing_requirement');
  const revisions = await ctx.tx.select().from(obligationsFilingRevision)
    .where(and(eq(obligationsFilingRevision.organizationId, ctx.organization.id), eq(obligationsFilingRevision.requirementId, input.id)))
    .orderBy(desc(obligationsFilingRevision.number));
  const classes = [...new Set(revisions.flatMap(revision => revision.payload.fields.map(field => field.dataClass)))];
  const byRevision = new Map<Id, readonly NoticeField[]>();
  if (detail.personId && revisions.length > 0) {
    const subject = { person: obligationsObligation.personId, relationship: obligationsObligation.relationshipId, legalEntity: obligationsObligation.legalEntityId };
    const fields = Object.fromEntries(classes.map(dataClass => [dataClass, [dataClass]])) as Record<string, DataClass[]>;
    const sections = Object.fromEntries(classes.map(dataClass => [dataClass, sql<NoticeField[]>`jsonb_path_query_array(${obligationsFilingRevision.payload}, '$.fields[*] ? (@.dataClass == $class)', jsonb_build_object('class', ${dataClass}::text))`]));
    const visible = await readWithAccess<{ id: Id } & Partial<Record<DataClass, NoticeField[]>>>(ctx, {
      capability: OBLIGATIONS_VIEW,
      subjectKind: filingRequirementKind,
      subject,
      tables: obligationsFilingRevision,
      fields,
      query: ({ where, select }) => ctx.tx.select({ id: obligationsFilingRevision.id, ...sections, ...select })
        .from(obligationsFilingRevision)
        .innerJoin(obligationsObligation, and(eq(obligationsObligation.organizationId, obligationsFilingRevision.organizationId), eq(obligationsObligation.id, detail.id)))
        .where(and(where, eq(obligationsFilingRevision.organizationId, ctx.organization.id), eq(obligationsFilingRevision.requirementId, input.id))),
    });
    for (const revision of visible) byRevision.set(revision.id, classes.flatMap(dataClass => revision[dataClass] ?? []));
  }
  const responses = await ctx.tx.select({ id: obligationsResponse.id, outcome: obligationsResponse.outcome, respondedOn: obligationsResponse.respondedOn })
    .from(obligationsResponse).where(and(eq(obligationsResponse.organizationId, ctx.organization.id), eq(obligationsResponse.obligationId, detail.id)));
  return {
    ...detail,
    filing: summary,
    responses,
    revisions: revisions.map((revision) => {
      const fields = detail.personId ? byRevision.get(revision.id) ?? [] : revision.payload.fields;
      return { id: revision.id, number: revision.number, content: revision.content, action: revision.action, builtAt: revision.builtAt, fields, missing: fields.filter(field => field.required && field.value === null).map(field => field.field) };
    }),
  };
});
