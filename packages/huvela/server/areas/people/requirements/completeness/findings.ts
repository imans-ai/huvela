/**
 * The findings of many relationships for a purpose on a date, as the rules compute them, before any
 * exemption is taken into account. `completeness.ts` removes the exempted ones; `exemptions.ts`
 * reads these to know what may be exempted.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { peopleRelationship } from '../../relationships/core/schema';
import { evaluateRequirements } from '../documents/evaluation';
import { type CompletenessFinding, capabilityFinding, documentFindings, fieldFindings, sortFindings, unsupportedPurposeFinding } from './domain/completeness';
import { completenessPurpose } from './ports';

/** The purpose this area answers itself. */
export const CONFIRMATION = 'confirmation';

/** The computed findings; an unknown id gets no entry. */
export async function computedFindings(ctx: OperationContext, input: { relationshipIds: readonly Id[]; purpose: string; date: LocalDate }): Promise<Map<Id, CompletenessFinding[]>> {
  const date = LocalDate.parse(input.date);
  const out = new Map<Id, CompletenessFinding[]>();
  if (input.relationshipIds.length === 0) return out;
  if (input.purpose !== CONFIRMATION) {
    const purpose = completenessPurpose(input.purpose);
    const known = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, [...new Set(input.relationshipIds)])));
    if (!purpose) {
      for (const { id } of known) out.set(id, [unsupportedPurposeFinding(id, input.purpose)]);
      return out;
    }
    const answered = await purpose.findings(ctx, { relationshipIds: known.map(row => row.id), date });
    for (const { id } of known) out.set(id, sortFindings(answered.get(id) ?? []));
    return out;
  }
  const evaluated = await evaluateRequirements(ctx, { relationshipIds: input.relationshipIds, date });
  for (const item of evaluated.values()) {
    const findings = [
      ...documentFindings(item.relationshipId, CONFIRMATION, item.statuses.map(status => ({ key: status.key, type: status.type, labelKey: status.labelKey, source: status.source, severity: status.severity, state: status.state }))),
      ...fieldFindings(item.relationshipId, CONFIRMATION, item.serving.port.completeness, { kind: item.facts.kind, category: item.facts.categoryCode }, item.facts.presence, item.serving.pack),
      ...(item.recordsOnly ? [capabilityFinding(item.relationshipId, CONFIRMATION, item.serving.pack)] : []),
    ];
    out.set(item.relationshipId, sortFindings(findings));
  }
  return out;
}
