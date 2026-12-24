import { and, eq } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { ElementKind } from '../../pay';
import { payrollRun } from '../runs/schema';
import { payrollResultKind } from './kinds';
import { type ComparedValues, payrollResultLine, payrollResultVersion } from './schema';

export interface ActualLine extends ComparedValues {
  readonly relationshipId: Id;
  readonly elementId: Id;
}

export type ActualsView = { readonly state: 'unsupported' } | { readonly state: 'available'; readonly byClass: Readonly<Partial<Record<ElementKind, readonly ActualLine[]>>> };

export const actuals = defineQuery('payroll.actuals', async (ctx, input: {
  scope: { legalEntityId: Id; relationshipId?: Id; elementClass?: ElementKind };
  period: string;
}): Promise<ActualsView> => {
  const line = payrollResultLine;
  const result = payrollResultVersion;
  const rows = await readWithAccess(ctx, {
    capability: 'huvela.payroll.view', subjectKind: payrollResultKind, tables: [line],
    subject: { person: line.personId, relationship: line.relationshipId, legalEntity: line.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...select, id: line.id, relationshipId: line.relationshipId,
      elementId: line.elementId, elementClass: line.elementClass, financial: line.financial, restricted: line.restricted })
      .from(line)
      .innerJoin(result, and(eq(result.organizationId, line.organizationId), eq(result.id, line.resultVersionId)))
      .innerJoin(payrollRun, and(eq(payrollRun.organizationId, result.organizationId), eq(payrollRun.id, result.runId)))
      .where(and(where, eq(line.organizationId, ctx.organization.id), eq(line.legalEntityId, input.scope.legalEntityId),
        eq(result.state, 'accepted'), eq(payrollRun.periodKey, input.period),
        input.scope.relationshipId ? eq(line.relationshipId, input.scope.relationshipId) : undefined))
      .orderBy(line.relationshipId, line.elementId, line.id),
  });
  const byClass: Partial<Record<ElementKind, ActualLine[]>> = {};
  let available = false;
  for (const row of rows) {
    const values = row.restricted ?? row.financial;
    if (!values || !row.relationshipId || !row.elementId || !row.elementClass) continue;
    available = true;
    const kind = row.elementClass as ElementKind;
    if (input.scope.elementClass && kind !== input.scope.elementClass) continue;
    (byClass[kind] ??= []).push({ ...values, relationshipId: row.relationshipId, elementId: row.elementId });
  }
  return available ? { state: 'available', byClass } : { state: 'unsupported' };
});
